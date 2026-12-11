/**
 * 0123: Mako, o assistente pessoal — tipos do contrato `api/v1/Mako` e lógica pura (textos do feed, contagem regressiva,
 * idade, ordem). Sem Angular: testado em `mako.logic.spec.ts`.
 */

export type MakoFeedKind = 'notice' | 'reminder' | 'suggestion' | 'task-run' | 'card' | 'insight';

export interface MakoState {
  key: string;
  name: string;
  unread: number;
  feedUnread: number;
  suggestionsOpen: number;
  working: boolean;
  activity?: string | null;
  lastMessageAt?: string | null;
  profile: 'dev' | 'gestao' | string;
  roles: string[];
  activeTasks: number;
  nextRunAt?: string | null;
}

export interface MakoFeedItem {
  id: string;
  kind: MakoFeedKind | string;
  icon?: string | null;
  title: string;
  body?: string | null;
  card?: string | null;
  link?: string | null;
  widget?: MakoWidget | null;
  liked: boolean;
  readAt?: string | null;
  status?: 'open' | 'accepted' | 'dismissed' | null;
  action?: string | null;
  taskId?: string | null;
  runId?: number | null;
  createdAt: string;
  priority: number;
  bumpedAt: string;
  bumps: number;
  resolvedAt?: string | null;
  dismissed: boolean;
  highlight: boolean;
  /** Resumo do Mako (o que estão pedindo/questionando no card ou PR e o que a pessoa faz), em português. */
  digest?: string | null;
  /** O Mako ainda vai ler o card/PR e escrever o resumo. */
  digestPending?: boolean;
}

export interface MakoFeed {
  highlights: MakoFeedItem[];
  items: MakoFeedItem[];
}

export type MakoWidget =
  | { type: 'countdown'; at: string; title?: string; subtitle?: string }
  | { type: 'card'; card: string; state?: string; workItemType?: string; sla?: { level: string; text: string; deadline: string } }
  | { type: 'pr'; prId: number; repository: string; number: number; url: string; title: string; source: string; target: string; card: string; author?: string; createdAt?: string }
  | { type: 'run'; status: string; model?: string | null; costUsd?: number | null }
  | { type: 'wait'; card: string; item: number; task: number; since: string }
  | { type: 'cards' | 'prs'; items: { card: string; title: string; detail?: string }[] }
  | { type: string; [k: string]: unknown };

export interface MakoSchedule {
  at?: string | null;
  every?: 'daily' | 'weekdays' | 'weekly' | 'hours' | null;
  time?: string | null;
  weekdays?: string | null;
  hours?: number | null;
}

export interface MakoTask {
  id: string;
  title: string;
  instruction: string;
  kind: 'once' | 'recurring' | 'monitor';
  schedule: MakoSchedule;
  level: string;
  enabled: boolean;
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  lastStatus?: string | null;
  runCount: number;
  templateKey?: string | null;
  running: boolean;
  serverSide: boolean;
  scheduleText: string;
  createdAt: string;
  /** 0124: opções (PRs para revisar: de quem; monitores de card: área, lane, coluna, tags). */
  options?: { prAuthors?: string[] | null; prAuthorLogins?: string[] | null; repos?: string[] | null; areaPath?: string | null; boardLane?: string | null; boardColumn?: string | null; tags?: string[] | null } | null;
  /** Os filtros em uma linha ("lane squad sustain · tags x"), quando há. */
  filters?: string | null;
}

export interface MakoTaskInput {
  title?: string;
  instruction?: string;
  kind?: 'once' | 'recurring' | 'monitor';
  schedule?: MakoSchedule;
  level?: string;
  enabled?: boolean;
}

export interface MakoRun {
  id: number;
  taskId: string;
  taskTitle: string;
  trigger: string;
  startedAt: string;
  finishedAt?: string | null;
  status: 'running' | 'done' | 'quiet' | 'failed' | 'skipped' | string;
  summary?: string | null;
  findings: number;
  requestId?: string | null;
  model?: string | null;
  costUsd?: number | null;
}

export interface MakoTemplate {
  key: string;
  icon: string;
  title: string;
  description: string;
  kind: string;
  every: string;
  time?: string | null;
  hours?: number | null;
  level: string;
  roles: string[];
  recommended: boolean;
  taskId?: string | null;
  active: boolean;
  scheduleText: string;
}

export interface MakoSuggestions {
  templates: MakoTemplate[];
  suggestions: MakoFeedItem[];
}

export interface MakoConnector {
  key: string;
  name: string;
  icon: string;
  description: string;
  enabled: boolean;
  status: 'off' | 'on' | 'needs-permission' | 'unavailable' | string;
  needs: string[];
  lastUsedAt?: string | null;
  /** 0126: Calendário — "Agenda ao vivo: N compromissos…" ou o que falta para ler. */
  detail?: string | null;
  syncedAt?: string | null;
}

export interface MakoMemory {
  id: string;
  text: string;
  kind: 'preference' | 'routine' | 'responsibility' | 'fact' | string;
  pinned: boolean;
  source: 'person' | 'mako' | 'daily' | string;
  createdAt: string;
  updatedAt: string;
}

export type MakoPermissionState = 'granted' | 'denied' | 'prompt' | 'unavailable';

export interface MakoPermissionDef {
  key: string;
  name: string;
  icon: string;
  scope: 'browser' | 'machine';
  description: string;
}

export interface MakoDevice {
  device: string;
  scope: 'browser' | 'machine';
  label: string;
  permissions: { key: string; state: MakoPermissionState | string; changedAt: string }[];
  seenAt: string;
}

export interface MakoPermissions {
  catalog: MakoPermissionDef[];
  devices: MakoDevice[];
}

export interface MakoUsageDay {
  day: string;
  screens: { name: string; count: number }[];
  actions: { name: string; count: number }[];
  cards: string[];
  activeMinutes: number;
}

export interface MakoTracking {
  tasks: MakoTask[];
  runs: MakoRun[];
  days: MakoUsageDay[];
}

export const MAKO_EVENT = 'makoUpdated';
export const MAKO_TABS = ['conversa', 'feed', 'sugestoes', 'rastreamento', 'conectores', 'memoria', 'permissoes', 'consumo'] as const;
export type MakoTab = (typeof MAKO_TABS)[number];

export const MAKO_TAB_LABELS: Record<MakoTab, { label: string; icon: string }> = {
  conversa: { label: 'Conversa', icon: 'chat_bubble_outline' },
  feed: { label: 'Feed', icon: 'dynamic_feed' },
  sugestoes: { label: 'Sugestões', icon: 'lightbulb' },
  rastreamento: { label: 'Rastreamento', icon: 'track_changes' },
  conectores: { label: 'Conectores', icon: 'cable' },
  memoria: { label: 'Memória', icon: 'psychology' },
  permissoes: { label: 'Permissões', icon: 'admin_panel_settings' },
  consumo: { label: 'Consumo', icon: 'paid' }
};

/** 0124: consumo do Mako (`GET Mako/usage`, e `usage/all` na Governança). */
export interface MakoUsageBucket { key: string; usd: number; requests: number; inputTokens: number; outputTokens: number; }
export interface MakoUsagePerson { userId: string; name: string; usd: number; requests: number; inputTokens: number; outputTokens: number; lastAt: string; }
export interface MakoUsage {
  days: number;
  totalUsd: number;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  byDay: MakoUsageBucket[];
  byLevel: MakoUsageBucket[];
  byModel: MakoUsageBucket[];
  people: MakoUsagePerson[];
}

/** 0124: quem abriu PRs pelo PRMake (de quem receber os PRs para revisar). */
/**
 * De quem receber os PRs para revisar: quem abriu PR pelo PRMake, quem tem login do GitHub conhecido e os autores dos PRs
 * abertos agora (inclusive direto no GitHub). Sem `userId` = só o login (o PRMake não sabe quem é).
 */
export interface MakoPrAuthor { userId: string | null; login: string | null; name: string; prs: number; open: number; lastAt: string | null; }

/** Chave de escolha de um autor: o id da pessoa ou `gh:<login>` (sem pessoa no PRMake). */
export function prAuthorKey(a: Pick<MakoPrAuthor, 'userId' | 'login'>): string {
  return a.userId ?? 'gh:' + (a.login ?? '').toLowerCase();
}

/** Chaves escolhidas a partir das opções salvas (ids + logins). */
export function prAuthorKeysOf(options: { prAuthors?: string[] | null; prAuthorLogins?: string[] | null } | null | undefined): string[] {
  return [...(options?.prAuthors ?? []), ...(options?.prAuthorLogins ?? []).map((l) => 'gh:' + l.toLowerCase())];
}

/** Chaves escolhidas → o que a API guarda (`prAuthors` = ids, `prAuthorLogins` = logins do GitHub). */
export function prAuthorOptions(keys: string[]): { prAuthors: string[]; prAuthorLogins: string[] } {
  return {
    prAuthors: keys.filter((k) => !k.startsWith('gh:')),
    prAuthorLogins: keys.filter((k) => k.startsWith('gh:')).map((k) => k.slice(3))
  };
}

/** Busca na lista de autores por nome ou login, sem acento nem caixa. */
export function filterPrAuthors(list: MakoPrAuthor[], term: string): MakoPrAuthor[] {
  const norm = (v: string | null | undefined) => (v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const t = norm(term.trim());
  return t ? list.filter((a) => norm(a.name).includes(t) || norm(a.login).includes(t)) : list;
}

/** "US$ 0,42" (centavos abaixo de 1 dólar com 3 casas). */
export function usd(v: number | null | undefined): string {
  const n = v ?? 0;
  return 'US$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: n > 0 && n < 1 ? 3 : 2, maximumFractionDigits: n > 0 && n < 1 ? 3 : 2 });
}

/** "12,3 mil" / "1,2 mi" tokens. */
export function tokens(v: number | null | undefined): string {
  const n = v ?? 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (n >= 1000) return `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return String(n);
}

export const PRIORITY_LABEL: Record<number, string> = { 0: 'Baixa', 1: 'Normal', 2: 'Alta', 3: 'Urgente' };
export const MEMORY_KIND_LABEL: Record<string, string> = {
  preference: 'Preferência', routine: 'Rotina', responsibility: 'Responsabilidade', fact: 'Fato'
};
export const MEMORY_SOURCE_LABEL: Record<string, string> = { person: 'Você', mako: 'Mako', daily: 'Aprendido no dia' };
export const PERMISSION_STATE_LABEL: Record<string, string> = {
  granted: 'Permitida', denied: 'Negada', prompt: 'Não pedida', unavailable: 'Indisponível'
};
export const LEVEL_LABEL: Record<string, string> = {
  light: 'Leve (rápido e barato)', standard: 'Padrão', heavy: 'Pesado (análise)', deep: 'A fundo'
};
export const RUN_STATUS_LABEL: Record<string, string> = {
  running: 'Rodando', done: 'Feito', quiet: 'Nada novo', failed: 'Falhou', skipped: 'Pulada'
};

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Dias de calendário (fuso de quem vê) entre agora e a data. */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return NaN;
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((b - a) / 86_400_000);
}

/**
 * Contagem regressiva do cartão (como o Muse): "em 3 dias", "depois de amanhã", "amanhã", "hoje às 10:30", "em 45 min" e, depois
 * do início (0133), "começou há 12 min" até o fim (ou 1 h) e então "foi às 10:30" / "foi em 9/12".
 */
export function countdown(iso: string, now: Date = new Date(), endIso?: string | null): { lead: string; value: string | null; tail: string; soon: boolean; past: boolean } {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { lead: '', value: null, tail: '', soon: false, past: false };
  const ms = d.getTime() - now.getTime();
  const past = ms < 0;
  const days = daysUntil(iso, now);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (past) {
    const end = endIso ? new Date(endIso).getTime() : NaN;
    const until = !isNaN(end) && end > d.getTime() ? end : d.getTime() + 3_600_000;
    if (now.getTime() < until) {
      const mins = Math.max(0, Math.floor(-ms / 60_000));
      return mins < 1 ? { lead: '', value: null, tail: 'começando agora', soon: true, past: true }
        : { lead: 'começou há', value: String(mins), tail: 'min', soon: true, past: true };
    }
    return { lead: 'foi', value: null, tail: days === 0 ? `às ${hhmm}` : `em ${d.getDate()}/${d.getMonth() + 1}`, soon: false, past: true };
  }
  if (ms < 60 * 60_000) return { lead: 'em', value: String(Math.max(1, Math.ceil(ms / 60_000))), tail: 'min', soon: true, past: false };
  if (days === 0) {
    const h = Math.round(ms / 3_600_000);
    return h <= 3 ? { lead: 'em', value: String(h), tail: h === 1 ? 'hora' : 'horas', soon: true, past: false }
      : { lead: 'hoje às', value: null, tail: hhmm, soon: true, past: false };
  }
  if (days === 1) return { lead: '', value: null, tail: 'amanhã', soon: true, past: false };
  if (days === 2) return { lead: '', value: null, tail: 'depois de amanhã', soon: true, past: false };
  return { lead: 'em', value: String(days), tail: 'dias', soon: false, past: false };
}

/**
 * 0133: título do lembrete com hora, ao vivo — o texto fixo ("Em 60 min: Retro") envelhecia. Tira o "Em N min:" antigo e põe o
 * de agora: "Em 12 min: Retro", "Começou há 5 min: Retro", "Foi às 11:30: Retro". Item sem cartão de hora fica como veio.
 */
export function liveTitle(i: MakoFeedItem, now: Date = new Date()): string {
  const w = i.widget as { type?: string; at?: string; end?: string | null } | null | undefined;
  if (!w || w.type !== 'countdown' || !w.at) return i.title;
  const name = i.title.replace(/^Em \d+ min:\s*/i, '');
  if (i.kind !== 'reminder') return name;
  const c = countdown(w.at, now, w.end);
  const text = [c.lead, c.value, c.tail].filter((x) => !!x).join(' ');
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}: ${name}` : name;
}

/** Selo da data: mês, dia e dia da semana ("Dez 13 dom"). */
export function dateBadge(iso: string): { month: string; day: string; weekday: string } {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { month: '', day: '', weekday: '' };
  return { month: MONTHS[d.getMonth()], day: String(d.getDate()), weekday: WEEKDAYS[d.getDay()] };
}

/** Idade curta com minutos (0133): "agora", "5 min", "2h 05min", "1d 3h", "12 dez" (uma semana ou mais). */
export function ageText(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  const s = Math.max(0, Math.round((now.getTime() - t) / 1000));
  if (s < 60) return 'agora';
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h}h ${String(min % 60).padStart(2, '0')}min` : `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
  const at = new Date(t);
  return `${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

/** 0133: data e hora completas ("sex, 11/12/2026 às 10:30:12"). */
export function fullDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${WEEKDAYS[d.getDay()]}, ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 0133: a dica da idade — quando o item chegou e, se voltou para a frente, quando. */
export function arrivalTip(i: MakoFeedItem): string {
  const lines = [`Chegou ${fullDate(i.createdAt)}`];
  if (i.bumps > 0 && i.bumpedAt && i.bumpedAt !== i.createdAt)
    lines.push(`Voltou para a frente ${fullDate(i.bumpedAt)} (${i.bumps === 1 ? '1 vez' : i.bumps + ' vezes'})`);
  if (i.readAt) lines.push(`Lido ${fullDate(i.readAt)}`);
  if (i.resolvedAt) lines.push(`Resolvido ${fullDate(i.resolvedAt)}`);
  return lines.join('\n');
}

/**
 * 0133: o feed em seções — o que era novidade ao abrir (fica no lugar enquanto a tela está aberta, mesmo depois de visto) e o
 * que já tinha sido lido. Visto agora só desce na próxima abertura.
 */
export function splitRead(items: MakoFeedItem[], unreadAtOpen: ReadonlySet<string>): { fresh: MakoFeedItem[]; read: MakoFeedItem[] } {
  const fresh: MakoFeedItem[] = [];
  const read: MakoFeedItem[] = [];
  for (const i of items) ((!i.readAt && !i.resolvedAt) || unreadAtOpen.has(i.id) ? fresh : read).push(i);
  return { fresh, read };
}

/** Item que ainda pede atenção (não lido, não resolvido). */
export function isFresh(i: MakoFeedItem): boolean {
  return !i.readAt && !i.resolvedAt;
}

/** Explica por que o item está no feed (o ⓘ). */
export function whyText(i: MakoFeedItem): string {
  const parts: string[] = [];
  parts.push(`Prioridade ${PRIORITY_LABEL[i.priority] ?? i.priority}`);
  if (i.kind === 'suggestion') parts.push('ideia do Mako');
  else if (i.taskId) parts.push('de uma tarefa do Mako');
  if (i.bumps > 0) parts.push(`voltou para a frente ${i.bumps === 1 ? '1 vez' : i.bumps + ' vezes'} porque continua relevante`);
  if (i.resolvedAt) parts.push('já resolvido');
  return parts.join(' · ');
}

/** Ícone do Material para o tipo do item, quando o servidor não mandou um. */
export function iconOf(i: MakoFeedItem): string {
  if (i.icon) return i.icon;
  switch (i.kind) {
    case 'reminder': return 'notifications_active';
    case 'suggestion': return 'lightbulb';
    case 'task-run': return 'task_alt';
    case 'card': return 'view_kanban';
    case 'insight': return 'auto_awesome';
    default: return 'campaign';
  }
}

/** Cor do ícone grande (tom por prioridade/tipo) — fundo do "selo" à esquerda do item. */
export function toneOf(i: MakoFeedItem): 'urgent' | 'high' | 'idea' | 'done' | 'calm' {
  if (i.resolvedAt) return 'done';
  if (i.priority >= 3) return 'urgent';
  if (i.priority === 2) return 'high';
  if (i.kind === 'suggestion' || i.kind === 'insight') return 'idea';
  return 'calm';
}

/** Mistura o feed com os cards que a pessoa trata (resumidos), mantendo a ordem pela entrada/volta. */
export function stateLabel(s: MakoState | null): string {
  if (!s) return 'Mako';
  if (s.working) return s.activity ? s.activity : 'Pensando…';
  if (s.unread) return s.unread === 1 ? '1 mensagem nova' : `${s.unread} mensagens novas`;
  if (s.feedUnread) return s.feedUnread === 1 ? '1 novidade' : `${s.feedUnread} novidades`;
  return 'Tudo em dia';
}

/** Tem novidade (o botão anima). */
export function hasNews(s: MakoState | null): boolean {
  return !!s && (s.unread > 0 || s.feedUnread > 0 || s.suggestionsOpen > 0);
}

/** Estado de uma permissão do navegador (Permissions API) → o nosso. */
export function browserState(state: PermissionState | 'unsupported' | undefined | null): MakoPermissionState {
  if (state === 'granted') return 'granted';
  if (state === 'denied') return 'denied';
  if (state === 'prompt') return 'prompt';
  return 'unavailable';
}

/** Identificador estável do navegador/dispositivo (sem dado pessoal): sistema + navegador + um id aleatório guardado. */
export function deviceLabel(ua: string): string {
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Dispositivo';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return `${browser} no ${os}`;
}
