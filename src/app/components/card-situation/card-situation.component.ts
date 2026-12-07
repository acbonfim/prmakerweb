import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { renderMarkdown } from '../../helpers/markdown-ext';
import { CliipboardService } from '../../services/cliipboard.service';
import { apiErrorMessage } from '../../services/devops-actions.service';
import { CodeRefHostDirective } from '../code-ref/code-ref-host.directive';
import {
  MARKDOWN_VIEW_DIALOG, MarkdownViewDialogComponent, MarkdownViewDialogData,
} from '../markdown-view/markdown-view-dialog.component';
import {
  CardPostMode, CardSituation, CardSituationPullRequest, CardSituationService, cardPostMode, shortDateTime, situationAgo, situationDate, situationMeta,
} from './card-situation.service';

const COLLAPSED_KEY = 'prmake.situation-collapsed';

/**
 * Cartão "Situação atual" (0075/F4) no topo do plano: em que pé o card está, o que é aguardado, desde
 * quando, de quem e o que vem depois — fatos do PRMake (PRs, chamados, QA, perguntas, DevOps), o
 * contexto da passagem (handoff da skill, com links de código) e o próximo passo. Some quando nada é
 * aguardado (`kind === 'none'`). Copiar resumo (markdown + HTML) e Publicar no DevOps (manual, com
 * confirmação — a discussion é lida pelo cliente). Tempo real pelo `CardSituationService`.
 *
 * 0076: linha da discussion (publicado quando/por quem · ver o que foi publicado), faixa "o resumo mudou
 * e está pronto" (ver · publicar) e a preferência "Publicar automaticamente" do usuário; ícones `mat-icon`
 * pelo tipo (o emoji que vem do back é ignorado).
 */
@Component({
  selector: 'app-card-situation',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatSlideToggleModule, MatTooltipModule, CodeRefHostDirective],
  templateUrl: './card-situation.component.html',
  styleUrl: './card-situation.component.css',
  host: { '[class.sit-host--pop]': "variant() === 'popover'" },
})
export class CardSituationComponent {
  readonly cardNumber = input<string | number | null | undefined>(null);
  /** `popover`: dentro do botão da barra de horas da Bancada — sempre aberto, sem recolher e sem moldura própria. */
  readonly variant = input<'card' | 'popover'>('card');

  private svc = inject(CardSituationService);
  private clipboard = inject(CliipboardService);
  private dialog = inject(MatDialog);

  readonly card = computed(() => {
    const c = this.cardNumber();
    return c === null || c === undefined ? '' : `${c}`.trim();
  });
  readonly situation = computed<CardSituation | null>(() => {
    const card = this.card();
    return card ? this.svc.situationOf(card)() : null;
  });
  /** Mostra o cartão: há algo sendo aguardado. */
  readonly visible = computed(() => {
    const s = this.situation();
    return !!s && !!s.kind && s.kind !== 'none';
  });

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  private readonly collapsedPref = signal(loadCollapsed());
  readonly collapsed = computed(() => this.variant() !== 'popover' && this.collapsedPref());
  readonly showDone = signal(false);
  readonly confirmPublish = signal(false);
  readonly publishing = signal(false);
  readonly publishResult = signal<{ ok: boolean; text: string } | null>(null);
  /** Relógio dos "há X" (1 min). */
  readonly now = signal(Date.now());

  /** Ícone do tipo (mat-icon). */
  readonly kindIcon = computed(() => situationMeta(this.situation()?.kind)?.icon ?? 'pending_actions');

  /** Preferência de publicação automática do usuário logado (0076). */
  readonly postSettings = this.svc.postSettings;
  readonly savingAuto = signal(false);
  readonly autoError = signal<string | null>(null);
  /** O toggle: a preferência efetiva do usuário (a dele ou o padrão). */
  readonly autoChecked = computed(() => this.postSettings()?.effective ?? this.situation()?.autoPost ?? false);
  /** Neste card vale outra preferência (a do dono do plano). */
  readonly autoDiffers = computed(() => {
    const st = this.postSettings();
    const s = this.situation();
    return !!st && !!s && st.effective !== s.autoPost;
  });
  // ── 0078: modo de publicação deste card ─────────────────────────────────────────────────────────

  readonly cardModes: { id: CardPostMode; label: string; hint: string }[] = [
    { id: 'auto', label: 'Automático', hint: 'Neste card o PRMake publica e atualiza o resumo sozinho' },
    { id: 'manual', label: 'Manual', hint: 'Neste card só publica quando você clicar em Publicar' },
    { id: 'follow', label: 'Seguir minha preferência', hint: 'Usa o "Publicar automaticamente" (ou o padrão do PRMake)' },
  ];
  readonly cardMode = computed<CardPostMode>(() => cardPostMode(this.situation()));
  readonly savingMode = signal<CardPostMode | null>(null);
  readonly modeError = signal<string | null>(null);
  /** "Vale: automático — escolhido neste card" / "— sua preferência" / "— padrão do PRMake". */
  readonly modeSource = computed(() => {
    const s = this.situation();
    if (!s) return '';
    const on = s.autoPost ? 'automático' : 'manual';
    switch (s.autoPostSource) {
      case 'card': return `Vale: ${on} — escolhido neste card`;
      case 'user': return `Vale: ${on} — ${this.autoDiffers() ? 'preferência do dono do plano' : 'sua preferência'}`;
      default: return `Vale: ${on} — padrão do PRMake`;
    }
  });

  /** "em 04/11 às 11:58". */
  readonly publishedWhen = computed(() => shortDateTime(this.situation()?.publishedAt));

  readonly handoffHtml = computed(() => md(this.situation()?.handoff));
  readonly checklistHtml = computed(() => md(this.situation()?.qaChecklist));
  readonly nextHtml = computed(() => md(this.situation()?.next));
  readonly since = computed(() => {
    const s = this.situation();
    // Card 79738: agendado mostra para quando, não desde quando.
    if (s?.kind === 'scheduled') return s.scheduledAt ? `para ${shortDateTime(s.scheduledAt)}` : '';
    return situationAgo(s?.since, this.now());
  });
  readonly sinceTitle = computed(() => {
    const s = this.situation();
    if (s?.kind === 'scheduled') return s.scheduledAt ? `Agendado para ${situationDate(s.scheduledAt)} — começa sozinho no horário` : '';
    const at = situationDate(s?.since);
    return at ? `Desde ${at}` : '';
  });
  readonly devOps = computed(() => {
    const s = this.situation();
    if (!s?.devOpsState && !s?.devOpsColumn) return '';
    return [s.devOpsState, s.devOpsColumn && s.devOpsColumn !== s.devOpsState ? s.devOpsColumn : null].filter(Boolean).join(' · ');
  });
  /** A etapa só aparece quando diz algo além do título (ex.: "Aguardando chamado" · etapa "Chamado: X"). */
  readonly showStep = computed(() => {
    const s = this.situation();
    return !!s?.stepTitle && s.stepTitle.trim().toLowerCase() !== (s.title ?? '').trim().toLowerCase();
  });
  readonly showQa = computed(() => {
    const s = this.situation();
    return !!s && (s.kind === 'qa-validation' || !!s.devTestInQaAt || !!s.devTestInQaError);
  });

  private watched: string | null = null;

  constructor() {
    effect(() => {
      const card = this.card();
      untracked(() => this.switchCard(card));
    });
    const timer = setInterval(() => this.now.set(Date.now()), 60_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      if (this.watched) this.svc.unwatch(this.watched);
    });
  }

  private switchCard(card: string): void {
    if (card === this.watched) return;
    if (this.watched) this.svc.unwatch(this.watched);
    this.watched = card || null;
    this.confirmPublish.set(false);
    this.publishResult.set(null);
    this.error.set(null);
    if (!card) return;
    this.svc.watch(card);
    this.reload(card);
    this.svc.loadPostSettings().catch(() => undefined);
  }

  /** 1ª carga do cartão: com o DevOps (estado/coluna); mostra o que já estava em cache enquanto isso. */
  reload(card = this.card()): void {
    if (!card) return;
    this.loading.set(true);
    this.error.set(null);
    this.svc.load(card, { devops: true, force: true }).then(
      () => { if (card === this.card()) this.loading.set(false); },
      (err) => {
        if (card !== this.card()) return;
        this.loading.set(false);
        this.error.set(apiErrorMessage(err, 'Não foi possível carregar a situação do card.'));
      },
    );
  }

  toggleCollapsed(): void {
    const v = !this.collapsedPref();
    this.collapsedPref.set(v);
    try { localStorage.setItem(COLLAPSED_KEY, v ? '1' : '0'); } catch { /* sem storage */ }
  }

  ago(iso: string | null | undefined): string {
    return situationAgo(iso, this.now());
  }

  date(iso: string | null | undefined): string {
    return situationDate(iso);
  }

  /** "repo → destino". */
  prRoute(pr: CardSituationPullRequest): string {
    return [pr.repository, pr.targetBranch].filter(Boolean).join(' → ');
  }

  /** Ícone (mat-icon) do CI do PR. */
  ciIcon(checks: string | null | undefined): string {
    switch ((checks ?? '').toLowerCase()) {
      case 'success': return 'check_circle';
      case 'failure': return 'cancel';
      case 'pending': return 'schedule';
      default: return '';
    }
  }

  ciLabel(checks: string | null | undefined): string {
    switch ((checks ?? '').toLowerCase()) {
      case 'success': return 'CI passou';
      case 'failure': return 'CI falhou';
      case 'pending': return 'CI rodando';
      default: return '';
    }
  }

  copy(): void {
    const s = this.situation();
    if (!s?.markdown) return;
    void this.clipboard.copyRichToClipboard(renderMarkdown(s.markdown, { codeRefs: false }), s.markdown);
  }

  askPublish(): void {
    this.publishResult.set(null);
    this.confirmPublish.set(true);
  }

  async publish(): Promise<void> {
    const s = this.situation();
    const card = this.card();
    if (!s?.markdown || !card || this.publishing()) return;
    this.publishing.set(true);
    try {
      // 0076: o servidor monta o HTML (o mesmo da publicação automática).
      await this.svc.publish(card);
      this.publishResult.set({ ok: true, text: 'Resumo publicado na discussion do card no DevOps.' });
      this.confirmPublish.set(false);
      this.svc.load(card, { force: true }).catch(() => undefined);
    } catch (err) {
      this.publishResult.set({ ok: false, text: apiErrorMessage(err, 'Não foi possível publicar no DevOps.') });
    } finally {
      this.publishing.set(false);
    }
  }

  // ── 0076: o que foi publicado, o que está pronto e a publicação automática ────────────────────

  /** Diálogo com o último texto publicado na discussion. */
  viewPublished(): void {
    const s = this.situation();
    if (!s?.publishedMarkdown) return;
    this.openText({
      title: 'Publicado na discussion',
      subtitle: ['Discussion do card no DevOps', this.publishedWhen() && `em ${this.publishedWhen()}`, s.publishedBy && `por ${s.publishedBy}`]
        .filter(Boolean).join(' · '),
      icon: 'forum',
      markdown: s.publishedMarkdown,
      codeRefs: false,
      reRefs: false,
      note: 'É este o texto que o cliente lê na discussion do card.',
    });
  }

  /** Diálogo com o resumo atual (pronto para publicar); "Publicar" pede a confirmação. */
  viewPending(): void {
    const s = this.situation();
    if (!s?.markdown) return;
    const ref = this.openText({
      title: 'Resumo da situação',
      subtitle: s.publishPending ? 'Mudou desde a última publicação — ainda não está na discussion' : 'Igual ao publicado na discussion',
      icon: 'summarize',
      markdown: s.markdown,
      codeRefs: false,
      reRefs: false,
      primaryAction: s.publishPending ? 'Publicar…' : null,
    });
    ref.afterClosed().subscribe(r => { if (r === 'primary') this.askPublish(); });
  }

  /** Liga/desliga a publicação automática (preferência do usuário) e recarrega a situação. */
  async setAutoPost(value: boolean | null): Promise<void> {
    if (this.savingAuto()) return;
    this.savingAuto.set(true);
    this.autoError.set(null);
    try {
      await this.svc.savePostSettings(value);
      const card = this.card();
      if (card) await this.svc.load(card, { force: true }).catch(() => undefined);
    } catch (err) {
      this.autoError.set(apiErrorMessage(err, 'Não foi possível salvar a preferência.'));
    } finally {
      this.savingAuto.set(false);
    }
  }

  /** 0078: publicação só deste card — Automático, Manual ou volta a seguir a preferência (null). */
  async setCardMode(mode: CardPostMode): Promise<void> {
    const card = this.card();
    if (!card || this.savingMode() || mode === this.cardMode()) return;
    this.savingMode.set(mode);
    this.modeError.set(null);
    try {
      await this.svc.setCardAutoPost(card, mode === 'follow' ? null : mode === 'auto');
    } catch (err) {
      this.modeError.set(apiErrorMessage(err, 'Não foi possível mudar a publicação deste card.'));
    } finally {
      this.savingMode.set(null);
    }
  }

  private openText(data: MarkdownViewDialogData) {
    return this.dialog.open<MarkdownViewDialogComponent, MarkdownViewDialogData, 'primary' | undefined>(
      MarkdownViewDialogComponent, { ...MARKDOWN_VIEW_DIALOG, data: { card: this.card(), ...data } });
  }
}


function md(text: string | null | undefined): string {
  return text?.trim() ? renderMarkdown(text, { codeRefs: true, reRefs: true }) : '';
}

function loadCollapsed(): boolean {
  try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
}
