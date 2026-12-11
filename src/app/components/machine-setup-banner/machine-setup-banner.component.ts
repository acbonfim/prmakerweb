import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { LocalExecutorError, LocalExecutorService } from '../../services/local-executor.service';
import { KeyBannersState } from '../../services/session/key-banners.state';
import { SetupGuideService } from '../setup-guide/setup-guide.service';
import { dayKey, legacyBannerDismissed } from '../access-keys-dialog/access-keys.logic';
import {
  MACHINE_SETUP_FROM, SetupLocalStatus, normalizeSetupStatus, setupBannerView, setupRunning, versionAtLeast,
} from '../setup-guide/machine-setup.logic';

const DISMISS_KEY = 'prmake.machineSetupBanner.dismissed';
const IDLE_CHECK_MS = 60_000;
const RUNNING_CHECK_MS = 3000;

/**
 * 0132: "Preparando esta máquina" em qualquer tela — enquanto o executor desta máquina (1.22+) instala o que falta
 * (ferramentas, Claude Code, skills…) mostra a etapa e o andamento; quando precisa da pessoa (Entrar no Claude, Autorizar
 * o Claude Code, ferramentas da Apple) mostra o botão; "Ver detalhes" abre Primeiros passos na lista completa.
 * Antes ele só aparecia com Primeiros passos aberto — quem já tinha concluído a configuração não via nada.
 */
@Component({
  selector: 'app-machine-setup-banner',
  standalone: true,
  imports: [MatIconModule],
  template: `
    @switch (view().kind) {
      @case ('running') {
        @if (view(); as v) { @if (v.kind === 'running') {
          <div class="msb" role="status" data-view="running">
            <span class="msb__spin" aria-hidden="true"></span>
            <span class="msb__text">Preparando esta máquina para o PRMake: <strong>{{ v.current }}</strong>
              <span class="msb__count">({{ v.done }} de {{ v.total }} prontos)</span></span>
            <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="details()">Ver detalhes</button>
          </div>
        } }
      }
      @case ('needs-user') {
        @if (view(); as v) { @if (v.kind === 'needs-user') {
          <div class="msb" role="status" data-view="user">
            <mat-icon>touch_app</mat-icon>
            <span class="msb__text">Falta pouco para esta máquina ficar pronta ({{ v.done }} de {{ v.total }}):
              <strong>{{ v.step.label }}</strong> — {{ v.step.message }}</span>
            <button class="ds-btn ds-btn--sm ds-btn--primary" [disabled]="busy()" (click)="run(v.button.step)">{{ v.button.label }}</button>
            <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="details()">Ver detalhes</button>
            <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="dismiss()">Agora não</button>
          </div>
        } }
      }
      @case ('error') {
        @if (view(); as v) { @if (v.kind === 'error') {
          <div class="msb" role="status" data-view="error">
            <mat-icon>error</mat-icon>
            <span class="msb__text">A preparação desta máquina parou em <strong>{{ v.step.label }}</strong>: {{ v.step.message }}</span>
            @if (v.button) {
              <button class="ds-btn ds-btn--sm ds-btn--primary" [disabled]="busy()" (click)="run(v.button.step)">{{ v.button.label }}</button>
            }
            <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="details()">Ver detalhes</button>
            <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="dismiss()">Agora não</button>
          </div>
        } }
      }
    }
    @if (notice()) { <div class="msb" role="status" data-view="user"><span class="msb__text">{{ notice() }}</span></div> }
  `,
  styles: [`
    .msb { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin: 6px 12px 0; padding: 8px 12px;
      border-radius: var(--ds-r-md); font-size: var(--ds-fs-sm); color: var(--ds-text-1);
      background: color-mix(in srgb, var(--ds-accent) 10%, var(--ds-surface-1));
      border: 1px solid color-mix(in srgb, var(--ds-accent) 35%, transparent); }
    .msb[data-view="error"] { background: color-mix(in srgb, var(--ds-red) 10%, var(--ds-surface-1));
      border-color: color-mix(in srgb, var(--ds-red) 35%, transparent); }
    .msb mat-icon { flex: none; color: var(--ds-accent); }
    .msb[data-view="error"] mat-icon { color: var(--ds-red); }
    .msb__text { flex: 1; min-width: 240px; }
    .msb__count { color: var(--ds-text-3); }
    .msb__spin { flex: none; width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--ds-border);
      border-top-color: var(--ds-accent); animation: msb-spin .9s linear infinite; }
    @keyframes msb-spin { to { transform: rotate(360deg); } }
  `],
})
export class MachineSetupBannerComponent implements OnInit {
  private readonly local = inject(LocalExecutorService);
  private readonly banners = inject(KeyBannersState);
  private readonly guide = inject(SetupGuideService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly status = signal<SetupLocalStatus | null>(null);
  private readonly dismissed = signal(false);
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly view = computed(() =>
    this.banners.legacyVisible() ? { kind: 'hidden' as const } : setupBannerView(this.status(), this.dismissed()));

  ngOnInit(): void {
    this.dismissed.set(legacyBannerDismissed(readDismissed(), Date.now()));
    void this.tick();
    this.destroyRef.onDestroy(() => { if (this.timer) clearTimeout(this.timer); });
  }

  private async tick(): Promise<void> {
    await this.check();
    this.timer = setTimeout(() => void this.tick(), setupRunning(this.status()) || this.busy() ? RUNNING_CHECK_MS : IDLE_CHECK_MS);
  }

  /** Executor desta máquina (1.22+) e a preparação dele; sem executor/permissão de rede local: sem aviso. */
  private async check(): Promise<void> {
    try {
      const { hello } = await this.local.hello();
      if (!hello?.version || !versionAtLeast(hello.version, MACHINE_SETUP_FROM)) { this.status.set(null); return; }
      this.status.set(normalizeSetupStatus(await this.local.call('setup', 'GET', 'status')));
    } catch {
      this.status.set(null);
    }
  }

  async run(step: string): Promise<void> {
    this.busy.set(true);
    this.notice.set(step === 'mcp' || step === 'claude-login'
      ? 'Abrimos o navegador: conclua por lá (no PRMake, clique em Permitir).' : null);
    try {
      await this.local.call('setup', 'POST', 'run', { step });
    } catch (e) {
      this.notice.set(e instanceof LocalExecutorError ? e.message : 'O executor desta máquina não respondeu.');
    }
    await this.check();
    this.busy.set(false);
    setTimeout(() => this.notice.set(null), 8000);
  }

  details(): void {
    void this.guide.open('executor');
  }

  dismiss(): void {
    try { localStorage.setItem(DISMISS_KEY, dayKey(Date.now())); } catch { /* sem storage */ }
    this.dismissed.set(true);
  }
}

function readDismissed(): string | null {
  try { return localStorage.getItem(DISMISS_KEY); } catch { return null; }
}
