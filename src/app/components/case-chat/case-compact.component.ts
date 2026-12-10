import { SpecialistAvatarComponent, SpecialistKind } from './specialist-avatar.component';
import { MakoAvatarComponent } from '../mako/mako-avatar.component';
import { CaseIntentComponent } from './case-intent.component';
import { CaseLiveComponent } from './case-live.component';
import { Component, ElementRef, Injector, OnDestroy, ViewChild, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CaseChatService } from '../../services/case-chat.service';
import { CaseChatStore, CaseRoom, PendingFile } from '../../services/case-chat-store.service';
import { UserPhotoService } from '../../services/user-photo.service';
import { planApiError } from '../../services/execution-plan.service';
import { PlanMarkdownPipe } from '../execution-plan/plan-markdown.pipe';
import { CodeRefHostDirective } from '../code-ref/code-ref-host.directive';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';
import { CASE_CHAT_EVENT, CaseAction, CaseChatRealtimePayload, CaseChoicePick, CaseDelivery, CaseFile, CaseMessage, CaseProposal, CaseViewMessage, SPECIALIST_NAME,
  answersEveryMessage, isRunActive,
  quickOf, specialistNameOf, startersOf } from './case-chat.model';
import { StickyScroll, flyToChat } from './chat-motion';
import { CaseProposalDialogComponent, CaseProposalDialogData } from './case-proposal-dialog.component';
import { openCaseChat } from './open-case-chat';
import { openCaseFile } from './open-case-file';
import { CaseComposer, CaseComposerService } from './case-composer.service';
import { ComposerAction, ComposerSuggestion } from './composer-suggest';
import { ComposerSuggestComponent } from './composer-suggest.component';
import { WorkRefClick, WorkRefHighlightDirective } from './work-ref-highlight.directive';
import { CaseCardType } from '../../helpers/work-item-type-icons';
import { VoiceRecorder, VoiceResult } from './voice-recorder';
import { CaseChoiceComponent } from './case-choice.component';
import { composerHint, silentTail } from './specialist-call';
import { readPickedFiles, unreadableMessage } from '../../helpers/picked-files';
import { WsService } from '../../services/ws.service';
import { executionPlanGroup } from '../execution-plan/execution-plan.model';
import { CaseThread, DEFAULT_THREAD_TITLE, cleanTitle, isThreadOf, recallThread, relativeTime, rememberThread, sortThreads, supportsThreads,
  threadTitle } from './case-threads';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 20;
const TYPING_TTL_MS = 6000;
const TYPING_EVERY_MS = 4000;

/**
 * 0081: o Especialista do caso em versão compacta, no lugar da antiga linha do tempo (coluna da direita do card). Lê o
 * mesmo estado do modal ({@link CaseChatStore}): mensagens ao vivo pelo WebSocket, o que ele está fazendo, quem está
 * digitando, proposta e ações pendentes, pontos e arquivos — e um campo para escrever (o rascunho é o mesmo do modal).
 * "Expandir" abre o modal grande (voz, contexto, histórico, ferramentas por mensagem).
 */
@Component({
  selector: 'app-case-compact',
  standalone: true,
  imports: [CaseIntentComponent, SpecialistAvatarComponent, DatePipe, FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, PlanMarkdownPipe, CodeRefHostDirective, UserAvatarComponent, CaseChoiceComponent,
    ComposerSuggestComponent, WorkRefHighlightDirective, MakoAvatarComponent, CaseLiveComponent],
  templateUrl: './case-compact.component.html',
  styleUrls: ['./case-compact.component.css']
})
export class CaseCompactComponent implements OnDestroy {
  /** Chave do caso (card, `E123` ou `PRMAKE`) — itens, ferramentas e fotografias de código são dela. */
  readonly card = input<string | null>(null);
  /** Tipo do card (as ferramentas da conversa grande mudam com ele). */
  readonly cardType = input<CaseCardType>('bug');
  /** 0099: conversa de um épico da Mesa de gestão (chave `E{n}`) — rótulos e sugestões de gestão. */
  readonly epic = computed(() => this.cardType() === 'epic');
  /** 0112: conversa do Especialista do PRMake na Governança (não é card: sem itens nem ferramentas de card). */
  readonly prmake = computed(() => this.cardType() === 'prmake');
  /** 0123: conversa do Mako (assistente pessoal) — o mascote no lugar do ícone e o nome dele. */
  readonly mako = computed(() => this.cardType() === 'mako');
  /** 0127: tom do robozinho do especialista. */
  readonly spKind = computed<SpecialistKind>(() => this.epic() ? 'epic' : this.prmake() ? 'prmake' : 'case');
  /** Sugestões da conversa vazia e atalhos sobre o campo — as mesmas da conversa grande. */
  readonly starters = computed(() => startersOf(this.cardType()));
  readonly quick = computed(() => quickOf(this.cardType()));
  /** Item de trabalho criado/aberto por uma ferramenta da conversa grande (o hospedeiro mostra o item). */
  readonly itemOpened = output<number>();
  /** Bancada: mostra a seta que recolhe o painel para a direita (o hospedeiro esconde e mostra a seta de volta). */
  readonly collapsible = input(false);
  readonly collapse = output<void>();

  // ── 0116: várias conversas (Mesa de gestão e Especialista do PRMake) ───────────────────────────
  /** O tipo aceita conversas a mais (a Bancada não). */
  readonly multi = computed(() => supportsThreads(this.cardType()) && !!this.card());
  /** Conversa a mais aberta (null = a principal). */
  readonly openKey = signal<string | null>(null);
  /** A conversa aberta: a principal (a chave do caso) ou a mais (`E123~2`) — mensagens, envio, /clear são dela. */
  readonly conv = computed<string | null>(() => {
    const c = this.card();
    const k = this.openKey();
    return c && this.multi() && isThreadOf(k, c) ? k : c;
  });
  readonly threads = signal<CaseThread[]>([]);
  /** A lista de conversas está aberta (no lugar da conversa). */
  readonly listing = signal(false);
  readonly thread = computed(() => this.threads().find((t) => t.key === this.conv()) ?? null);
  readonly onThread = computed(() => !!this.card() && this.conv() !== this.card());
  /** Voltar só quando existe mais de uma conversa. */
  readonly canGoBack = computed(() => this.multi() && this.threads().length > 1);
  readonly headTitle = computed(() => this.onThread() ? threadTitle(this.thread(), this.specialistName()) : null);
  readonly editingTitle = signal(false);
  titleDraft = '';
  readonly creating = signal(false);
  readonly relative = (iso: string) => relativeTime(iso, this.now());
  readonly titleOf = (t: CaseThread) => threadTitle(t, this.specialistName());
  private threadsCase: string | null = null;
  private threadsTimer?: ReturnType<typeof setTimeout>;
  private ws = inject(WsService);

  private store = inject(CaseChatStore);
  private api = inject(CaseChatService);
  private dialog = inject(MatDialog);
  private snack = inject(MatSnackBar);
  private host = inject(ElementRef<HTMLElement>);
  readonly photos = inject(UserPhotoService);
  // Na Mesa a principal é o Especialista de gestão (o mesmo nome do cabeçalho).
  readonly specialistName = computed(() => this.epic() ? 'Especialista de gestão' : specialistNameOf(this.cardType()));
  readonly headName = computed(() => this.mako() ? 'Mako' : this.prmake() ? 'Especialista do PRMake' : this.epic() ? 'Especialista de gestão' : 'Especialista do caso');
  private composerSvc = inject(CaseComposerService);
  /** 0090: `/` comandos e ferramentas, `#` itens de trabalho (o mesmo do modal). */
  readonly composer = new CaseComposer(this.composerSvc, () => this.card(), () => this.cardType());

  @ViewChild('scroll') private set scrollEl(ref: ElementRef<HTMLDivElement> | undefined) {
    this.scrollRef = ref;
    if (ref) this.sticky.attach(ref.nativeElement);
    else this.sticky.detach();
  }
  private scrollRef?: ElementRef<HTMLDivElement>;
  @ViewChild('box') private boxRef?: ElementRef<HTMLTextAreaElement>;
  @ViewChild(CodeRefHostDirective) private refHost?: CodeRefHostDirective;
  @ViewChild('picker') private pickerRef?: ElementRef<HTMLInputElement>;

  private injector = inject(Injector);
  private watching: string | null = null;
  /** Abre na mensagem mais nova e segue o fim enquanto o conteúdo cresce, até a pessoa rolar para cima. */
  readonly sticky = new StickyScroll(60, () => this.markSeen());
  /** Mensagens que chegaram com a conversa aberta (entram animadas); as que já estavam, não. */
  readonly fresh = new Set<string>();
  private known: Set<string> | null = null;
  /** O botão de enviar "decola" a cada envio. */
  readonly launching = signal(false);
  private launchTimer?: ReturnType<typeof setTimeout>;
  private lastTypingSent = 0;
  private clock = setInterval(() => this.now.set(Date.now()), 1000);
  readonly now = signal(Date.now());
  readonly dropping = signal(false);
  /** Mensagens com "o que ele fez" aberto. */
  readonly openSteps = signal<Set<string>>(new Set());

  readonly room = computed<CaseRoom | null>(() => {
    const c = this.conv();
    return c ? this.store.room(c) : null;
  });
  readonly chat = computed(() => this.room()?.chat() ?? null);
  readonly loading = computed(() => this.room()?.loading() ?? false);
  readonly loadError = computed(() => this.room()?.loadError() ?? false);
  readonly status = computed(() => {
    const c = this.conv();
    return c ? this.store.status(c)() : null;
  });
  /** As do servidor e, no fim, as que estão saindo deste navegador (⏱). */
  readonly messages = computed<CaseViewMessage[]>(() => this.room()?.view() ?? []);
  readonly run = computed(() => this.chat()?.run ?? null);
  readonly working = computed(() => isRunActive(this.run()));
  /** 0124: o texto que ele está escrevendo agora (rascunho em tempo real; some quando a resposta gravada chega). */
  readonly liveDraft = computed(() => this.room()?.live() ?? null);
  readonly runLabel = computed(() => {
    const r = this.run();
    if (!r || !isRunActive(r)) return null;
    if (r.status === 'queued') return r.waitReason || 'Na fila — começa em instantes';
    return r.currentActivity?.label ?? 'Pensando…';
  });
  readonly proposalsById = computed(() => new Map((this.chat()?.proposals ?? []).map((p) => [p.id, p])));
  readonly actionsById = computed(() => new Map((this.chat()?.actions ?? []).map((a) => [a.id, a])));
  readonly pendingProposal = computed(() => (this.chat()?.proposals ?? []).filter((p) => p.status === 'pending').at(-1) ?? null);
  readonly pendingActions = computed(() => (this.chat()?.actions ?? []).filter((a) => a.status === 'pending'));
  readonly agreed = computed(() => (this.chat()?.points ?? []).filter((p) => p.status === 'agreed'));
  readonly agreedText = computed(() => this.agreed().map((p) => '• ' + p.text).join('\n'));
  readonly files = computed(() => this.chat()?.files ?? []);
  readonly people = computed(() => this.chat()?.participants ?? []);
  /** Com 2+ pessoas o especialista só entra com "?" ou @especialista — a caixa lembra e a mensagem que não chamou ganha "Chamar". */
  readonly placeholder = computed(() => this.mako()
    ? (this.working() ? 'Escreva — o Mako lê quando terminar' : 'Fale com o Mako… (/ comandos, # item, cole prints e arquivos)')
    : composerHint(this.callers(), this.working()));
  readonly silent = computed(() => this.working() ? new Set<string>() : silentTail(this.messages(), this.callers()));
  /** 0112: o Especialista do PRMake responde toda mensagem — conta como uma pessoa só para o "chamar". */
  private readonly callers = computed(() => answersEveryMessage(this.cardType()) ? 1 : this.people().length);
  readonly calling = signal(false);

  /** @ menciona as pessoas da conversa (e o especialista), como na conversa grande. */
  readonly mentionQuery = signal<string | null>(null);
  readonly mentionOptions = computed(() => {
    const q = (this.mentionQuery() ?? '').toLowerCase();
    const names = [SPECIALIST_NAME.split(' ')[0], ...this.people().map((p) => p.name.split(' ')[0])];
    return Array.from(new Set(names)).filter((n) => n.toLowerCase().startsWith(q)).slice(0, 6);
  });

  /** Mensagem de voz (mesmo gravador da conversa grande). */
  readonly voice = new VoiceRecorder();
  readonly voiceReview = signal<VoiceResult | null>(null);
  voiceTranscript = '';
  readonly canRecord = VoiceRecorder.supported();
  readonly sendingVoice = signal(false);
  readonly typingNames = computed(() => {
    const now = this.now();
    return Object.entries(this.room()?.typing() ?? {}).filter(([, at]) => now - at < TYPING_TTL_MS).map(([name]) => name);
  });
  readonly replyTo = computed(() => this.room()?.replyTo() ?? null);
  readonly pending = computed(() => this.room()?.pending() ?? []);

  get draft(): string { return this.room()?.draft.text ?? ''; }
  set draft(v: string) { const r = this.room(); if (r) r.draft.text = v; }

  constructor() {
    // 0116: caso com conversas a mais — volta na conversa que estava aberta, carrega a lista e escuta o grupo do caso.
    effect(() => {
      const c = this.multi() ? this.card() : null;
      untracked(() => this.followCase(c));
    });
    effect(() => {
      const c = this.conv();
      if (c === this.watching) return;
      if (this.watching) this.store.unwatch(this.watching);
      this.watching = c;
      this.known = null;
      this.fresh.clear();
      this.sticky.toEnd();
      if (c) this.store.watch(c);
    });
    effect(() => {
      const c = this.chat();
      const list = this.messages();
      if (!c) return;
      untracked(() => {
        this.trackFresh(list);
        this.photos.ensure([...c.participants.map((p) => p.userId), ...c.messages.map((m) => m.authorUserId)]);
        if (this.sticky.atEnd()) afterNextRender(() => this.markSeen(), { injector: this.injector });
      });
    });
  }

  ngOnDestroy(): void {
    if (this.voice.recording()) this.voice.cancel();
    if (this.watching) this.store.unwatch(this.watching);
    this.followCase(null);
    this.ws.off(CASE_CHAT_EVENT, this.onThreadsRealtime);
    clearTimeout(this.threadsTimer);
    clearInterval(this.clock);
    clearTimeout(this.launchTimer);
    this.sticky.detach();
  }

  // ── Conversas (0116) ────────────────────────────────────────────────────────────────────────────

  private listeningThreads = false;

  /** Troca o caso acompanhado: sai do grupo anterior, entra no novo, lembra a conversa aberta e carrega a lista. */
  private followCase(caseKey: string | null): void {
    if (caseKey === this.threadsCase) return;
    if (this.threadsCase) this.ws.removeFromGroup(executionPlanGroup(this.threadsCase));
    this.threadsCase = caseKey;
    this.threads.set([]);
    this.listing.set(false);
    this.editingTitle.set(false);
    this.openKey.set(caseKey ? recallThread(caseKey) : null);
    if (!caseKey) return;
    this.ws.startConnection();
    this.ws.addToGroup(executionPlanGroup(caseKey));
    if (!this.listeningThreads) {
      this.listeningThreads = true;
      this.ws.on(CASE_CHAT_EVENT, this.onThreadsRealtime);
    }
    this.loadThreads();
  }

  /** `threads` no grupo do caso → relê a lista; `threadDeleted` da conversa aberta → volta para a lista. */
  private onThreadsRealtime = (p: CaseChatRealtimePayload): void => {
    const card = p?.cardNumber != null ? `${p.cardNumber}` : null;
    const caseKey = this.threadsCase;
    if (!card || !caseKey) return;
    if (p.action === 'threads' && card === caseKey) {
      clearTimeout(this.threadsTimer);
      this.threadsTimer = setTimeout(() => this.loadThreads(), 300);
      return;
    }
    if (p.action === 'threadDeleted' && card === this.conv() && card !== caseKey) {
      this.threads.update((list) => list.filter((t) => t.key !== card));
      this.afterThreadGone(caseKey);
    }
  };

  loadThreads(): void {
    const caseKey = this.threadsCase;
    if (!caseKey) return;
    this.api.threads(caseKey).subscribe({
      next: (list) => {
        if (caseKey !== this.threadsCase) return;
        const sorted = sortThreads(list ?? []);
        this.threads.set(sorted);
        // A conversa lembrada (ou aberta) não existe mais: volta para a principal.
        const k = this.openKey();
        if (k && !sorted.some((t) => t.key === k)) this.open(null);
      },
      error: () => { /* a lista é complemento: a conversa aberta continua funcionando */ }
    });
  }

  /** Abre a conversa (null = a principal) e fecha a lista. */
  open(key: string | null): void {
    const caseKey = this.card();
    const target = caseKey && key && key !== caseKey && isThreadOf(key, caseKey) ? key : null;
    this.openKey.set(target);
    if (caseKey) rememberThread(caseKey, target);
    this.listing.set(false);
    this.editingTitle.set(false);
  }

  showList(): void {
    this.editingTitle.set(false);
    this.listing.set(true);
    this.loadThreads();
  }

  newThread(): void {
    const caseKey = this.card();
    if (!caseKey || this.creating()) return;
    this.creating.set(true);
    this.api.newThread(caseKey).subscribe({
      next: (t) => {
        this.creating.set(false);
        this.threads.update((list) => sortThreads([...list.filter((x) => x.key !== t.key), t]));
        this.open(t.key);
        afterNextRender(() => this.boxRef?.nativeElement.focus(), { injector: this.injector });
      },
      error: (e) => {
        this.creating.set(false);
        this.snack.open(planApiError(e, 'Não foi possível abrir uma conversa nova.'), 'Fechar', { duration: 8000 });
      }
    });
  }

  startEditTitle(): void {
    const t = this.thread();
    if (!t || t.main) return;
    this.titleDraft = t.title ?? DEFAULT_THREAD_TITLE;
    this.editingTitle.set(true);
    afterNextRender(() => {
      const input = this.host.nativeElement.querySelector('.ck__title-input') as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }, { injector: this.injector });
  }

  cancelTitle(): void {
    this.editingTitle.set(false);
  }

  saveTitle(): void {
    if (!this.editingTitle()) return;
    this.editingTitle.set(false);
    const t = this.thread();
    const title = cleanTitle(this.titleDraft);
    if (!t || t.main || !title || title === t.title) return;
    const before = t;
    this.threads.update((list) => list.map((x) => x.key === t.key ? { ...x, title, titleSource: 'person' } : x));
    this.api.renameThread(t.key, title).subscribe({
      error: (e) => {
        this.threads.update((list) => list.map((x) => x.key === before.key ? before : x));
        this.snack.open(planApiError(e, 'Não foi possível mudar o título.'), 'Fechar', { duration: 8000 });
      }
    });
  }

  titleKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') { event.preventDefault(); this.saveTitle(); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.cancelTitle(); }
  }

  async deleteThread(t: CaseThread, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (t.main) return;
    const name = threadTitle(t, this.specialistName());
    if (!(await this.composerSvc.confirmDeleteThread(name))) return;
    const caseKey = this.card();
    this.api.deleteThread(t.key).subscribe({
      next: () => {
        this.threads.update((list) => list.filter((x) => x.key !== t.key));
        if (caseKey && this.conv() === t.key) this.afterThreadGone(caseKey);
        this.snack.open(`Conversa "${name}" excluída.`, 'Ok', { duration: 4000 });
      },
      error: (e) => this.snack.open(planApiError(e, 'Não foi possível excluir a conversa.'), 'Fechar', { duration: 8000 })
    });
  }

  /** A conversa aberta sumiu: com outras a mais, mostra a lista; sem, volta para a principal. */
  private afterThreadGone(caseKey: string): void {
    this.open(null);
    if (this.threads().filter((t) => t.key !== caseKey).length > 0) this.listing.set(true);
  }

  // ── Abrir / enviar ──────────────────────────────────────────────────────────────────────────────

  expand(tool?: string): void {
    const c = this.conv();
    if (!c) return;
    openCaseChat(this.dialog, c, this.host.nativeElement.querySelector('.ck'), this.cardType(), tool)
      .afterClosed().subscribe((r) => { if (r?.openItem) this.itemOpened.emit(r.openItem); });
  }

  /** Atalho: com texto no campo, junta ao que a pessoa escreveu (ela ainda ajusta); campo vazio, manda direto. */
  quickSend(text: string): void {
    if (this.draft.trim()) {
      this.draft = `${this.draft.trim()}\n${text}`;
      this.boxRef?.nativeElement.focus();
      return;
    }
    this.send(text);
  }

  send(text?: string): void {
    const c = this.conv();
    if (!c) return;
    // 0090: comando digitado (`/clear`, `/cancelar-item-de-trabalho #n`, `/ferramenta`) não vai como mensagem.
    if (text === undefined && !this.pending().length && this.runCommand(c)) return;
    const body = (text ?? this.draft).trim();
    // Como no WhatsApp: vai para a conversa na hora (⏱) e o campo fica livre; o servidor confirma depois (✓).
    if (!this.store.send(c, text, (m) => this.snack.open(m, 'Fechar', { duration: 8000 }))) return;
    const key = this.room()?.outbox().at(-1)?.key;
    this.launch();
    this.sticky.toEnd();
    afterNextRender(() => {
      this.sticky.toEnd();
      if (body) flyToChat(this.boxRef?.nativeElement, this.bubbleOf(key), body);
    }, { injector: this.injector });
    this.boxRef?.nativeElement.focus();
  }

  retry(m: CaseViewMessage): void {
    const c = this.conv();
    if (c) this.store.retry(c, m.key);
  }

  discard(m: CaseViewMessage): void {
    const c = this.conv();
    if (c) this.store.discard(c, m.key);
  }

  delivery(m: CaseViewMessage): CaseDelivery {
    const c = this.conv();
    return c ? this.store.delivery(c, m) : 'sent';
  }

  deliveryLabel(m: CaseViewMessage): string {
    switch (this.delivery(m)) {
      case 'sending': return 'Enviando…';
      case 'failed': return 'Não foi enviada';
      case 'read': return 'Lida por ' + this.store.readBy(this.conv() ?? '', m).join(', ');
      default: return 'Recebida — ainda não lida';
    }
  }

  private launch(): void {
    clearTimeout(this.launchTimer);
    this.launching.set(false);
    // Próximo quadro: a classe sai e volta, e a animação roda de novo mesmo em envios seguidos.
    requestAnimationFrame(() => {
      this.launching.set(true);
      this.launchTimer = setTimeout(() => this.launching.set(false), 500);
    });
  }

  private bubbleOf(key: string | undefined): HTMLElement | null {
    if (!key) return null;
    return this.scrollRef?.nativeElement.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"] .km__bubble`) ?? null;
  }

  /** Primeira carga: tudo "já estava". Depois, o que chega de outros entra animado (as minhas voam do campo). */
  private trackFresh(list: CaseViewMessage[]): void {
    if (!this.known) {
      this.known = new Set(list.map((m) => m.key));
      return;
    }
    for (const m of list) {
      if (this.known.has(m.key)) continue;
      this.known.add(m.key);
      if (!m.outgoing) this.fresh.add(m.key);
    }
  }

  onKey(event: KeyboardEvent): void {
    const action = this.composer.key(event, this.draft);
    if (action !== undefined) {
      if (action) this.applyComposer(action);
      return;
    }
    if (this.mentionQuery() !== null && this.mentionOptions().length && (event.key === 'Enter' || event.key === 'Tab')) {
      event.preventDefault();
      this.pickMention(this.mentionOptions()[0]);
      return;
    }
    if (event.key === 'Escape' && this.mentionQuery() !== null) {
      event.preventDefault();
      event.stopPropagation();
      this.mentionQuery.set(null);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }

  onInput(): void {
    const c = this.conv();
    this.onCaret();
    const box = this.boxRef?.nativeElement;
    const before = box ? this.draft.slice(0, box.selectionStart ?? this.draft.length) : this.draft;
    const m = /(?:^|\s)@([\p{L}\p{N}._-]*)$/u.exec(before);
    this.mentionQuery.set(m ? m[1] : null);
    const now = Date.now();
    if (c && this.draft.trim() && now - this.lastTypingSent > TYPING_EVERY_MS) {
      this.lastTypingSent = now;
      this.api.typing(c).subscribe({ error: () => {} });
    }
  }

  /** Cursor andou (digitou, clicou, ←/→): a lista segue o que está no cursor. */
  onCaret(event?: KeyboardEvent): void {
    if (event && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape', 'Shift'].includes(event.key)) return;
    const box = this.boxRef?.nativeElement;
    this.composer.update(this.draft, box?.selectionStart ?? this.draft.length);
  }

  pickMention(name: string): void {
    const box = this.boxRef?.nativeElement;
    const current = box?.value ?? this.draft;
    const caret = box?.selectionStart ?? current.length;
    const before = current.slice(0, caret).replace(/@([\p{L}\p{N}._-]*)$/u, `@${name} `);
    const next = before + current.slice(caret);
    this.draft = next;
    if (box) {
      box.value = next;
      box.focus();
      box.setSelectionRange(before.length, before.length);
    }
    this.mentionQuery.set(null);
  }

  /** "Chamar": o especialista lê as mensagens que ainda não respondeu (sem repetir a mensagem). */
  callSpecialist(): void {
    const c = this.conv();
    if (!c || this.calling()) return;
    this.calling.set(true);
    this.api.ask(c).subscribe({
      next: () => this.calling.set(false),
      error: (err) => {
        this.calling.set(false);
        this.snack.open(planApiError(err, 'Não foi possível chamar o especialista.'), 'Fechar', { duration: 8000 });
      }
    });
  }

  async startVoice(): Promise<void> {
    this.voiceReview.set(null);
    await this.voice.start((m) => this.snack.open(m, 'Ok', { duration: 6000 }));
  }

  async stopVoice(): Promise<void> {
    const r = await this.voice.stop();
    if (!r) return;
    this.voiceTranscript = r.transcript;
    this.voiceReview.set(r);
  }

  cancelVoice(): void {
    if (this.voice.recording()) this.voice.cancel();
    this.voiceReview.set(null);
    this.voiceTranscript = '';
  }

  sendVoice(): void {
    const c = this.conv();
    const r = this.voiceReview();
    if (!c || !r || this.sendingVoice()) return;
    this.sendingVoice.set(true);
    this.api.post(c, {
      voice: true, transcript: this.voiceTranscript.trim(), files: [r.file], peopleOnly: false, deep: false,
      replyTo: this.replyTo()?.number ?? null
    }).subscribe({
      next: (m) => {
        this.sendingVoice.set(false);
        this.voiceReview.set(null);
        this.voiceTranscript = '';
        this.room()?.replyTo.set(null);
        this.store.appendMine(c, m);
        this.sticky.toEnd();
      },
      error: (err) => {
        this.sendingVoice.set(false);
        this.snack.open(planApiError(err, 'Não foi possível enviar o áudio.'), 'Fechar', { duration: 8000 });
      }
    });
  }

  seconds(s: number): string {
    return `${Math.floor(s / 60)}:${`${s % 60}`.padStart(2, '0')}`;
  }

  /** Clique num `#n` destacado no campo: abre o item (o mesmo popover do link na conversa). */
  openWorkRef(ref: WorkRefClick): void {
    this.composer.hide();
    this.refHost?.openWorkItemAt(ref.anchor, ref.number);
  }

  pickSuggestion(s: ComposerSuggestion): void {
    const action = this.composer.pick(s, this.draft);
    if (action) this.applyComposer(action);
  }

  private applyComposer(action: ComposerAction): void {
    const box = this.boxRef?.nativeElement;
    switch (action.kind) {
      case 'insert':
        this.draft = action.text;
        if (box) {
          box.value = action.text;
          box.focus();
          box.setSelectionRange(action.caret, action.caret);
        }
        this.composer.update(action.text, action.caret);
        return;
      case 'clear':
        this.draft = '';
        void this.clearConversation();
        return;
      case 'tool':
        this.draft = '';
        this.expand(action.key);
        return;
    }
  }

  private runCommand(card: string): boolean {
    const cmd = this.composer.command(this.draft);
    if (!cmd) return false;
    switch (cmd.kind) {
      case 'clear':
        void this.clearConversation();
        return true;
      case 'tool':
        this.draft = '';
        this.expand(cmd.key);
        return true;
      case 'cancel':
        if (!cmd.number) {
          this.snack.open('Diga qual item: /cancelar-item-de-trabalho #123 (digite # para escolher).', 'Ok', { duration: 5000 });
          return true;
        }
        // 0116: o item é do caso; o aviso vai para a conversa aberta.
        void this.composerSvc.cancelItem(this.card() ?? card, cmd.number, cmd.reason, this.conv() ?? card).then((ok) => { if (ok) this.draft = ''; });
        return true;
      case 'unknown':
        this.snack.open(`Não existe o comando /${cmd.name} — digite / no começo da mensagem para ver os comandos e as ferramentas.`, 'Ok', { duration: 6000 });
        return true;
    }
  }

  private async clearConversation(): Promise<void> {
    const c = this.conv();
    if (!c || !(await this.composerSvc.clear(c))) return;
    this.draft = '';
    this.clearReply();
    this.sticky.toEnd();
    this.store.reload(c, 0);
  }

  clearReply(): void {
    this.room()?.replyTo.set(null);
  }

  reply(m: CaseMessage): void {
    this.room()?.replyTo.set(m);
    this.boxRef?.nativeElement.focus();
  }

  pick(): void {
    this.pickerRef?.nativeElement.click();
  }

  async onPick(event: Event): Promise<void> {
    const { files, failed } = await readPickedFiles(event.target as HTMLInputElement);
    if (failed.length) this.snack.open(unreadableMessage(failed), 'Ok', { duration: 6000 });
    this.addFiles(files);
  }

  onPaste(event: ClipboardEvent): void {
    const files = Array.from(event.clipboardData?.items ?? []).filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter((f): f is File => !!f);
    if (!files.length) return;
    event.preventDefault();
    this.addFiles(files, true);
  }

  onDragOver(event: DragEvent): void {
    if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    this.dropping.set(true);
  }

  onDrop(event: DragEvent): void {
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    event.stopPropagation();
    this.dropping.set(false);
    this.addFiles(Array.from(event.dataTransfer.files));
  }

  private addFiles(files: File[], pasted = false): void {
    const c = this.conv();
    if (c) this.store.addFiles(c, files, pasted, MAX_FILES, MAX_FILE_BYTES, (m) => this.snack.open(m, 'Ok', { duration: 5000 }));
  }

  removePending(p: PendingFile): void {
    const c = this.conv();
    if (c) this.store.removePending(c, p);
  }

  // ── Proposta, ações, arquivos ───────────────────────────────────────────────────────────────────

  proposalOf(m: CaseMessage): CaseProposal | null {
    return m.proposalId ? this.proposalsById().get(m.proposalId) ?? null : null;
  }

  actionOf(m: CaseMessage): CaseAction | null {
    return m.actionId ? this.actionsById().get(m.actionId) ?? null : null;
  }

  openProposal(p: CaseProposal): void {
    const c = this.conv();
    const chat = this.chat();
    if (!c || !chat) return;
    const data: CaseProposalDialogData = { card: c, proposal: p, canDecide: chat.canDecide, hasPlan: chat.hasPlan };
    this.dialog.open(CaseProposalDialogComponent, { data, width: '1100px', maxWidth: '96vw', maxHeight: '92vh', autoFocus: false })
      .afterClosed().subscribe((changed) => { if (changed) this.store.reload(c, 0); });
  }

  /** 0107: mensagem do especialista cuja escolha está sendo enviada (trava os botões dela). */
  readonly choosing = signal<string | null>(null);

  /** 0107: a pessoa clicou na escolha do especialista — vira mensagem dela e chama o especialista. */
  answerChoice(m: CaseMessage, pick: CaseChoicePick): void {
    const c = this.conv();
    if (!c || this.choosing()) return;
    this.choosing.set(m.id);
    this.api.answerChoice(c, m.id, pick).subscribe({
      next: () => { this.choosing.set(null); this.store.reload(c, 0); },
      error: (err) => {
        this.choosing.set(null);
        this.store.reload(c, 0);
        this.snack.open(planApiError(err, 'Não foi possível enviar a escolha.'), 'Fechar', { duration: 8000 });
      }
    });
  }

  decideAction(a: CaseAction, confirm: boolean): void {
    const c = this.conv();
    if (!c) return;
    this.api.decideAction(c, a.id, confirm).subscribe({
      next: () => this.store.reload(c, 0),
      error: (err) => this.snack.open(planApiError(err, 'Não foi possível decidir a ação.'), 'Fechar', { duration: 8000 })
    });
  }

  blob(f: CaseFile): string | null {
    const c = this.conv();
    return c ? this.store.blob(c, f) : null;
  }

  /** Imagem ou arquivo da conversa no visualizador (← → entre os arquivos). */
  openFile(f: CaseFile): void {
    const c = this.conv();
    if (c) openCaseFile(this.dialog, this.api, c, this.chat()?.files ?? [], f);
  }

  toggleSteps(m: CaseMessage): void {
    const next = new Set(this.openSteps());
    if (next.has(m.id)) next.delete(m.id); else next.add(m.id);
    this.openSteps.set(next);
  }

  // ── Apresentação ───────────────────────────────────────────────────────────────────────────────

  isMine(m: CaseMessage): boolean {
    return this.store.isMine(m);
  }

  who(m: CaseMessage): string {
    return m.authorKind === 'specialist' ? this.specialistName() : this.isMine(m) ? 'Você' : m.authorName;
  }

  quoted(n: number | null | undefined): string {
    const m = n ? this.messages().find((x) => x.number === n) : null;
    if (!m) return '';
    const t = (m.kind === 'voice' ? m.transcript ?? 'mensagem de voz' : m.text).replace(/\s+/g, ' ');
    return `${m.authorKind === 'specialist' ? 'Especialista' : m.authorName}: ${t.length > 70 ? t.slice(0, 70) + '…' : t}`;
  }

  /** Separador quando muda o dia. */
  newDay(i: number): boolean {
    const list = this.messages();
    return i === 0 || new Date(list[i - 1].createdAt).toDateString() !== new Date(list[i].createdAt).toDateString();
  }

  fileIcon(f: CaseFile): string {
    if (f.kind === 'image') return 'image';
    if (f.kind === 'audio') return 'graphic_eq';
    if (/\.sql$/i.test(f.name)) return 'code';
    if (/\.(csv|json)$/i.test(f.name)) return 'dataset';
    return 'description';
  }

  proposalState(p: CaseProposal): string {
    return ({ pending: 'aguardando decisão', accepted: 'aceita', rejected: 'recusada', superseded: 'substituída' })[p.status];
  }

  onScroll(): void {
    this.sticky.onScroll();
  }

  toEnd(): void {
    this.sticky.toEnd(true);
  }

  /** Viu o fim da conversa na tela (painel visível, não numa aba escondida do celular) → nada de "novas". */
  private markSeen(): void {
    const c = this.conv();
    const last = this.chat()?.messages.at(-1)?.number ?? 0;
    const visible = !!(this.host.nativeElement as HTMLElement).offsetParent && document.visibilityState === 'visible';
    if (c && last && visible) this.store.markSeen(c, last);
  }
}
