import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { UserIntegration, UserIntegrationFieldOption, UserIntegrationService } from '../../services/user-integration.service';
import { TEAMS_PLUGIN_NAME, TeamsService } from '../../services/teams.service';
import { IntegrationGuide, guideFor } from '../setup-guide/integration-guides';
import { GitHubConnectComponent } from '../github-connect/github-connect.component';
import { GitHubConnectService } from '../github-connect/github-connect.service';
import { GITHUB_PLUGIN } from '../github-connect/github-connect.logic';
import { isAiPlugin } from '../configure-now/configure-now.logic';
import { AiRunnerService, aiRunnerSummary } from '../../services/ai-runner.service';
import { MatDialog } from '@angular/material/dialog';

/** 0083: abrir já numa integração (pelo guia "Primeiros passos"). */
export interface MyIntegrationsDialogData {
  focus?: string;
  /** 0108: resultado de uma ação feita fora do diálogo (ex.: volta do "Conectar com GitHub"). */
  notice?: { ok: boolean; text: string };
  /** 0111 ("configurar agora"): mostra só estas integrações (a da ação que pediu). */
  only?: string[];
  /** 0111: o que a pessoa estava fazendo ("abrir e acompanhar os PRs no GitHub") — vai no aviso do topo. */
  reason?: string;
  /** 0111: fecha com 'configured' assim que a integração da ação ficar configurada (a ação continua sozinha). */
  closeWhenConfigured?: boolean;
  /** 0111: falta de IA — mostra a alternativa sem chave (o executor). */
  executorAlternative?: boolean;
}

/** Placeholder de um campo não sensível editável (0011: opcionais com padrão ou sugestão). */
export function fieldPlaceholder(field: { optional: boolean; defaultValue: string | null; hint: string | null }): string {
  if (!field.optional) return 'Obrigatório';
  if (field.defaultValue) return `Padrão: ${field.defaultValue}`;
  if (field.hint) return `Opcional — sugestão: ${field.hint}`;
  return 'Opcional';
}

/** Estado de edição de um campo no modal. */
interface FieldDraft {
  key: string;
  /** Nome amigável (0011) ou a própria chave. */
  label: string;
  /** Não obrigatório (0011). */
  optional: boolean;
  /** Valor global que vale enquanto o usuário não salvar (0011); null = sem padrão. */
  defaultValue: string | null;
  /** Sugestão do admin para campo opcional sem padrão (0011): mostrada, não preenchida. */
  hint: string | null;
  sensitive: boolean;
  /** Texto digitado (para sensível: vazio = manter o salvo). */
  value: string;
  /** Valor ao abrir/salvar — para saber se há alteração não salva (0032). */
  initial: string;
  hasSavedValue: boolean;
  suggested: boolean;
  /** Sensível marcado para limpar (envia ""). */
  clear: boolean;
  reveal: boolean;
  /** false = fixo, definido pelo administrador: somente leitura e nunca enviado. */
  editable: boolean;
  /** Lista de escolha (0032): valor global + sugestões do administrador. */
  suggestions: string[];
  /** Ajuda definida pelo administrador (0032). */
  help: string | null;
  /** 0102: valores fechados do catálogo — lista de escolha com rótulos (vazio = texto livre). */
  options: UserIntegrationFieldOption[];
}

interface PluginDraft {
  integration: UserIntegration;
  /** Campos que o usuário preenche. */
  fields: FieldDraft[];
  /** Campos fixos, definidos pelo administrador (somente leitura). */
  fixed: FieldDraft[];
  saving: boolean;
  error: string | null;
  expanded: boolean;
  showFixed: boolean;
  /** 0083: passo a passo "Como obter" desta integração. */
  guide: IntegrationGuide;
  showGuide: boolean;
}

type IntegrationState = 'ok' | 'pending' | 'optional';

/**
 * "Minhas integrações" (spec 2; reorganizado na 0032): lista os plugins de uso pessoal com os mesmos campos
 * cadastrados pelo admin; o usuário preenche os próprios valores. Pendentes aparecem primeiro e abertas; os campos
 * fixos ficam recolhidos; cada campo pode ter ajuda e uma lista de escolha com as sugestões do admin (0032).
 * Segredos nunca voltam do backend: mostram "salvo" e só são enviados quando o usuário digita um novo valor
 * (ou pede para limpar).
 */
@Component({
  selector: 'app-my-integrations-dialog',
  standalone: true,
  imports: [FormsModule, MatAutocompleteModule, MatSelectModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatIconModule,
    MatInputModule, MatProgressSpinnerModule, MatTooltipModule, GitHubConnectComponent],
  templateUrl: './my-integrations-dialog.component.html',
  styleUrls: ['./my-integrations-dialog.component.css'],
})
export class MyIntegrationsDialogComponent implements OnInit {
  private service = inject(UserIntegrationService);
  private snackBar = inject(MatSnackBar);
  private teams = inject(TeamsService);
  private github = inject(GitHubConnectService);
  readonly dialogRef = inject(MatDialogRef<MyIntegrationsDialogComponent>);
  readonly data = inject<MyIntegrationsDialogData | null>(MAT_DIALOG_DATA, { optional: true });
  private readonly dialog = inject(MatDialog);
  private readonly aiRunner = inject(AiRunnerService);
  /** 0111: para onde vão as ações de IA da tela hoje (linha no painel da IA). */
  readonly aiSummary = computed(() => aiRunnerSummary(this.aiRunner.info()));

  readonly drafts = signal<PluginDraft[]>([]);
  readonly notice = signal(this.data?.notice ?? null);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);

  /** Resumo do topo: obrigatórias configuradas / total de obrigatórias, e opcionais configuradas. */
  readonly summary = computed(() => {
    const list = this.drafts().map(d => d.integration);
    const required = list.filter(i => !i.optional);
    const optional = list.filter(i => i.optional);
    return {
      required: required.length,
      requiredDone: required.filter(i => i.configured).length,
      optional: optional.length,
      optionalDone: optional.filter(i => i.configured).length,
    };
  });

  readonly progress = computed(() => {
    const s = this.summary();
    const total = s.required + s.optional;
    return total ? Math.round(((s.requiredDone + s.optionalDone) / total) * 100) : 100;
  });

  async ngOnInit(): Promise<void> {
    void this.aiRunner.load();
    try {
      const list = await this.service.loadIntegrations();
      // 0111: "configurar agora" mostra só a integração da ação (as que existem); sem nenhuma delas, mostra todas.
      const only = (this.data?.only ?? []).map(o => o.toLowerCase());
      const scoped = only.length && list.some(i => only.includes(i.description.toLowerCase()))
        ? list.filter(i => only.includes(i.description.toLowerCase()))
        : list;
      const drafts = scoped.map(i => this.toDraft(i, list));
      // Pendentes (obrigatórias) primeiro, depois opcionais sem configurar, depois as prontas.
      const rank = (d: PluginDraft) => ({ pending: 0, optional: 1, ok: 2 }[this.state(d)]);
      drafts.sort((a, b) => rank(a) - rank(b));
      // Abre as que pedem ação; com uma só integração, abre sempre.
      drafts.forEach(d => (d.expanded = drafts.length === 1 || this.state(d) === 'pending'));
      if (!drafts.some(d => d.expanded) && drafts.length) drafts[0].expanded = true;
      // 0083: veio do guia "Primeiros passos" para uma integração: ela primeiro, aberta e com o passo a passo.
      const focus = drafts.find(d => d.integration.description === this.data?.focus)
        ?? (only.length ? drafts.find(d => !d.integration.configured) ?? drafts[0] : undefined);
      if (focus) {
        drafts.forEach(d => (d.expanded = d === focus));
        focus.showGuide = !focus.integration.configured;
        drafts.splice(drafts.indexOf(focus), 1);
        drafts.unshift(focus);
      }
      this.drafts.set(drafts);
    } catch (e: any) {
      this.loadError.set(e?.error?.error ?? 'Não foi possível carregar suas integrações.');
    } finally {
      this.loading.set(false);
    }
  }

  /** 0108: GitHub tem os três caminhos (web, gh desta máquina, token colado). */
  isGitHub(draft: PluginDraft): boolean {
    return draft.integration.description === GITHUB_PLUGIN;
  }

  /** 0108: a conexão do GitHub mudou fora do formulário — relê a integração e mantém o painel aberto. */
  async reload(draft: PluginDraft): Promise<void> {
    try {
      const list = await this.service.loadIntegrations();
      const fresh = list.find(i => i.pluginId === draft.integration.pluginId);
      if (!fresh) return;
      this.drafts.update(all => all.map(d => (d.integration.pluginId === fresh.pluginId
        ? { ...this.toDraft(fresh, list), expanded: true, showFixed: d.showFixed, showGuide: d.showGuide && !fresh.configured }
        : d)));
      this.closeIfReady(fresh);
    } catch {
      // segue com o que está na tela
    }
  }

  state(draft: PluginDraft): IntegrationState {
    if (draft.integration.configured) return 'ok';
    return draft.integration.optional ? 'optional' : 'pending';
  }

  toggle(draft: PluginDraft): void {
    draft.expanded = !draft.expanded;
    this.touch();
  }

  toggleGuide(draft: PluginDraft): void {
    draft.showGuide = !draft.showGuide;
    this.touch();
  }

  toggleFixed(draft: PluginDraft): void {
    draft.showFixed = !draft.showFixed;
    this.touch();
  }

  /** Campos do usuário ainda vazios e obrigatórios (para o resumo do cabeçalho). */
  missing(draft: PluginDraft): number {
    return draft.fields.filter(f => !f.optional && !(f.value.trim() || (f.sensitive && f.hasSavedValue && !f.clear))).length;
  }

  isDirty(draft: PluginDraft): boolean {
    return draft.fields.some(f => f.clear || f.value !== f.initial);
  }

  readonly anyDirty = computed(() => this.drafts().some(d => this.isDirty(d)));

  /** Pode salvar parcialmente; o status (Configurado/Pendente) mostra se ainda falta algo. */
  canSave(draft: PluginDraft): boolean {
    return !draft.saving;
  }

  toggleClear(field: FieldDraft): void {
    field.clear = !field.clear;
    if (field.clear) field.value = '';
    this.touch();
  }

  /** Opções da lista de escolha: todas quando vazio ou igual a uma delas; senão, as que contêm o texto. */
  options(field: FieldDraft): string[] {
    const q = field.value.trim().toLowerCase();
    if (!q || field.suggestions.some(s => s.toLowerCase() === q)) return field.suggestions;
    return field.suggestions.filter(s => s.toLowerCase().includes(q));
  }

  touch(): void {
    // Zoneless: força a reavaliação do template após editar um campo do rascunho.
    this.drafts.update(d => [...d]);
  }

  discard(draft: PluginDraft): void {
    for (const f of draft.fields) {
      f.value = f.initial;
      f.clear = false;
    }
    draft.error = null;
    this.touch();
  }

  async save(draft: PluginDraft): Promise<void> {
    if (!this.canSave(draft)) return;

    const values: Record<string, string | null> = {};
    for (const f of draft.fields) {
      if (f.sensitive) {
        if (f.clear) values[f.key] = '';
        else if (f.value.trim()) values[f.key] = f.value.trim();
        // senão: omitido = mantém o valor salvo
      } else {
        values[f.key] = f.value.trim();
      }
    }

    draft.saving = true;
    draft.error = null;
    this.touch();
    try {
      const saved = await this.service.save(draft.integration.pluginId, values);
      this.drafts.update(list => list.map(d => (d === draft
        ? { ...this.toDraft(saved, list.map(d => d.integration)), expanded: !saved.configured || draft.expanded, showFixed: draft.showFixed,
            showGuide: draft.showGuide && !saved.configured }
        : d)));
      this.snackBar.open(`${saved.description}: integração salva`, 'Ok',
        { horizontalPosition: 'right', verticalPosition: 'top', duration: 4000 });
      if (isAiPlugin(saved.description)) {
        // 0111: na falta de IA, a ação continua quando a IA da tela fica pronta (uma chave, ou o executor escolhido e online).
        void this.aiRunner.load().then(info => {
          if (this.data?.closeWhenConfigured && this.data.executorAlternative && aiRunnerSummary(info)?.ready && saved.configured)
            setTimeout(() => this.dialogRef.close('configured'), 300);
        });
      }
      // Habilita/desabilita o "Pedir aprovação" na hora (0007).
      if (saved.description === TEAMS_PLUGIN_NAME) void this.teams.loadStatus();
      // 0108: token colado novo → confere a conta e o acesso à organização (mostra "Conectado como @login · via token").
      if (saved.description === GITHUB_PLUGIN && saved.configured && Object.entries(values).some(([k, v]) => k.toLowerCase() === 'token' && !!v)) {
        void this.github.check().then(() => this.reload(draft), () => undefined);
      } else {
        this.closeIfReady(saved);
      }
    } catch (e: any) {
      draft.saving = false;
      draft.error = e?.error?.error ?? 'Não foi possível salvar. Tente novamente.';
      this.touch();
    }
  }

  readonly placeholder = fieldPlaceholder;

  /** 0102: rótulo do valor numa lista de escolha (o valor salvo fora da lista aparece como está). */
  optionLabel(field: FieldDraft, value: string | null): string {
    return field.options.find(o => o.value.toLowerCase() === (value ?? '').toLowerCase())?.label ?? (value ?? '');
  }

  /** 0102: o valor salvo não está entre as opções (ex.: configurado antes da lista) — continua escolhível. */
  outsideOptions(field: FieldDraft): boolean {
    return !!field.value && !field.options.some(o => o.value.toLowerCase() === field.value.toLowerCase());
  }

  close(): void {
    this.dialogRef.close();
  }

  /** 0111: integração de IA (mostra o caminho de hoje: provedor ou executor). */
  isAi(draft: PluginDraft): boolean {
    return isAiPlugin(draft.integration.description);
  }

  /** 0111: alternativa sem chave — o executor do PRMake (Meus executores). */
  async openExecutors(): Promise<void> {
    const { ExecutorsDialogComponent } = await import('../executors-dialog/executors-dialog.component');
    this.dialog.open(ExecutorsDialogComponent, { width: '760px', maxWidth: '96vw', maxHeight: '92vh', panelClass: 'custom-dialog-container', autoFocus: false })
      .afterClosed().subscribe(() => void this.aiRunner.load());
  }

  /** Nomes das integrações do aviso "configurar agora". */
  readonly focusNames = computed(() => this.drafts().map(d => d.integration.description).join(', '));

  /**
   * 0111: "configurar agora" — a integração da ação ficou configurada: fecha e a ação continua. Na IA, só a chave de um provedor
   * conta (escolher o provedor ou o modo sozinho não resolve a falta da chave).
   */
  private closeIfReady(saved: UserIntegration): void {
    if (!this.data?.closeWhenConfigured || !saved.configured) return;
    const only = (this.data.only ?? (this.data.focus ? [this.data.focus] : [])).map(o => o.toLowerCase());
    if (only.length && !only.includes(saved.description.toLowerCase())) return;
    if (this.data.executorAlternative && isAiPlugin(saved.description)) return; // decide pela IA pronta (acima)
    setTimeout(() => this.dialogRef.close('configured'), 300);
  }

  private toDraft(integration: UserIntegration, list: UserIntegration[]): PluginDraft {
    // Campos fixos ocultos (0011, ex.: prompts longos) não aparecem para o usuário.
    const all = integration.fields.filter(f => !f.hidden).map(f => {
      // Opcionais (0011) não vêm preenchidos com a sugestão: com padrão, vale o global enquanto
      // o campo estiver vazio; sem padrão (ex.: estimativa inicial), só vale o que o usuário salvar.
      const optionalUnsaved = !!f.optional && !f.hasValue && !f.sensitive;
      const value = f.sensitive || optionalUnsaved ? '' : (f.value ?? '');
      return {
        key: f.key,
        label: f.label?.trim() || f.key,
        optional: !!f.optional,
        defaultValue: optionalUnsaved && f.usesGlobalDefault ? (f.value ?? null) : null,
        hint: optionalUnsaved && !f.usesGlobalDefault ? (f.value ?? null) : null,
        sensitive: f.sensitive,
        value,
        // Sugestão pré-preenchida (obrigatório não salvo) conta como alteração: ainda precisa salvar.
        initial: f.suggested && !f.hasValue ? '' : value,
        hasSavedValue: f.hasValue,
        suggested: f.suggested,
        clear: false,
        reveal: false,
        editable: f.editable !== false,
        suggestions: f.sensitive ? [] : (f.suggestions ?? []),
        help: f.help?.trim() || null,
        options: f.sensitive ? [] : (f.options ?? []),
      } satisfies FieldDraft;
    });
    return {
      integration,
      saving: false,
      error: null,
      expanded: false,
      showFixed: false,
      guide: guideFor(integration, list),
      showGuide: false,
      fields: all.filter(f => f.editable),
      fixed: all.filter(f => !f.editable),
    };
  }
}
