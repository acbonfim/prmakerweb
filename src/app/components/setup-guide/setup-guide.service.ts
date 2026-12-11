import { Injectable, computed, inject, signal } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ExecutionQueueService } from '../../services/execution-queue.service';
import { RoleService } from '../../services/role.service';
import { StorageService } from '../../services/storage.service';
import { UserIntegration, UserIntegrationService } from '../../services/user-integration.service';
import { ExecutionWorker } from '../execution-plan/execution-queue.model';
import { GuidedTourService } from '../guided-tour/guided-tour.service';
import { TourDefinition } from '../guided-tour/tour.model';
import { SetupProfile, agentOutdated, effectiveProfile, integrationsForProfile, profileErrors } from './setup-profile.logic';
import { LaterItem, essentialErrors, isRequiredToStart, laterItems } from './setup-steps.logic';
import { AiRunnerService } from '../../services/ai-runner.service';

/**
 * Suba quando o guia mudar de um jeito que quem já viu deva ver de novo (abre sozinho outra vez se não estiver pronto).
 * 2 (0111): só o necessário para começar — quem já está pronto não vê nada.
 */
export const SETUP_GUIDE_VERSION = 2;

/** 0111: obrigatórias para começar — o token do Azure DevOps e o executor (Claude Code, skills e executor num comando). */
export type SetupStepId = 'integrations' | 'executor';

/** done = pronto · pending = falta (obrigatório) · recommended = falta, mas é opcional · manual = sem como verificar daqui. */
export type SetupStepState = 'done' | 'pending' | 'recommended' | 'manual';

export interface SetupStepStatus {
  id: SetupStepId;
  state: SetupStepState;
  required: boolean;
  /** Resumo do que falta ou de onde veio a confirmação. */
  detail: string;
  /** Confirmado pelo diagnóstico de uma máquina (e não marcado à mão). */
  verified: boolean;
}

interface SetupProgress {
  /** Versão do guia já aberta sozinha para este usuário. */
  seen?: number;
  /** Já mostrou o balão "fica tudo no seu menu". */
  menuTour?: number;
  /** Etapas que a pessoa marcou como feitas (sem executor não há como verificar). */
  manual?: Partial<Record<SetupStepId, boolean>>;
}

/** Balão do menu do usuário mostrado na primeira vez que o guia fecha. */
export const SETUP_MENU_TOUR: TourDefinition = {
  id: 'setup-menu',
  version: 1,
  title: 'Onde fica a configuração',
  doneText: 'Entendi',
  steps: [{
    id: 'user-menu', anchor: 'user-menu', group: 'Começo', since: 1, phase: 'entry', side: 'bottom', align: 'end',
    title: 'Tudo fica no seu menu',
    body: 'Aqui estão <b>Minhas integrações</b>, <b>Skills do Claude</b>, <b>Meus executores</b> e <b>Primeiros passos</b> — ' +
      'para voltar a este guia e ver o que ainda falta.'
  }]
};

/**
 * 0083: "Primeiros passos no PRMake" — o que falta para a pessoa analisar cards, com o status de verdade: integrações pelo
 * `configured` de cada plugin e a máquina pelo diagnóstico (doctor) do executor. Abre sozinho no primeiro acesso de quem
 * ainda não está pronto.
 * 0111: obrigatório só o PAT do Azure DevOps e o executor; GitHub, IA, Teams e Meus acessos são "quando precisar" (a tela
 * pede na hora do uso).
 */
@Injectable({ providedIn: 'root' })
export class SetupGuideService {
  private readonly integrationService = inject(UserIntegrationService);
  private readonly queue = inject(ExecutionQueueService);
  private readonly dialog = inject(MatDialog);
  private readonly tours = inject(GuidedTourService);
  private readonly router = inject(Router);
  private readonly roles = inject(RoleService);
  private readonly aiRunner = inject(AiRunnerService);
  private readonly userId = (inject(StorageService).getAccess()?.user?.externalId ?? 'anon').toLowerCase();

  readonly integrations = signal<UserIntegration[]>([]);
  readonly workers = signal<ExecutionWorker[]>([]);
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly integrationsError = signal(false);
  readonly manual = signal<Partial<Record<SetupStepId, boolean>>>(this.read().manual ?? {});

  /** 0132: etapa que o guia abre (pedida por quem abriu); o diálogo consome e limpa. */
  readonly focus = signal<SetupStepId | null>(null);

  private autoChecked = false;
  private ref?: MatDialogRef<unknown>;

  /** A máquina que mais diz sobre a configuração: ativa, online e com diagnóstico mais recente. */
  readonly worker = computed<ExecutionWorker | null>(() => {
    const list = this.workers().filter((w) => w.status !== 'revoked');
    const score = (w: ExecutionWorker) => (w.online ? 2 : 0) + (w.status === 'active' ? 1 : 0);
    return [...list].sort((a, b) => score(b) - score(a) || (b.doctorAt ?? b.lastSeenAt ?? '').localeCompare(a.doctorAt ?? a.lastSeenAt ?? ''))[0] ?? null;
  });

  /**
   * 0099 (ajustes 2): perfil dos primeiros passos — `management` (sem papel de dev) não precisa de bancos, repositórios,
   * git, AWS nem GitHub. O servidor pode dizer o perfil da máquina (`profile`); senão, pelos papéis de quem está logado.
   */
  readonly profile = computed<SetupProfile>(() => effectiveProfile(this.worker(), this.roles.setupProfile));
  readonly isManagement = computed(() => this.profile() === 'management');
  /** Integrações que o perfil precisa ver (management: Azure DevOps obrigatório e provedor de IA opcional). */
  readonly visibleIntegrations = computed(() => integrationsForProfile(this.integrations(), this.profile()));

  readonly steps = computed<SetupStepStatus[]>(() => [this.integrationsStep(), this.executorStep()]);

  /** 0111: "quando precisar" — GitHub, IA da tela, Teams e Meus acessos, com o motivo e o estado de hoje. */
  readonly later = computed<LaterItem[]>(() =>
    laterItems(this.visibleIntegrations(), this.isManagement(), this.aiRunner.info(), this.worker()?.doctor));

  readonly requiredTotal = computed(() => this.steps().filter((s) => s.required).length);
  readonly requiredDone = computed(() => this.steps().filter((s) => s.required && s.state === 'done').length);
  readonly complete = computed(() => this.loaded() && this.requiredDone() === this.requiredTotal());

  step(id: SetupStepId): SetupStepStatus {
    return this.steps().find((s) => s.id === id)
      ?? { id, state: 'done', required: false, verified: false, detail: 'Não necessário para o seu perfil' };
  }

  /** Lê integrações e máquinas. Falha em uma não impede a outra. */
  async refresh(): Promise<void> {
    this.loading.set(true);
    const [integrations, workers] = await Promise.allSettled([
      this.integrationService.loadIntegrations(),
      firstValueFrom(this.queue.myWorkers()),
      this.aiRunner.load()
    ]);
    if (integrations.status === 'fulfilled') this.integrations.set(integrations.value);
    this.integrationsError.set(integrations.status === 'rejected');
    if (workers.status === 'fulfilled') this.workers.set(workers.value ?? []);
    this.loaded.set(integrations.status === 'fulfilled');
    this.loading.set(false);
  }

  setManual(id: SetupStepId, value: boolean): void {
    const manual = { ...this.manual(), [id]: value };
    this.manual.set(manual);
    this.write({ ...this.read(), manual });
  }

  /**
   * Primeiro acesso: quem ainda não está pronto e não viu esta versão do guia recebe o guia aberto. Quem já está pronto
   * é marcado sem ver nada. Enquanto decide, segura os tours de tela (o da tela do card não abre por cima).
   */
  async maybeAutoOpen(): Promise<void> {
    if (this.autoChecked) return;
    this.autoChecked = true;
    const progress = this.read();
    if ((progress.seen ?? 0) >= SETUP_GUIDE_VERSION) return;
    this.tours.held.set(true);
    try {
      await this.refresh();
      if (!this.loaded()) return;
      if (this.complete()) {
        this.write({ ...this.read(), seen: SETUP_GUIDE_VERSION });
        return;
      }
      // Espera a tela assentar: nada de abrir por cima de outro diálogo ou de um tour (até ~1 min).
      for (let i = 0; i < 40 && (this.tours.running() || this.dialogOpen()); i++) await new Promise((r) => setTimeout(r, 1500));
      if (this.tours.running() || this.dialogOpen()) return;
      this.open();
    } finally {
      this.tours.held.set(false);
    }
  }

  /**
   * Abre o guia. 0132: `focus` abre direto numa etapa (ex.: `executor` — a linha de instalação e a preparação ao vivo),
   * de onde quer que venha (aviso da chave antiga, Skills, Meus executores, "Permitir" da máquina). Com o guia já aberto,
   * só leva até a etapa.
   */
  async open(focus?: SetupStepId): Promise<void> {
    if (focus) this.focus.set(focus);
    if (this.ref) return;
    this.write({ ...this.read(), seen: SETUP_GUIDE_VERSION });
    const { SetupGuideDialogComponent } = await import('./setup-guide-dialog.component');
    this.ref = this.dialog.open(SetupGuideDialogComponent, {
      width: '860px',
      maxWidth: '96vw',
      maxHeight: '92vh',
      panelClass: 'custom-dialog-container',
      autoFocus: false
    });
    this.ref.afterClosed().subscribe((result) => {
      this.ref = undefined;
      if (result === 'card') {
        // Management sem papel de dev não acessa a Bancada: o primeiro passo é a Mesa de gestão.
        void this.router.navigate([this.roles.canUseWorkbench ? '/auth/workbench' : '/auth/desk']);
        return;
      }
      this.showMenuOnce();
    });
  }

  /** Na primeira vez que o guia fecha: balão no menu do usuário (onde ficam as telas de configuração). */
  private showMenuOnce(): void {
    const progress = this.read();
    if ((progress.menuTour ?? 0) >= SETUP_MENU_TOUR.version) return;
    setTimeout(() => {
      if (this.tours.running() || this.dialogOpen() || !document.querySelector('[data-tour="user-menu"]')) return;
      this.write({ ...this.read(), menuTour: SETUP_MENU_TOUR.version });
      this.tours.start(SETUP_MENU_TOUR, { hasCard: () => false });
    }, 350);
  }

  // ── Etapas ────────────────────────────────────────────────────────────────────────────────────

  private integrationsStep(): SetupStepStatus {
    const list = this.visibleIntegrations();
    const required = list.filter(isRequiredToStart);
    const missing = required.filter((i) => !i.configured);
    if (!this.loaded()) {
      return { id: 'integrations', state: 'pending', required: true, verified: false,
        detail: this.integrationsError() ? 'Não consegui ler as suas integrações agora.' : 'Verificando…' };
    }
    if (missing.length) {
      return { id: 'integrations', state: 'pending', required: true, verified: true,
        detail: `Falta${missing.length === 1 ? '' : 'm'}: ${missing.map((i) => i.description).join(', ')}` };
    }
    return { id: 'integrations', state: 'done', required: true, verified: true,
      detail: required.length ? `${required.map((i) => i.description === 'AzureDevOps Configurations' ? 'Azure DevOps' : i.description).join(', ')} pronto` : 'Nada obrigatório' };
  }

  private executorStep(): SetupStepStatus {
    const w = this.worker();
    if (!w) return { id: 'executor', state: 'pending', required: true, verified: true, detail: 'Nenhuma máquina registrada' };
    if (w.status === 'paused') return { id: 'executor', state: 'pending', required: true, verified: true, detail: `${w.name} está pausada` };
    if (!w.online) return { id: 'executor', state: 'pending', required: true, verified: true, detail: `${w.name} está offline — a máquina está ligada?` };
    // 0111: para começar basta o essencial (Claude Code logado, skills e api-key); o resto do diagnóstico é aviso.
    const essential = essentialErrors(w.doctor);
    if (essential.length) {
      return { id: 'executor', state: 'pending', required: true, verified: true,
        detail: `${w.name} online — falta: ${essential.map((c) => c.name).join(', ')}` };
    }
    const warnings = profileErrors(w.doctor, this.profile(), w.doctorRequiredFor).length;
    if (this.isManagement() && agentOutdated(w)) {
      return { id: 'executor', state: 'pending', required: true, verified: true,
        detail: `${w.name} online com o executor ${w.agentVersion} — a versão ${w.latestAgentVersion} já saiu (ele se atualiza sozinho; se não, reinicie o executor)` };
    }
    return { id: 'executor', state: 'done', required: true, verified: true,
      detail: `${w.name} online${w.agentVersion ? ` · executor ${w.agentVersion}` : ''}${warnings ? ` · ${warnings} aviso${warnings === 1 ? '' : 's'} no diagnóstico (não impede começar)` : ''}` };
  }

  // ── Interno ───────────────────────────────────────────────────────────────────────────────────

  private dialogOpen(): boolean {
    return !!document.querySelector('.cdk-overlay-container .mat-mdc-dialog-container');
  }

  private key(): string {
    return `prmake.setup.${this.userId}`;
  }

  private read(): SetupProgress {
    try {
      const raw = JSON.parse(localStorage.getItem(this.key()) ?? 'null');
      return raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  }

  private write(progress: SetupProgress): void {
    try { localStorage.setItem(this.key(), JSON.stringify(progress)); } catch { /* sem storage: só não lembra */ }
  }
}
