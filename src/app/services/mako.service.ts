import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { CASE_CHAT_EVENT } from '../components/case-chat/case-chat.model';
import { executionPlanGroup } from '../components/execution-plan/execution-plan.model';
import { HomeCard } from './home-cards.service';
import {
  MAKO_EVENT, MakoConnector, MakoFeed, MakoFeedItem, MakoMemory, MakoPermissions, MakoRun, MakoState, MakoSuggestions,
  MakoTask, MakoTaskInput, MakoTracking, MakoUsage, MakoPrAuthor
} from './mako.logic';
import { WsService } from './ws.service';

/** Tique da tela: monitores sem IA da pessoa (com a integração dela) e o estado do botão. */
const TICK_MS = 2 * 60_000;
/** Vários eventos em sequência (o Mako respondendo, gravando memória, publicando no feed) viram uma leitura só. */
const REFRESH_DEBOUNCE_MS = 600;
/** 0133: o relógio da tela (idade "2h 05min", "começou há 12 min") anda sozinho. */
const CLOCK_MS = 30_000;
/** 0133: itens vistos em sequência (rolando o feed) viram um "lido" só. */
const SEEN_DEBOUNCE_MS = 900;

/**
 * 0123: Mako, o assistente pessoal (`api/v1/Mako`). Estado do botão (novidades, trabalhando, atividade), feed vivo, tarefas,
 * sugestões, conectores, memória, permissões e rastreamento. Um tique a cada 2 min com a aba visível roda os monitores
 * sem IA da pessoa e o tempo real (`makoUpdated` + a conversa `MAKO-…`) atualiza na hora.
 */
@Injectable({ providedIn: 'root' })
export class MakoService {
  private http = inject(HttpClient);
  private ws = inject(WsService);
  private baseUrl = `${environment.apiUrl}Mako`;

  readonly state = signal<MakoState | null>(null);
  readonly feed = signal<MakoFeed | null>(null);
  readonly cards = signal<HomeCard[] | null>(null);
  /** Muda a cada atualização do servidor (as abas abertas releem o que mostram). */
  readonly version = signal(0);
  /**
   * Chegou novidade agora (item novo não lido, ou mais novidades no contador): o botão do Mako pula e mostra o título por uns
   * segundos. `at` muda a cada chegada.
   */
  readonly arrival = signal<{ at: number; title: string | null } | null>(null);
  private knownIds: Set<string> | null = null;
  /** 0133: agora (anda a cada 30 s) — idades e contagens ao vivo. */
  readonly now = signal(new Date());
  /**
   * 0133: o que era novidade ao abrir o feed. Visto com a tela aberta vira lido no servidor, mas fica no lugar (não pula para
   * "Já lidos" debaixo do dedo) — desce na próxima abertura.
   */
  readonly unreadAtOpen = signal<ReadonlySet<string>>(new Set());
  private seenQueue = new Set<string>();
  private seenTimer: ReturnType<typeof setTimeout> | null = null;
  private clock: ReturnType<typeof setInterval> | null = null;

  private started = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private group: string | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onEvent = (payload: { key?: string; cardNumber?: string } | null) => {
    const key = payload?.key ?? payload?.cardNumber;
    const mine = this.state()?.key;
    if (!mine || !key || key.toLowerCase() !== mine.toLowerCase()) return;
    this.scheduleRefresh();
  };
  private readonly onVisible = () => {
    if (document.visibilityState === 'visible') { this.now.set(new Date()); this.tick(); }
  };

  /** Liga o tique e o tempo real (o botão fixo chama; várias chamadas contam). */
  start(): () => void {
    this.started++;
    if (this.started === 1) {
      this.tick();
      this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.tick(); }, TICK_MS);
      this.clock = setInterval(() => { if (document.visibilityState === 'visible') this.now.set(new Date()); }, CLOCK_MS);
      document.addEventListener('visibilitychange', this.onVisible);
      this.ws.on(MAKO_EVENT, this.onEvent);
      this.ws.on(CASE_CHAT_EVENT, this.onEvent);
    }
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      this.started--;
      if (this.started > 0) return;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      if (this.clock) clearInterval(this.clock);
      this.clock = null;
      document.removeEventListener('visibilitychange', this.onVisible);
      this.ws.off(MAKO_EVENT, this.onEvent);
      this.ws.off(CASE_CHAT_EVENT, this.onEvent);
      if (this.group) this.ws.removeFromGroup(this.group);
      this.group = null;
    };
  }

  /** Tique: monitores devidos + estado (falha é silenciosa — o botão segue com o último estado). */
  tick(): void {
    this.http.post<MakoState>(`${this.baseUrl}/tick`, {}).subscribe({ next: (s) => this.setState(s), error: () => undefined });
  }

  refreshState(): Promise<MakoState | null> {
    return firstValueFrom(this.http.get<MakoState>(`${this.baseUrl}/state`)).then((s) => { this.setState(s); return s; }).catch(() => null);
  }

  private setState(s: MakoState): void {
    const prev = this.state();
    this.notifyIfNew(prev, s);
    if (prev && s.feedUnread > prev.feedUnread) this.arrive(null);
    this.state.set(s);
    const group = executionPlanGroup(s.key);
    if (group !== this.group) {
      if (this.group) this.ws.removeFromGroup(this.group);
      this.ws.addToGroup(group);
      this.group = group;
    }
  }

  /**
   * 0124: novidade com o PRMake em segundo plano e notificações permitidas → aviso do sistema (o clique traz a aba de volta).
   * Só o número — o conteúdo fica no PRMake.
   */
  private notifyIfNew(prev: MakoState | null, next: MakoState): void {
    if (!prev || typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
    const msgs = next.unread - prev.unread;
    const feed = next.feedUnread - prev.feedUnread;
    if (msgs <= 0 && feed <= 0) return;
    const body = msgs > 0
      ? (msgs === 1 ? 'Respondi a sua mensagem.' : `${msgs} mensagens novas.`)
      : (feed === 1 ? 'Tenho uma novidade para você.' : `Tenho ${feed} novidades para você.`);
    try {
      const n = new Notification('Mako', { body, icon: '/icons/icon-192x192.png', tag: 'prmake-mako' });
      n.onclick = () => { window.focus(); n.close(); };
    } catch { /* navegador sem suporte (ex.: iOS fora do app instalado) */ }
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      this.refreshState();
      // Atualização em segundo plano: não marca como visto (o contador do botão continua até a pessoa abrir o feed).
      if (this.feed()) this.loadFeed(false).catch(() => undefined);
      this.version.update((v) => v + 1);
    }, REFRESH_DEBOUNCE_MS);
  }

  // ── Feed ──────────────────────────────────────────────────────────────────────────────────────

  /** @param seen false = só atualizar (tempo real): o servidor não zera as novidades e o contador fica. */
  loadFeed(seen = true): Promise<MakoFeed> {
    return firstValueFrom(this.http.get<MakoFeed>(`${this.baseUrl}/feed`, { params: new HttpParams().set('take', 40).set('seen', seen) }))
      .then((f) => {
        this.detectArrivals(f);
        if (!seen) f = keepHighlights(this.feed(), f, this.unreadAtOpen());
        this.trackUnread(f, seen);
        this.feed.set(f);
        const s = this.state();
        if (seen && s) this.state.set({ ...s, feedUnread: 0 });
        return f;
      });
  }

  /** 0133: abrir (seen) recomeça as novidades; atualização de fundo só soma o que chegou. */
  private trackUnread(f: MakoFeed, opening: boolean): void {
    const unread = [...f.highlights, ...f.items].filter((i) => !i.readAt && !i.resolvedAt).map((i) => i.id);
    this.unreadAtOpen.set(opening ? new Set(unread) : new Set([...this.unreadAtOpen(), ...unread]));
  }

  /**
   * 0133: o item apareceu na tela (o feed aberto, o item visível) — conta como lido: a bolinha some e o contador desce na hora;
   * o servidor recebe em lote. Continua na mesma seção até a próxima abertura.
   */
  markSeen(id: string): void {
    const item = [...(this.feed()?.highlights ?? []), ...(this.feed()?.items ?? [])].find((x) => x.id === id);
    if (item && (item.readAt || item.resolvedAt)) return;
    if (this.seenQueue.has(id)) return;
    this.seenQueue.add(id);
    this.edit(id, (x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() }));
    const st = this.state();
    if (st && st.feedUnread > 0) this.state.set({ ...st, feedUnread: st.feedUnread - 1 });
    if (this.seenTimer) clearTimeout(this.seenTimer);
    this.seenTimer = setTimeout(() => {
      this.seenTimer = null;
      const ids = [...this.seenQueue];
      this.seenQueue.clear();
      if (ids.length) this.read(ids).subscribe({ error: () => undefined });
    }, SEEN_DEBOUNCE_MS);
  }

  /** Item não lido que não estava na última leitura do feed = chegou agora. */
  private detectArrivals(f: MakoFeed): void {
    const all = [...f.highlights, ...f.items];
    const known = this.knownIds;
    this.knownIds = new Set(all.map((i) => i.id));
    if (!known) return;
    const fresh = all.filter((i) => !known.has(i.id) && !i.readAt && !i.resolvedAt);
    if (fresh.length) this.arrive(fresh[0].title);
  }

  private arrive(title: string | null): void {
    const cur = this.arrival();
    // O mesmo instante (estado + feed da mesma novidade): fica o que tem título.
    if (cur && Date.now() - cur.at < 1500 && !title) return;
    this.arrival.set({ at: Date.now(), title: title ?? cur?.title ?? null });
  }

  more(before: string): Observable<MakoFeed> {
    return this.http.get<MakoFeed>(`${this.baseUrl}/feed`, { params: new HttpParams().set('take', 40).set('before', before) });
  }

  loadCards(): Promise<HomeCard[]> {
    return firstValueFrom(this.http.get<HomeCard[]>(`${this.baseUrl}/feed/cards`)).then((c) => { this.cards.set(c ?? []); return c ?? []; });
  }

  /** 0127: a tela muda na hora (curtido); se o servidor recusar, volta. */
  like(id: string, liked: boolean): Observable<MakoFeedItem> {
    const before = this.feed();
    this.edit(id, (x) => ({ ...x, liked }));
    return this.http.post<MakoFeedItem>(`${this.baseUrl}/feed/${id}/like`, { liked })
      .pipe(tap({ next: (i) => this.patch(i), error: () => this.feed.set(before) }));
  }

  read(ids?: string[]): Observable<number> {
    return this.http.post<number>(`${this.baseUrl}/feed/read`, { ids: ids ?? null });
  }

  /** 0127: marcar um item como lido — some a bolinha na hora; se o servidor recusar, volta. */
  markRead(id: string): Observable<number> {
    const before = this.feed();
    const state = this.state();
    this.edit(id, (x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() }));
    if (state && state.feedUnread > 0) this.state.set({ ...state, feedUnread: state.feedUnread - 1 });
    return this.read([id]).pipe(tap({ error: () => { this.feed.set(before); if (state) this.state.set(state); } }));
  }

  resolve(id: string): Observable<MakoFeedItem> {
    return this.http.post<MakoFeedItem>(`${this.baseUrl}/feed/${id}/resolve`, {}).pipe(tap((i) => this.patch(i)));
  }

  /** 0127: sai da tela na hora, sem esperar o servidor; se ele recusar, o item volta para o lugar. */
  remove(id: string): Observable<void> {
    const before = this.feed();
    if (before) this.feed.set({ highlights: before.highlights.filter((x) => x.id !== id), items: before.items.filter((x) => x.id !== id) });
    return this.http.delete<void>(`${this.baseUrl}/feed/${id}`).pipe(tap({ error: () => this.feed.set(before) }));
  }

  private edit(id: string, change: (item: MakoFeedItem) => MakoFeedItem): void {
    const f = this.feed();
    if (!f) return;
    const map = (list: MakoFeedItem[]) => list.map((x) => (x.id === id ? change(x) : x));
    this.feed.set({ highlights: map(f.highlights), items: map(f.items) });
  }

  private patch(item: MakoFeedItem): void {
    const f = this.feed();
    if (!f) return;
    const swap = (list: MakoFeedItem[]) => list.map((x) => (x.id === item.id ? item : x));
    this.feed.set({ highlights: swap(f.highlights), items: swap(f.items) });
  }

  // ── Tarefas ───────────────────────────────────────────────────────────────────────────────────

  tasks(): Observable<MakoTask[]> { return this.http.get<MakoTask[]>(`${this.baseUrl}/tasks`); }
  createTask(input: MakoTaskInput): Observable<MakoTask> { return this.http.post<MakoTask>(`${this.baseUrl}/tasks`, input); }
  updateTask(id: string, input: MakoTaskInput): Observable<MakoTask> { return this.http.put<MakoTask>(`${this.baseUrl}/tasks/${id}`, input); }
  toggleTask(id: string, enabled: boolean): Observable<MakoTask> { return this.http.post<MakoTask>(`${this.baseUrl}/tasks/${id}/enabled`, { liked: enabled }); }
  deleteTask(id: string): Observable<void> { return this.http.delete<void>(`${this.baseUrl}/tasks/${id}`); }
  runTask(id: string): Observable<MakoRun | null> { return this.http.post<MakoRun | null>(`${this.baseUrl}/tasks/${id}/run`, {}); }
  skipTask(id: string): Observable<MakoTask> { return this.http.post<MakoTask>(`${this.baseUrl}/tasks/${id}/skip`, {}); }
  runs(taskId?: string): Observable<MakoRun[]> {
    let params = new HttpParams().set('take', 50);
    if (taskId) params = params.set('taskId', taskId);
    return this.http.get<MakoRun[]>(`${this.baseUrl}/runs`, { params });
  }

  // ── Sugestões, conectores, memória, permissões, rastreamento ─────────────────────────────────

  suggestions(): Observable<MakoSuggestions> { return this.http.get<MakoSuggestions>(`${this.baseUrl}/suggestions`); }
  activate(key: string): Observable<MakoTask> { return this.http.post<MakoTask>(`${this.baseUrl}/suggestions/templates/${encodeURIComponent(key)}`, {}); }
  decide(id: string, accept: boolean): Observable<MakoFeedItem> {
    return this.http.post<MakoFeedItem>(`${this.baseUrl}/suggestions/${id}/${accept ? 'accept' : 'dismiss'}`, {}).pipe(tap((i) => this.patch(i)));
  }

  connectors(): Observable<MakoConnector[]> { return this.http.get<MakoConnector[]>(`${this.baseUrl}/connectors`); }
  setConnector(key: string, enabled: boolean): Observable<MakoConnector[]> {
    return this.http.put<MakoConnector[]>(`${this.baseUrl}/connectors/${encodeURIComponent(key)}`, { liked: enabled });
  }

  memory(): Observable<MakoMemory[]> { return this.http.get<MakoMemory[]>(`${this.baseUrl}/memory`); }
  /** 0129: "Importar memória" — o pedido e o comando para a outra IA entram na conversa (sem IA); devolve o nº da resposta. */
  importMemory(): Observable<{ number: number }> { return this.http.post<{ number: number }>(`${this.baseUrl}/memory/import`, {}); }
  addMemory(text: string, kind: string, pinned: boolean): Observable<MakoMemory> { return this.http.post<MakoMemory>(`${this.baseUrl}/memory`, { text, kind, pinned }); }
  editMemory(id: string, patch: { text?: string; kind?: string; pinned?: boolean }): Observable<MakoMemory> {
    return this.http.put<MakoMemory>(`${this.baseUrl}/memory/${id}`, patch);
  }
  deleteMemory(id: string): Observable<void> { return this.http.delete<void>(`${this.baseUrl}/memory/${id}`); }

  permissions(): Observable<MakoPermissions> { return this.http.get<MakoPermissions>(`${this.baseUrl}/permissions`); }
  reportPermissions(device: string, label: string, permissions: { key: string; state: string }[]): Observable<MakoPermissions> {
    return this.http.put<MakoPermissions>(`${this.baseUrl}/permissions`, { device, label, scope: 'browser', permissions });
  }

  tracking(days = 7): Observable<MakoTracking> {
    return this.http.get<MakoTracking>(`${this.baseUrl}/tracking`, { params: new HttpParams().set('days', days) });
  }

  // ── Consumo e opções (0124) ───────────────────────────────────────────────────────────────────

  usage(days = 30): Observable<MakoUsage> { return this.http.get<MakoUsage>(`${this.baseUrl}/usage`, { params: new HttpParams().set('days', days) }); }
  usageAll(days = 30): Observable<MakoUsage> { return this.http.get<MakoUsage>(`${this.baseUrl}/usage/all`, { params: new HttpParams().set('days', days) }); }
  prAuthors(): Observable<MakoPrAuthor[]> { return this.http.get<MakoPrAuthor[]>(`${this.baseUrl}/prs/authors`); }
  setTaskOptions(id: string, options: { prAuthors?: string[] | null; prAuthorLogins?: string[] | null; repos?: string[] | null }): Observable<MakoTask> {
    return this.http.put<MakoTask>(`${this.baseUrl}/tasks/${id}/options`, options);
  }

  // ── PRs para revisar (0133: pela caixa de PRs — vale também para PR aberto direto no GitHub) ─────────────

  approvePr(pr: PrRef, comment?: string): Observable<{ ok: boolean; url?: string }> {
    return this.http.post<{ ok: boolean; url?: string }>(`${environment.apiUrl}PrInbox/approve`, { ...pr, comment: comment ?? null });
  }

  mergePr(pr: PrRef, method: 'merge' | 'squash' | 'rebase' = 'merge'): Observable<{ ok: boolean; sha?: string }> {
    return this.http.post<{ ok: boolean; sha?: string }>(`${environment.apiUrl}PrInbox/merge`, { ...pr, method });
  }

  autoMergePr(pr: PrRef, enabled: boolean, method: 'merge' | 'squash' | 'rebase' = 'merge'): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${environment.apiUrl}PrInbox/auto-merge`, { ...pr, enabled, method });
  }
}

/**
 * 0133: atualização de fundo com o feed aberto — o destaque que era novidade ao abrir continua no destaque (com os dados novos)
 * mesmo depois de visto/lido; só sai na próxima abertura. Tirado do feed ou resolvido sai na hora.
 */
export function keepHighlights(prev: MakoFeed | null, next: MakoFeed, unreadAtOpen: ReadonlySet<string>): MakoFeed {
  if (!prev) return next;
  const fresh = new Map([...next.highlights, ...next.items].map((i) => [i.id, i] as const));
  const kept = prev.highlights.filter((h) => unreadAtOpen.has(h.id) && !next.highlights.some((n) => n.id === h.id))
    .map((h) => fresh.get(h.id)).filter((i): i is MakoFeedItem => !!i && !i.resolvedAt && !i.dismissed);
  if (!kept.length) return next;
  const order = new Map(prev.highlights.map((h, n) => [h.id, n] as const));
  const highlights = [...next.highlights, ...kept].sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
  const ids = new Set(kept.map((k) => k.id));
  return { highlights, items: next.items.filter((i) => !ids.has(i.id)) };
}

/** 0133: PR pelo repositório e número (e o registro do PRMake, quando há). */
export interface PrRef { repository: string; number: number; prId?: number | null; }
