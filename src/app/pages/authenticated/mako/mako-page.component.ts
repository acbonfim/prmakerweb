import { Component, DestroyRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { CaseIntent } from '../../../components/case-chat/case-chat.model';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { CaseCompactComponent } from '../../../components/case-chat/case-compact.component';
import { MakoAvatarComponent } from '../../../components/mako/mako-avatar.component';
import { MakoFeedItemComponent } from '../../../components/mako/mako-feed-item.component';
import { discussRequest, goRequest } from '../../../components/mako/mako-launcher.component';
import { CaseChatStore } from '../../../services/case-chat-store.service';
import { HomeCard, HomeCardsService, DevOpsCardSummary } from '../../../services/home-cards.service';
import { PrInboxService } from '../../../services/pr-inbox.service';
import { MakoService } from '../../../services/mako.service';
import {
  LEVEL_LABEL, MAKO_TABS, splitRead, MAKO_TAB_LABELS, MEMORY_KIND_LABEL, MEMORY_SOURCE_LABEL, MakoConnector, MakoFeedItem, MakoMemory,
  MakoPermissions, MakoPermissionState, MakoPrAuthor, MakoRun, MakoSuggestions, MakoTab, MakoTask, MakoTaskInput, MakoTracking,
  MakoUsage, PERMISSION_STATE_LABEL, RUN_STATUS_LABEL, ageText, browserState, deviceLabel, filterPrAuthors, prAuthorKey, prAuthorKeysOf,
  prAuthorOptions, stateLabel, tokens, usd
} from '../../../services/mako.logic';

/** 0124: a visão expandida (painel grande por cima da tela, sem mudar a rota). */
export interface MakoExpandedData {
  tab?: MakoTab;
}

const DEVICE_KEY = 'prmake.mako.device';

interface TaskDraft {
  id: string | null;
  title: string;
  instruction: string;
  kind: 'once' | 'recurring' | 'reminder';
  at: string;
  every: 'daily' | 'weekdays' | 'weekly' | 'hours';
  time: string;
  weekdays: number[];
  hours: number;
  level: string;
}

/**
 * 0123: tela do Mako (`auth/mako`) — Conversa, Feed (vivo, estilo Muse, com os cards que a pessoa trata), Sugestões (ideias do
 * Mako + tarefas prontas), Rastreamento (tarefas, execuções, uso), Conectores, Memória e Permissões do dispositivo.
 */
@Component({
  selector: 'app-mako-page',
  standalone: true,
  imports: [DatePipe, NgTemplateOutlet, FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, MatSlideToggleModule, CaseCompactComponent, MakoAvatarComponent,
    MakoFeedItemComponent],
  host: { '[class.mk-host--embedded]': 'embedded' },
  templateUrl: './mako-page.component.html',
  styleUrls: ['./mako-page.component.css']
})
export class MakoPageComponent implements OnInit {
  private mako = inject(MakoService);
  private prInbox = inject(PrInboxService);
  private store = inject(CaseChatStore);
  private home = inject(HomeCardsService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private snack = inject(MatSnackBar);
  private dialog = inject(MatDialog);
  /** 0124: aberta como painel (visão expandida) — as abas não mexem na rota; "Ir para a tela" leva à rota. */
  private readonly dialogRef = inject(MatDialogRef<MakoPageComponent>, { optional: true });
  private readonly dialogData = inject<MakoExpandedData | null>(MAT_DIALOG_DATA, { optional: true });
  readonly embedded = !!this.dialogRef;
  readonly usdText = usd;
  readonly tokensText = tokens;
  readonly usage = signal<MakoUsage | null>(null);
  readonly usageDays = signal(30);
  readonly prAuthors = signal<MakoPrAuthor[] | null>(null);
  readonly authorsTask = signal<string | null>(null);
  readonly authorsPicked = signal<string[]>([]);
  /** Busca na escolha de autores (o time inteiro pode passar de 30 pessoas). */
  readonly authorsSearch = signal('');
  readonly authorsShown = computed(() => filterPrAuthors(this.prAuthors() ?? [], this.authorsSearch()));
  readonly authorKey = prAuthorKey;
  readonly authorsCount = (options: MakoTask['options']) => prAuthorKeysOf(options).length;
  /** 0133: repositórios do filtro de PRs (vazio = os do time). */
  readonly reposPicked = signal<string[]>([]);
  readonly teamRepos = signal<string[] | null>(null);
  readonly tasksList = signal<MakoTask[] | null>(null);
  /** Tarefas criadas pela pessoa ou pelo Mako (fora do catálogo de prontas). */
  readonly ownTasks = computed(() => (this.tasksList() ?? []).filter((t) => !t.templateKey || t.templateKey === 'lembrete'));

  readonly tabs = MAKO_TABS;
  readonly tabLabels = MAKO_TAB_LABELS;
  readonly levelLabels = LEVEL_LABEL;
  readonly memoryKinds = MEMORY_KIND_LABEL;
  readonly memorySources = MEMORY_SOURCE_LABEL;
  readonly permissionLabels = PERMISSION_STATE_LABEL;
  readonly runLabels = RUN_STATUS_LABEL;
  readonly weekdayNames = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  readonly age = ageText;
  /** Rótulo de um valor (o próprio valor quando não há rótulo). */
  readonly nameOf = (labels: Record<string, string>, key: string) => labels[key] || key;

  readonly tab = signal<MakoTab>('conversa');
  readonly state = this.mako.state;
  readonly feed = this.mako.feed;
  readonly cards = this.mako.cards;
  readonly cardInfo = signal<Record<string, DevOpsCardSummary>>({});
  readonly key = computed(() => this.state()?.key ?? null);
  readonly label = computed(() => stateLabel(this.state()));
  readonly mood = computed(() => (this.state()?.working ? 'thinking' : 'idle') as 'thinking' | 'idle');

  readonly suggestions = signal<MakoSuggestions | null>(null);
  readonly tracking = signal<MakoTracking | null>(null);
  readonly connectors = signal<MakoConnector[] | null>(null);
  readonly memories = signal<MakoMemory[] | null>(null);
  readonly permissions = signal<MakoPermissions | null>(null);
  readonly busy = signal(false);
  readonly moreLoading = signal(false);
  readonly olderItems = signal<MakoFeedItem[]>([]);
  /** 0133: o feed em "Novidades" e "Já lidos" (com os mais antigos carregados). */
  readonly sections = computed(() => splitRead([...(this.feed()?.items ?? []), ...this.olderItems()], this.mako.unreadAtOpen()));

  readonly draft = signal<TaskDraft | null>(null);
  memoryText = '';
  memoryKind = 'fact';
  memoryPinned = false;
  readonly editingMemory = signal<string | null>(null);
  memoryEditText = '';

  readonly browserPermissions = computed(() => (this.permissions()?.catalog ?? []).filter((p) => p.scope === 'browser'));
  readonly machinePermissions = computed(() => (this.permissions()?.catalog ?? []).filter((p) => p.scope === 'machine'));
  readonly thisDevice = signal<string>(this.deviceId());
  readonly deviceName = deviceLabel(navigator.userAgent);
  readonly myBrowser = computed(() => this.permissions()?.devices.find((d) => d.device === this.thisDevice()) ?? null);
  readonly machines = computed(() => (this.permissions()?.devices ?? []).filter((d) => d.scope === 'machine'));

  constructor() {
    const stop = this.mako.start();
    inject(DestroyRef).onDestroy(stop);
    // Atualização do servidor (tempo real): relê a aba aberta.
    effect(() => {
      this.mako.version();
      untracked(() => this.load(this.tab(), true));
    });
  }

  ngOnInit(): void {
    if (this.embedded) {
      const t = this.dialogData?.tab ?? 'feed';
      this.tab.set(t);
      this.load(t);
      return;
    }
    this.route.queryParamMap.subscribe((q) => {
      const aba = q.get('aba') as MakoTab | null;
      const t = aba && (MAKO_TABS as readonly string[]).includes(aba) ? aba : 'conversa';
      this.tab.set(t);
      this.load(t);
    });
  }

  select(t: MakoTab): void {
    if (this.embedded) {
      this.tab.set(t);
      this.load(t);
      return;
    }
    void this.router.navigate([], { relativeTo: this.route, queryParams: { aba: t === 'conversa' ? null : t }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** 0124: da visão expandida para a tela (aqui sim muda a rota). */
  goToPage(): void {
    const t = this.tab();
    this.dialogRef?.close();
    void this.router.navigate(['/auth/mako'], { queryParams: t === 'conversa' ? {} : { aba: t } });
  }

  close(): void {
    this.dialogRef?.close();
  }

  private load(t: MakoTab, quiet = false): void {
    switch (t) {
      case 'feed':
        this.mako.loadFeed(!quiet).catch(() => !quiet && this.fail('o feed'));
        if (!quiet || !this.cards()) this.mako.loadCards().then((c) => this.loadCardInfo(c)).catch(() => undefined);
        break;
      case 'sugestoes':
        this.mako.suggestions().subscribe({ next: (s) => this.suggestions.set(s), error: () => !quiet && this.fail('as sugestões') });
        this.mako.tasks().subscribe({ next: (t) => this.tasksList.set(t), error: () => undefined });
        break;
      case 'rastreamento':
        this.mako.tracking(7).subscribe({ next: (t) => { this.tracking.set(t); this.tasksList.set(t.tasks); }, error: () => !quiet && this.fail('o rastreamento') });
        break;
      case 'conectores':
        this.mako.connectors().subscribe({ next: (c) => this.connectors.set(c), error: () => !quiet && this.fail('os conectores') });
        if (!this.permissions()) this.mako.permissions().subscribe({ next: (p) => this.permissions.set(p), error: () => undefined });
        break;
      case 'memoria':
        this.mako.memory().subscribe({ next: (m) => this.memories.set(m), error: () => !quiet && this.fail('a memória') });
        break;
      case 'consumo':
        this.mako.usage(this.usageDays()).subscribe({ next: (u) => this.usage.set(u), error: () => !quiet && this.fail('o consumo') });
        break;
      case 'permissoes':
        this.mako.permissions().subscribe({ next: (p) => { this.permissions.set(p); if (!quiet) void this.checkBrowser(false); }, error: () => !quiet && this.fail('as permissões') });
        break;
    }
  }

  private fail(what: string): void {
    this.snack.open(`Não consegui carregar ${what} agora.`, 'Ok', { duration: 4000 });
  }

  // ── Feed ──────────────────────────────────────────────────────────────────────────────────────

  private loadCardInfo(cards: HomeCard[]): void {
    const numbers = cards.map((c) => c.cardNumber).filter((c) => /^\d+$/.test(c));
    if (!numbers.length) return;
    this.home.getDevOpsSummary(numbers).subscribe((list) => {
      const map: Record<string, DevOpsCardSummary> = {};
      for (const s of list) map[String(s.id)] = s;
      this.cardInfo.set(map);
    });
  }

  cardLine(c: HomeCard): string {
    if (c.plan?.waitingReason) return c.plan.waitingReason;
    if (c.workItems?.current) return `#${c.workItems.current.number} ${c.workItems.current.title}`;
    if (c.plan?.currentStep) return c.plan.currentStep;
    return c.lastActivity?.text ?? 'Sem atividade recente';
  }

  /** 0124: o card abre no modal do card (sem sair da tela). */
  async openCard(card: string): Promise<void> {
    const { openDevOpsCardDialog } = await import('../../../components/devops/devops-card-dialog.component');
    openDevOpsCardDialog(this.dialog, { cardId: card, context: 'workbench' });
  }

  setUsageDays(d: number): void {
    this.usageDays.set(d);
    this.load('consumo');
  }

  /** Barra do gráfico de consumo por dia (proporção do maior dia). */
  barHeight(v: number): number {
    const max = Math.max(...(this.usage()?.byDay ?? []).map((d) => d.usd), 0.0001);
    return Math.max(4, Math.round((v / max) * 100));
  }

  // ── PRs para revisar: de quem receber (0124) ──────────────────────────────────────────────────

  editAuthors(taskId: string | null | undefined, options: MakoTask['options']): void {
    if (!taskId) return;
    this.authorsTask.set(this.authorsTask() === taskId ? null : taskId);
    this.authorsPicked.set(prAuthorKeysOf(options));
    this.authorsSearch.set('');
    const task = (this.tasksList() ?? this.tracking()?.tasks ?? []).find((t) => t.id === taskId);
    this.reposPicked.set([...(task?.options?.repos ?? [])]);
    if (!this.prAuthors()) this.mako.prAuthors().subscribe({ next: (a) => this.prAuthors.set(a), error: () => this.prAuthors.set([]) });
    if (!this.teamRepos()) this.prInbox.teamRepos().subscribe({ next: (r) => this.teamRepos.set(r), error: () => this.teamRepos.set([]) });
  }

  toggleRepo(repo: string): void {
    const cur = this.reposPicked();
    this.reposPicked.set(cur.includes(repo) ? cur.filter((x) => x !== repo) : [...cur, repo]);
  }

  toggleAuthor(id: string): void {
    const cur = this.authorsPicked();
    this.authorsPicked.set(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }

  saveAuthors(): void {
    const id = this.authorsTask();
    if (!id) return;
    this.mako.setTaskOptions(id, { ...prAuthorOptions(this.authorsPicked()), repos: this.reposPicked() }).subscribe({
      next: () => {
        this.authorsTask.set(null);
        this.snack.open(this.authorsPicked().length ? `Só PRs de ${this.authorsPicked().length} ${this.authorsPicked().length === 1 ? 'pessoa' : 'pessoas'}.` : 'PRs de todo mundo.', 'Ok', { duration: 4000 });
        this.load('sugestoes', true);
        this.load('rastreamento', true);
        this.prInbox.refresh();
      },
      error: () => this.snack.open('Não consegui salvar agora.', 'Ok', { duration: 4000 })
    });
  }

  templateTask(key: string): MakoTask | null {
    return (this.tasksList() ?? this.tracking()?.tasks ?? []).find((t) => t.templateKey === key) ?? null;
  }

  async loadMore(): Promise<void> {
    const f = this.feed();
    const last = [...(f?.items ?? []), ...this.olderItems()].at(-1);
    if (!last) return;
    this.moreLoading.set(true);
    try {
      const more = await firstValueFrom(this.mako.more(last.bumpedAt));
      this.olderItems.update((o) => [...o, ...more.items]);
    } finally {
      this.moreLoading.set(false);
    }
  }

  discuss(item: MakoFeedItem): void {
    const r = discussRequest(item);
    this.sendToChat(r.text, r.intent);
  }

  go(item: MakoFeedItem): void {
    if (!item.action) return;
    if (item.kind === 'suggestion' && item.status === 'open') this.mako.decide(item.id, true).subscribe({ error: () => undefined });
    const r = goRequest(item);
    this.sendToChat(r.text, r.intent);
  }

  dismissSuggestion(item: MakoFeedItem): void {
    this.mako.decide(item.id, false).subscribe({ next: () => this.load('sugestoes', true), error: () => undefined });
  }

  /** 0129: pedido por botão — a conversa mostra o cartão do pedido e a fala curta; a IA recebe o pedido completo. */
  sendToChat(text: string, intent?: CaseIntent): void {
    const k = this.key();
    if (!k) return;
    this.select('conversa');
    this.store.send(k, text, undefined, intent);
  }

  markAllRead(): void {
    this.mako.read().subscribe({ next: () => this.mako.loadFeed().catch(() => undefined) });
  }

  // ── Sugestões ─────────────────────────────────────────────────────────────────────────────────

  activate(key: string): void {
    this.busy.set(true);
    this.mako.activate(key).subscribe({
      next: (t) => { this.busy.set(false); this.snack.open(`"${t.title}" ligada — ${t.scheduleText}.`, 'Ok', { duration: 4000 }); this.load('sugestoes', true); },
      error: (e) => { this.busy.set(false); this.snack.open(e?.error?.error ?? 'Não consegui ligar agora.', 'Ok', { duration: 5000 }); }
    });
  }

  toggleTemplate(taskId: string | null | undefined, enabled: boolean): void {
    if (!taskId) return;
    this.mako.toggleTask(taskId, enabled).subscribe({ next: () => this.load('sugestoes', true) });
  }

  // ── Tarefas ───────────────────────────────────────────────────────────────────────────────────

  newTask(): void {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(8, 0, 0, 0);
    this.draft.set({ id: null, title: '', instruction: '', kind: 'once', at: localInput(tomorrow), every: 'weekdays', time: '08:00', weekdays: [1], hours: 2, level: 'standard' });
  }

  editTask(t: MakoTask): void {
    this.draft.set({
      id: t.id, title: t.title, instruction: t.instruction,
      kind: t.kind === 'monitor' ? 'reminder' : t.kind,
      at: t.schedule.at ? localInput(new Date(t.schedule.at)) : localInput(new Date()),
      every: (t.schedule.every ?? 'weekdays') as TaskDraft['every'], time: t.schedule.time ?? '08:00',
      weekdays: (t.schedule.weekdays ?? '1').split(',').map(Number), hours: t.schedule.hours ?? 2, level: t.level
    });
  }

  toggleWeekday(d: number): void {
    const draft = this.draft();
    if (!draft) return;
    const has = draft.weekdays.includes(d);
    this.draft.set({ ...draft, weekdays: has ? draft.weekdays.filter((x) => x !== d) : [...draft.weekdays, d].sort() });
  }

  saveTask(): void {
    const d = this.draft();
    if (!d) return;
    const input: MakoTaskInput = {
      title: d.title.trim(), instruction: d.instruction.trim(), level: d.kind === 'reminder' ? 'light' : d.level, enabled: true,
      kind: d.kind === 'reminder' ? 'monitor' : d.kind,
      schedule: d.kind === 'once'
        ? { at: new Date(d.at).toISOString() }
        : { every: d.every, time: d.time, weekdays: d.every === 'weekly' ? d.weekdays.join(',') : null, hours: d.every === 'hours' ? d.hours : null }
    };
    if (d.kind === 'reminder' && input.schedule && !input.schedule.every) input.schedule = { every: 'daily', time: d.time };
    this.busy.set(true);
    const obs = d.id ? this.mako.updateTask(d.id, input) : this.mako.createTask(input);
    obs.subscribe({
      next: (t) => { this.busy.set(false); this.draft.set(null); this.snack.open(`Tarefa salva — ${t.scheduleText}.`, 'Ok', { duration: 4000 }); this.load('rastreamento', true); },
      error: (e) => { this.busy.set(false); this.snack.open(e?.error?.error ?? 'Não consegui salvar a tarefa.', 'Ok', { duration: 6000 }); }
    });
  }

  toggleTask(t: MakoTask, enabled: boolean): void {
    this.mako.toggleTask(t.id, enabled).subscribe({ next: () => this.load('rastreamento', true) });
  }

  runTask(t: MakoTask): void {
    this.mako.runTask(t.id).subscribe({
      next: (r) => { this.snack.open(t.serverSide ? `Rodou: ${r?.summary ?? 'ok'}` : 'Pedi ao Mako — o resultado vem no feed.', 'Ok', { duration: 5000 }); this.load('rastreamento', true); },
      error: (e) => this.snack.open(e?.error?.error ?? 'Não consegui rodar agora.', 'Ok', { duration: 5000 })
    });
  }

  skipTask(t: MakoTask): void {
    this.mako.skipTask(t.id).subscribe({ next: (x) => { this.snack.open(`Próxima: ${x.nextRunAt ? new Date(x.nextRunAt).toLocaleString('pt-BR') : '—'}`, 'Ok', { duration: 4000 }); this.load('rastreamento', true); } });
  }

  deleteTask(t: MakoTask): void {
    this.mako.deleteTask(t.id).subscribe({ next: () => this.load('rastreamento', true) });
  }

  runStatusClass(r: MakoRun): string {
    return `run run--${r.status}`;
  }

  // ── Conectores ────────────────────────────────────────────────────────────────────────────────

  setConnector(c: MakoConnector, enabled: boolean): void {
    this.mako.setConnector(c.key, enabled).subscribe({ next: (list) => this.connectors.set(list) });
  }

  connectorStatus(c: MakoConnector): string {
    return c.status === 'on' ? 'Ligado' : c.status === 'needs-permission' ? 'Falta a permissão da máquina' : c.status === 'unavailable' ? 'Indisponível' : 'Desligado';
  }

  askMachineCheck(): void {
    this.sendToChat('Vamos lá!', {
      key: 'machine-check', icon: 'admin_panel_settings', title: 'Conferir as permissões desta máquina',
      subtitle: 'Calendário, Contatos, e-mail, pastas e Chrome — só leitura.',
      prompt: 'Confira nesta máquina as permissões do Calendário, Contatos, Outlook, pastas e Chrome (só leitura) e registre o que encontrar.'
    });
  }

  /** 0129: Importar memória — o pedido e o comando para a outra IA entram na conversa na hora (sem IA); vai para a Conversa. */
  readonly importing = signal(false);
  importMemory(): void {
    const k = this.key();
    if (!k || this.importing()) return;
    this.importing.set(true);
    this.mako.importMemory().subscribe({
      next: () => {
        this.importing.set(false);
        this.select('conversa');
        this.store.reload(k, 0);
      },
      error: () => this.importing.set(false)
    });
  }

  // ── Memória ───────────────────────────────────────────────────────────────────────────────────

  addMemory(): void {
    const text = this.memoryText.trim();
    if (!text) return;
    this.mako.addMemory(text, this.memoryKind, this.memoryPinned).subscribe({
      next: () => { this.memoryText = ''; this.memoryPinned = false; this.load('memoria', true); },
      error: (e) => this.snack.open(e?.error?.error ?? 'Não consegui guardar.', 'Ok', { duration: 4000 })
    });
  }

  startEditMemory(m: MakoMemory): void {
    this.editingMemory.set(m.id);
    this.memoryEditText = m.text;
  }

  saveMemory(m: MakoMemory): void {
    this.mako.editMemory(m.id, { text: this.memoryEditText }).subscribe({ next: () => { this.editingMemory.set(null); this.load('memoria', true); } });
  }

  pinMemory(m: MakoMemory): void {
    this.mako.editMemory(m.id, { pinned: !m.pinned }).subscribe({ next: () => this.load('memoria', true) });
  }

  deleteMemory(m: MakoMemory): void {
    this.mako.deleteMemory(m.id).subscribe({ next: () => this.load('memoria', true) });
  }

  // ── Permissões do dispositivo ─────────────────────────────────────────────────────────────────

  stateOf(key: string): string {
    return this.myBrowser()?.permissions.find((p) => p.key === key)?.state ?? 'prompt';
  }

  machineState(device: { permissions: { key: string; state: string }[] }, key: string): string {
    return device.permissions.find((p) => p.key === key)?.state ?? 'prompt';
  }

  /** Lê o estado de cada permissão do navegador (sem pedir) e registra no servidor. */
  async checkBrowser(report = true): Promise<void> {
    const states = await Promise.all(this.browserPermissions().map(async (p) => ({ key: p.key, state: await queryPermission(p.key) })));
    const current = this.myBrowser();
    const changed = !current || states.some((s) => this.stateOf(s.key) !== s.state);
    if (report || changed)
      this.mako.reportPermissions(this.thisDevice(), this.deviceName, states).subscribe({ next: (p) => this.permissions.set(p), error: () => undefined });
  }

  /** "Permitir": chama o pedido real do navegador e registra o resultado. */
  async request(key: string): Promise<void> {
    const state = await requestPermission(key);
    this.mako.reportPermissions(this.thisDevice(), this.deviceName, [{ key, state }]).subscribe({ next: (p) => this.permissions.set(p) });
    if (state === 'denied')
      this.snack.open('O navegador negou. Para liberar, use o cadeado ao lado do endereço do site.', 'Ok', { duration: 6000 });
    // 0124: notificações liberadas — um aviso de teste na hora (a pessoa vê que funciona).
    if (key === 'notifications' && state === 'granted') {
      try { new Notification('Mako', { body: 'Pronto! Quando eu tiver novidade e o PRMake estiver em outra aba, aviso por aqui.', icon: '/icons/icon-192x192.png' }); }
      catch { /* sem suporte */ }
    }
  }

  private deviceId(): string {
    try {
      let id = localStorage.getItem(DEVICE_KEY);
      if (!id) {
        id = `web-${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem(DEVICE_KEY, id);
      }
      return id;
    } catch {
      return 'web-sem-armazenamento';
    }
  }
}

function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Estado sem pedir (Permissions API; o que ela não conhece: "não pedida" ou, sem a função, indisponível). */
async function queryPermission(key: string): Promise<MakoPermissionState> {
  if (key === 'files') return 'granted';
  if (key === 'notifications' && typeof Notification !== 'undefined')
    return Notification.permission === 'default' ? 'prompt' : (Notification.permission as MakoPermissionState);
  const name = key === 'clipboard-read' ? 'clipboard-read' : key;
  try {
    const status = await navigator.permissions?.query({ name: name as PermissionName });
    return browserState(status?.state);
  } catch {
    return key === 'clipboard-read' && navigator.clipboard ? 'prompt' : 'unavailable';
  }
}

/** Pede de verdade ao navegador (abre o aviso do sistema) e devolve o resultado. */
async function requestPermission(key: string): Promise<MakoPermissionState> {
  try {
    switch (key) {
      case 'microphone':
      case 'camera': {
        const stream = await navigator.mediaDevices.getUserMedia(key === 'microphone' ? { audio: true } : { video: true });
        stream.getTracks().forEach((t) => t.stop());
        return 'granted';
      }
      case 'notifications': {
        if (typeof Notification === 'undefined') return 'unavailable';
        const answer = await Notification.requestPermission();
        return answer === 'default' ? 'prompt' : (answer as MakoPermissionState);
      }
      case 'clipboard-read':
        await navigator.clipboard.read();
        return 'granted';
      case 'geolocation':
        return await new Promise<MakoPermissionState>((resolve) =>
          navigator.geolocation.getCurrentPosition(() => resolve('granted'), (e) => resolve(e.code === e.PERMISSION_DENIED ? 'denied' : 'prompt'), { timeout: 15000 }));
      case 'files':
        return 'granted';
      default:
        return 'unavailable';
    }
  } catch (e: any) {
    return e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : e?.name === 'NotFoundError' ? 'unavailable' : 'denied';
  }
}
