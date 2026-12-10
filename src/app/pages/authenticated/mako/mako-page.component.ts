import { Component, DestroyRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { CaseCompactComponent } from '../../../components/case-chat/case-compact.component';
import { MakoAvatarComponent } from '../../../components/mako/mako-avatar.component';
import { MakoFeedItemComponent } from '../../../components/mako/mako-feed-item.component';
import { discussText } from '../../../components/mako/mako-launcher.component';
import { CaseChatStore } from '../../../services/case-chat-store.service';
import { HomeCard, HomeCardsService, DevOpsCardSummary } from '../../../services/home-cards.service';
import { MakoService } from '../../../services/mako.service';
import {
  LEVEL_LABEL, MAKO_TABS, MAKO_TAB_LABELS, MEMORY_KIND_LABEL, MEMORY_SOURCE_LABEL, MakoConnector, MakoFeedItem, MakoMemory,
  MakoPermissions, MakoPermissionState, MakoRun, MakoSuggestions, MakoTab, MakoTask, MakoTaskInput, MakoTracking,
  PERMISSION_STATE_LABEL, RUN_STATUS_LABEL, ageText, browserState, deviceLabel, stateLabel
} from '../../../services/mako.logic';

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
  imports: [DatePipe, FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, MatSlideToggleModule, CaseCompactComponent, MakoAvatarComponent,
    MakoFeedItemComponent],
  templateUrl: './mako-page.component.html',
  styleUrls: ['./mako-page.component.css']
})
export class MakoPageComponent implements OnInit {
  private mako = inject(MakoService);
  private store = inject(CaseChatStore);
  private home = inject(HomeCardsService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private snack = inject(MatSnackBar);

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
    this.route.queryParamMap.subscribe((q) => {
      const aba = q.get('aba') as MakoTab | null;
      const t = aba && (MAKO_TABS as readonly string[]).includes(aba) ? aba : 'conversa';
      this.tab.set(t);
      this.load(t);
    });
  }

  select(t: MakoTab): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { aba: t === 'conversa' ? null : t }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  private load(t: MakoTab, quiet = false): void {
    switch (t) {
      case 'feed':
        this.mako.loadFeed().catch(() => !quiet && this.fail('o feed'));
        if (!quiet || !this.cards()) this.mako.loadCards().then((c) => this.loadCardInfo(c)).catch(() => undefined);
        break;
      case 'sugestoes':
        this.mako.suggestions().subscribe({ next: (s) => this.suggestions.set(s), error: () => !quiet && this.fail('as sugestões') });
        break;
      case 'rastreamento':
        this.mako.tracking(7).subscribe({ next: (t) => this.tracking.set(t), error: () => !quiet && this.fail('o rastreamento') });
        break;
      case 'conectores':
        this.mako.connectors().subscribe({ next: (c) => this.connectors.set(c), error: () => !quiet && this.fail('os conectores') });
        if (!this.permissions()) this.mako.permissions().subscribe({ next: (p) => this.permissions.set(p), error: () => undefined });
        break;
      case 'memoria':
        this.mako.memory().subscribe({ next: (m) => this.memories.set(m), error: () => !quiet && this.fail('a memória') });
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

  openCard(card: string): void {
    void this.router.navigate(['/auth/workbench'], { queryParams: { card } });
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
    this.sendToChat(item.widget?.type === 'pr' && item.action ? item.action : discussText(item));
  }

  go(item: MakoFeedItem): void {
    if (!item.action) return;
    if (item.kind === 'suggestion' && item.status === 'open') this.mako.decide(item.id, true).subscribe({ error: () => undefined });
    this.sendToChat(item.action);
  }

  dismissSuggestion(item: MakoFeedItem): void {
    this.mako.decide(item.id, false).subscribe({ next: () => this.load('sugestoes', true), error: () => undefined });
  }

  sendToChat(text: string): void {
    const k = this.key();
    if (!k) return;
    this.select('conversa');
    this.store.send(k, text);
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
    this.sendToChat('Confira nesta máquina as permissões do Calendário, Contatos, Outlook, pastas e Chrome (só leitura) e registre o que encontrar.');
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
