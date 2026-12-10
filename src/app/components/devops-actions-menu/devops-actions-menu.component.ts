import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { CdkOverlayOrigin, OverlayModule } from '@angular/cdk/overlay';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CcPopoverComponent } from '../popover/cc-popover.component';
import { CardFull } from '../card-details-dialog/card-full.model';
import {
  DevOpsActionsConfig, DevOpsActionsService, DevOpsCardAction, apiErrorMessage, isUserStoryCard,
} from '../../services/devops-actions.service';

type OptionId = 'card-details' | 'root-cause' | 'summary' | DevOpsCardAction;

interface MenuOption {
  id: OptionId;
  icon: string;
  label: string;
  /** Tooltip formatado (uma linha por item) com o que a opção faz. */
  details: string;
  /** Motivo do bloqueio (null = habilitada). */
  blockReason: string | null;
  /** Altera o card no DevOps: pede confirmação antes. */
  confirm: boolean;
}

const FIELD_AREA = 'System.AreaPath';
const FIELD_ORIGINAL = 'Microsoft.VSTS.Scheduling.OriginalEstimate';
const FIELD_REMAINING = 'Microsoft.VSTS.Scheduling.RemainingWork';

const SNACK = { direction: 'ltr', horizontalPosition: 'right', verticalPosition: 'top' } as const;

/**
 * Botão "Ações DevOps" da tela do card (feature 0011): substitui o "Salvar RC no DevOps" por um
 * menu (cc-popover) com as automações do DevOps para cards do tipo Bug. Cada opção explica no
 * tooltip o que faz (com os valores efetivos do usuário, do plugin AI Configurations) e, quando
 * bloqueada, mostra o cadeado e o motivo. As regras são revalidadas no backend.
 * Feature 0021: "Detalhes do card" (só leitura) também fica aqui, e o popover pode abrir a partir
 * do botão "⋯" do rodapé (`openAt`) quando o próprio botão não cabe na tela.
 */
@Component({
  selector: 'app-devops-actions-menu',
  standalone: true,
  imports: [OverlayModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule, CcPopoverComponent],
  template: `
    <span class="da-trigger-wrap" [matTooltip]="triggerTooltip()" matTooltipClass="devops-tooltip">
      @if (appearance() === 'bar') {
        <!-- Barra de ações do card (Bancada): o mesmo botão dos vizinhos (Card, Linha do tempo, PRs) -->
        <button mat-stroked-button class="da-trigger da-trigger--bar" cdkOverlayOrigin #origin="cdkOverlayOrigin" data-tour="wb-devops"
                aria-label="Ações DevOps" [disabled]="!cardFull() || cardLoading()" (click)="pop.toggle(origin)">
          @if (running()) { <mat-spinner diameter="16" class="da-trigger-spinner"></mat-spinner> }
          @else { <mat-icon>settings_suggest</mat-icon> }
          <span class="da-trigger__label">Ações DevOps</span>
        </button>
      } @else {
        <button mat-raised-button cdkOverlayOrigin #origin="cdkOverlayOrigin"
                [disabled]="!cardFull() || cardLoading()" (click)="pop.toggle(origin)">
          Ações DevOps
          @if (running()) { <mat-spinner diameter="16" class="da-trigger-spinner"></mat-spinner> }
          @else { <mat-icon>settings_suggest</mat-icon> }
        </button>
      }
    </span>

    <cc-popover #pop (opened)="onOpened()" (closed)="confirming.set(null)">
      <div class="da-list" role="menu">
        <div class="da-head">
          <mat-icon>settings_suggest</mat-icon>
          <span>Ações DevOps · #{{ cardNumber() }}</span>
          @if (configLoading()) { <mat-spinner diameter="14" class="ms-auto"></mat-spinner> }
        </div>

        @if (confirming(); as opt) {
          <div class="da-confirm">
            <div class="da-confirm__title"><mat-icon>{{ opt.icon }}</mat-icon>{{ opt.label }}?</div>
            <div class="da-confirm__details">{{ opt.details }}</div>
            <div class="da-confirm__actions">
              <button mat-button (click)="confirming.set(null)">Cancelar</button>
              <button mat-flat-button color="primary" (click)="execute(opt); pop.close()">
                <mat-icon>check</mat-icon>Confirmar
              </button>
            </div>
          </div>
        } @else {
          @for (opt of options(); track opt.id) {
            <span class="da-wrap" [matTooltip]="tooltipOf(opt)" matTooltipClass="devops-tooltip" matTooltipPosition="left">
              <button type="button" class="da-item" role="menuitem" [disabled]="!!opt.blockReason || running()"
                      (click)="select(opt, pop)">
                <mat-icon>{{ opt.icon }}</mat-icon><span>{{ opt.label }}</span>
                @if (opt.blockReason) { <mat-icon class="da-item__lock">lock</mat-icon> }
              </button>
            </span>
          }

          @if (isUs()) {
            <div class="da-note">
              <mat-icon>info</mat-icon>
              <span>Ações para User Story serão configuradas em breve.</span>
            </div>
          }
        }
      </div>
    </cc-popover>
  `,
  styles: [`
    :host { display: contents; }
    .da-trigger-wrap { display: inline-block; }
    .da-trigger-spinner { display: inline-block; margin-left: 6px; }
    .da-trigger--bar.mat-mdc-outlined-button { height: 32px; padding: 0 12px; border-radius: 8px; font-size: 13px; white-space: nowrap; }
    .da-trigger--bar .mat-icon { width: 16px; height: 16px; font-size: 16px; }
    .da-trigger--bar .da-trigger-spinner { margin: 0 6px 0 0; }

    .da-list { display: flex; flex-direction: column; gap: 1px; width: 290px; max-width: calc(100vw - 60px); margin: -6px -8px; }
    .da-head {
      display: flex; align-items: center; gap: 6px; padding: 2px 8px 8px;
      font-size: 12px; font-weight: 600;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 65%, transparent);
      border-bottom: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / 0.08)); margin-bottom: 4px;
    }
    .da-head mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--mat-sys-primary); }
    .da-wrap { display: block; }
    /* Mesmo visual dos atalhos rápidos da lista de PRs (pr-quick-actions) */
    .da-item {
      display: flex; align-items: center; gap: 10px; width: 100%; text-align: left;
      padding: 7px 8px; border: none; border-radius: 8px; background: none; font: inherit; font-size: 13px;
      color: var(--cc-text-1, inherit); cursor: pointer;
    }
    .da-item:hover:not(:disabled) { background: var(--cc-surface-2, rgb(var(--ink-rgb) / .06)); }
    .da-item:disabled { opacity: .45; cursor: default; }
    .da-item mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--cc-text-2, inherit); }
    .da-item__lock { margin-left: auto; font-size: 16px !important; width: 16px !important; height: 16px !important; }

    .da-note { display: flex; gap: 8px; align-items: flex-start; margin-top: 6px; padding: 8px;
      border-radius: 8px; font-size: 12px; background: color-mix(in srgb, var(--mat-sys-primary) 10%, transparent); }
    .da-note mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--mat-sys-primary); flex: none; }

    .da-confirm { display: flex; flex-direction: column; gap: 8px; padding: 2px 8px 4px; }
    .da-confirm__title { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; }
    .da-confirm__title mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--mat-sys-primary); }
    .da-confirm__details { white-space: pre-line; font-size: 12px; line-height: 1.5;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 75%, transparent); }
    .da-confirm__actions { display: flex; justify-content: flex-end; gap: 6px; }
  `],
})
export class DevOpsActionsMenuComponent {
  private service = inject(DevOpsActionsService);
  private snackBar = inject(MatSnackBar);

  readonly cardNumber = input<string | null>(null);
  /** `raised` = botão da tela de PR; `bar` = botão da barra de ações do card (Bancada). */
  readonly appearance = input<'raised' | 'bar'>('raised');
  /** Card do DevOps (null = não encontrado → botão desabilitado). */
  readonly cardFull = input<CardFull | null>(null);
  readonly cardLoading = input(false);
  /** Root cause local (Markdown) preenchido. */
  readonly hasRootCause = input(false);
  /** Registro do card já salvo no PRMake (o resumo é gravado nele). */
  readonly registerSaved = input(false);
  readonly hasSummary = input(false);
  /** "Salvar RC" em andamento (feito pela tela). */
  readonly rootCauseSaving = input(false);

  readonly openDetails = output<void>();
  readonly saveRootCause = output<void>();
  readonly openSummary = output<string>();
  /** Uma ação alterou o card no DevOps: a tela recarrega os detalhes e as pendências. */
  readonly changed = output<void>();

  private readonly pop = viewChild.required(CcPopoverComponent);
  private readonly trigger = viewChild.required<CdkOverlayOrigin>('origin');

  readonly config = signal<DevOpsActionsConfig | null>(null);
  readonly configLoading = signal(false);
  readonly confirming = signal<MenuOption | null>(null);
  private readonly actionRunning = signal(false);
  readonly running = computed(() => this.actionRunning() || this.rootCauseSaving());

  readonly isUs = computed(() => isUserStoryCard(this.cardFull()));

  readonly triggerTooltip = computed(() => {
    if (this.cardLoading()) return 'Carregando o card do DevOps…';
    return this.cardFull() ? 'Automações do DevOps para este card' : '🔒 Card não encontrado no DevOps';
  });

  readonly options = computed<MenuOption[]>(() => {
    const card = this.cardFull();
    const cfg = this.config();
    const details: MenuOption = {
      id: 'card-details', icon: 'fact_check', label: 'Detalhes do card', confirm: false,
      details: 'Campos, discussion, histórico e pendências do card no DevOps (só leitura).',
      blockReason: !card ? 'Card não encontrado no DevOps' : null,
    };
    const saveRc: MenuOption = {
      id: 'root-cause', icon: 'beenhere', label: 'Salvar RC no DevOps', confirm: false,
      details: 'Grava o Root Cause escrito aqui (convertido para HTML) no campo de Root Cause do card no DevOps.',
      blockReason: this.isUs() ? 'User Story não tem Root Cause'
        : !this.hasRootCause() ? 'Escreva o Root Cause antes de salvar no DevOps' : null,
    };
    if (!card || this.isUs()) return [details, saveRc];

    const loading = !cfg ? (this.configLoading() ? 'Carregando as configurações…' : 'Configurações do AI Configurations indisponíveis') : null;
    const pendencies = this.pendencies(card);
    const pendencyReason = pendencies.length ? `O card tem pendências: ${pendencies.join(', ')}` : null;
    const bug = cfg?.bug;

    const tip = bug?.testInProduction;
    const area = (card.fields?.[FIELD_AREA] ?? '') as string;
    const wrongArea = tip?.requiredArea && area.trim().toLowerCase() !== tip.requiredArea.trim().toLowerCase()
      ? `O card precisa estar na área ${tip.requiredArea} (está em ${area || '—'})` : null;

    const est = bug?.initialEstimate;
    const original = this.number(card, FIELD_ORIGINAL);
    const remaining = this.number(card, FIELD_REMAINING);

    return [
      details,
      saveRc,
      {
        id: 'summary', icon: 'translate', confirm: false,
        label: this.hasSummary() ? 'Resumo não técnico (ver/editar)' : 'Gerar resumo não técnico',
        details: [
          'Resumo não técnico (PT-BR + EN-US) do problema e da solução, para a discussion do card.',
          '• Ver o resumo salvo, editar ou gerar (de novo) com IA.',
          '• Salvar guarda no PRMake; Publicar cria (ou atualiza) o comentário na discussion.',
          '• A aba "Contexto enviado à IA" mostra tudo o que vai no prompt (card, discussion, timeline, PRs e diffs).',
        ].join('\n'),
        blockReason: loading ?? (!this.registerSaved() ? 'Salve o card no PRMake antes (botão Salvar)'
          : !bug?.summaryPrompt ? 'Prompt do resumo não configurado pelo administrador (AI Configurations)' : null),
      },
      {
        id: 'test-in-production', icon: 'rocket_launch', label: 'Mover para Test in production', confirm: true,
        details: [
          `• Área → ${tip?.area || '—'}`,
          `• Estado → ${tip?.state || '—'}`,
          ...(tip?.column ? [`• Coluna do board → ${tip.column}`] : []),
          tip?.comment ? `• Comentário na discussion: “${tip.comment}”` : '• Sem comentário',
          `Exige: card sem pendências${tip?.requiredArea ? ` e na área ${tip.requiredArea}` : ''}.`,
        ].join('\n'),
        blockReason: loading ?? pendencyReason ?? wrongArea
          ?? (!tip?.area || !tip?.state ? 'Área/estado de destino não configurados (AI Configurations)' : null),
      },
      {
        id: 'ready-for-qa', icon: 'fact_check', label: 'Mover para Ready for QA', confirm: true,
        details: [`• Estado → ${bug?.readyForQa.state || '—'}`, 'Exige: card sem pendências.'].join('\n'),
        blockReason: loading ?? pendencyReason
          ?? (!bug?.readyForQa.state ? 'Estado de Ready for QA não configurado (AI Configurations)' : null),
      },
      {
        id: 'initial-estimate', icon: 'schedule', label: 'Realizar estimativa inicial', confirm: true,
        details: [
          `• Original Estimate → ${this.fmt(est?.originalEstimate)}`,
          `• Remaining Work → ${this.fmt(est?.remainingWork)}`,
          `• Completed Work → ${this.fmt(est?.completedWork)}`,
          'Só para card sem Original Estimate. Valores definidos por você em Minhas integrações → AI Configurations.',
        ].join('\n'),
        blockReason: loading ?? (!est?.configured
          ? 'Preencha Original Estimate, Remaining Work e Completed Work em Minhas integrações → AI Configurations'
          : original ? `O card já tem Original Estimate (${this.fmt(original)})` : null),
      },
      {
        id: 'zero-remaining', icon: 'timer_off', label: 'Zerar Remaining', confirm: true,
        details: `• Remaining Work → 0${remaining ? ` (hoje: ${this.fmt(remaining)})` : ''}`,
        blockReason: !remaining ? 'O Remaining Work já está zerado' : null,
      },
    ];
  });

  tooltipOf(opt: MenuOption): string {
    return opt.blockReason ? `🔒 Bloqueado: ${opt.blockReason}\n\n${opt.label}\n${opt.details}` : `${opt.label}\n${opt.details}`;
  }

  /** Abre o menu ancorado em outro elemento (ex.: botão "⋯" do rodapé quando este não cabe). */
  openAt(origin?: CdkOverlayOrigin): void {
    if (!this.cardFull() || this.cardLoading()) return;
    this.pop().open(origin ?? this.trigger());
  }

  /** Relê a configuração a cada abertura (o usuário pode ter mudado em "Minhas integrações"). */
  async onOpened(): Promise<void> {
    if (this.configLoading() || !this.cardFull() || this.isUs()) return;
    await this.loadConfig();
  }

  /** Relê a configuração (ex.: depois de salvar em "Minhas integrações"). */
  async loadConfig(): Promise<void> {
    this.configLoading.set(true);
    try {
      this.config.set(await this.service.getConfig());
    } catch (e) {
      console.error('Falha ao carregar a configuração das Ações DevOps', e);
    } finally {
      this.configLoading.set(false);
    }
  }

  select(opt: MenuOption, pop: CcPopoverComponent): void {
    if (opt.blockReason) return;
    if (opt.confirm) {
      this.confirming.set(opt);
      return;
    }
    pop.close();
    if (opt.id === 'card-details') this.openDetails.emit();
    else if (opt.id === 'root-cause') this.saveRootCause.emit();
    else if (opt.id === 'summary') this.openSummary.emit(this.config()?.bug.summaryPrompt ?? '');
  }

  async execute(opt: MenuOption): Promise<void> {
    const card = this.cardNumber();
    if (!card || opt.id === 'card-details' || opt.id === 'root-cause' || opt.id === 'summary') return;

    this.confirming.set(null);
    this.actionRunning.set(true);
    try {
      const result = await this.service.run(card, opt.id);
      this.snackBar.open(result.message || `${opt.label}: concluído`, 'Ok', { ...SNACK, duration: 5000 });
      this.changed.emit();
    } catch (e) {
      this.snackBar.open(apiErrorMessage(e, `Não foi possível concluir: ${opt.label}`), 'Ok', { ...SNACK, duration: 8000 });
    } finally {
      this.actionRunning.set(false);
    }
  }

  private pendencies(card: CardFull): string[] {
    const a = card.alerts;
    if (!a) return [];
    return [
      a.missingRootCause && 'Root Cause',
      a.missingResolutionType && 'Resolution Type',
      a.missingGeneralClassification && 'General Classification',
      a.missingClassification && 'Classification',
      a.missingBugType && 'Bug Type',
      a.remainingNotZero && 'Remaining não zerado',
    ].filter((x): x is string => !!x);
  }

  private number(card: CardFull, field: string): number | null {
    const v = card.fields?.[field];
    return typeof v === 'number' && v !== 0 ? v : null;
  }

  private fmt(v: number | null | undefined): string {
    return v === null || v === undefined ? '—' : String(v);
  }
}
