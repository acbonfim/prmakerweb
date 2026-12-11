/**
 * Dados de uso (0079): contrato com a API (`api/v1/Usage`) e com o hub de tempo real (presença).
 * Ver `features/0079/plan.md` no backend.
 */

/** Estado de presença de uma aba. */
export type PresenceState = 'active' | 'busy' | 'background' | 'away';

/** Tipos de evento gravados em lote. */
export type UsageEventKind = 'view' | 'click' | 'action' | 'error' | 'slow' | 'track' | 'login' | 'logout';

export interface UsageClientInfo {
  browser: string;
  os: string;
  device: string;
  screenSize: string;
  language: string;
  timeZone: string;
  appVersion: string;
}

export interface UsageEvent {
  at: string;
  kind: UsageEventKind;
  screen: string | null;
  route: string | null;
  card: string | null;
  name: string;
  detail?: string | null;
  durationMs?: number | null;
  status?: number | null;
}

export interface UsageBatch {
  session: {
    id: string;
    startedAt: string;
    screen: string | null;
    route: string | null;
    foregroundMs: number;
    backgroundMs: number;
    awayMs: number;
    ended: boolean;
    client: UsageClientInfo;
    /** 0135: última interação real (clique, tecla, rolagem, mouse) — é o "último acesso". */
    lastInputAt: string;
  };
  events: UsageEvent[];
}

/** Enviado ao hub por `UpdatePresence`. */
export interface PresenceReport {
  sessionId: string;
  state: PresenceState;
  visible: boolean;
  focused: boolean;
  screen: string | null;
  route: string | null;
  card: string | null;
  busy: string | null;
  lastInputAt: string;
  since: string;
  startedAt: string;
  fullName: string | null;
  client: UsageClientInfo;
}

/** Uma aba conectada, como o hub devolve (`WatchPresence` / `presenceChanged`). */
export interface PresenceEntry {
  connectionId: string;
  userId: string | null;
  userName: string | null;
  fullName: string | null;
  sessionId: string | null;
  state: PresenceState | null;
  visible: boolean;
  focused: boolean;
  screen: string | null;
  route: string | null;
  card: string | null;
  busy: string | null;
  lastInputAt: string | null;
  since: string | null;
  startedAt: string | null;
  connectedAt: string | null;
  updatedAt: string | null;
  ip: string | null;
  userAgent: string | null;
  client: Partial<UsageClientInfo> | null;
}

// ---- leituras de análise (admin) ----

export interface UsageKpis {
  activeUsers: number;
  sessions: number;
  logins: number;
  failedLogins: number;
  /** A API manda em minutos (`avgSessionMinutes`); `avgSessionMs` fica como alternativa. */
  avgSessionMs?: number;
  avgSessionMinutes?: number;
  foregroundMs: number;
  backgroundMs?: number;
  awayMs?: number;
  clicks?: number;
  events?: number;
  views: number;
  actions: number;
  errors: number;
}

export interface UsageDay {
  day: string;
  activeUsers: number;
  sessions: number;
  logins: number;
  failedLogins: number;
  views: number;
  actions: number;
  clicks?: number;
  errors?: number;
  events?: number;
}

export interface UsageHeatCell {
  /** 0 = domingo … 6 = sábado, no fuso do navegador. */
  weekday: number;
  hour: number;
  count: number;
}

export interface UsageScreenStat {
  screen: string;
  views: number;
  /** Tempo em primeiro plano somado (a API manda `durationMs`). */
  durationMs?: number;
  foregroundMs?: number;
  users: number;
}

export interface UsageActionStat {
  name: string;
  screen?: string | null;
  count: number;
  users: number;
}

export interface UsageErrorStat {
  name: string;
  status: number | null;
  count: number;
}

export interface UsageNamedCount {
  name: string;
  /** A API manda `sessions` (e `users`); `count` fica como alternativa. */
  sessions?: number;
  users?: number;
  count?: number;
}

export interface UsageUserStat {
  userExternalId: string | null;
  userName: string;
  sessions: number;
  logins: number;
  foregroundMs: number;
  views: number;
  actions: number;
  errors: number;
  failedLogins?: number;
  activeDays?: number;
  clicks?: number;
  lastSeenAt: string | null;
}

export interface UsageSummary {
  kpis: UsageKpis;
  days: UsageDay[];
  heatmap: UsageHeatCell[];
  screens: UsageScreenStat[];
  actions: UsageActionStat[];
  errors: UsageErrorStat[];
  clients: { browsers: UsageNamedCount[]; os: UsageNamedCount[]; devices: UsageNamedCount[] };
  users: UsageUserStat[];
}

export interface UsageLoginItem {
  id: number;
  at: string;
  userExternalId: string | null;
  userName: string;
  success: boolean;
  reason: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface UsageSessionItem {
  id: string;
  userExternalId: string | null;
  userName: string;
  startedAt: string;
  lastSeenAt: string;
  /** 0135: última interação real; null nas sessões antigas. */
  lastInputAt?: string | null;
  endedAt: string | null;
  ip: string | null;
  userAgent: string | null;
  browser: string | null;
  os: string | null;
  device: string | null;
  screenSize: string | null;
  language: string | null;
  timeZone: string | null;
  appVersion: string | null;
  lastScreen: string | null;
  lastRoute?: string | null;
  events?: number;
  foregroundMs: number;
  backgroundMs: number;
  awayMs: number;
  views: number;
  actions: number;
}

export interface UsageEventItem {
  id: number;
  at: string;
  sessionId: string;
  userExternalId: string | null;
  userName: string;
  kind: UsageEventKind;
  screen: string | null;
  route: string | null;
  card: string | null;
  name: string;
  detail: string | null;
  durationMs: number | null;
  status: number | null;
}

export interface UsagePage<T> {
  items: T[];
  total: number;
}

export interface UsageLastSeen {
  userExternalId: string;
  lastSeenAt: string | null;
  lastScreen: string | null;
  lastIp: string | null;
  lastLoginAt: string | null;
  /** 0135: último uso por fora da tela (executor, MCP, skills, API) — não conta como acesso. */
  lastExternalAt?: string | null;
  lastExternalChannel?: ExternalChannel | string | null;
  /** O mais recente de todas as fontes (app, login, linha do tempo, plano, comentário, pedido ao executor, IA). */
  lastActivityAt?: string | null;
  lastActivitySource?: 'app' | 'login' | 'timeline' | 'plan' | 'note' | 'request' | 'ai' | string | null;
  /** Tela (app), card (linha do tempo/plano/comentário/pedido) ou ação (IA). */
  lastActivityDetail?: string | null;
}

const ACTIVITY_SOURCE: Record<string, string> = {
  app: 'no app',
  login: 'login',
  timeline: 'linha do tempo',
  plan: 'plano de execução',
  note: 'comentário no plano',
  request: 'pedido ao executor',
  ai: 'IA',
};

/** "linha do tempo · card 75349", "no app · Pull Request", "IA · base-solvace:ask". */
export function describeLastActivity(x: UsageLastSeen | null | undefined): string | null {
  if (!x?.lastActivitySource) return null;
  const what = ACTIVITY_SOURCE[x.lastActivitySource] ?? x.lastActivitySource;
  const detail = x.lastActivityDetail?.trim();
  if (!detail) return what;
  const isCard = ['timeline', 'plan', 'note', 'request'].includes(x.lastActivitySource) && /^\d+$/.test(detail);
  return `${what} · ${isCard ? 'card ' + detail : detail}`;
}

/** Data sem fuso vinda da auth (DateTime.Now no Cloud Run = UTC) passa a ser lida como UTC. */
export function asUtcIso(value: string | null | undefined): string | null {
  if (!value) return null;
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(value) ? value : value + 'Z';
}

// ---- uso por fora da tela (0135) ----

export type ExternalChannel = 'executor' | 'mcp' | 'skills' | 'api';

export const EXTERNAL_CHANNEL_LABEL: Record<string, string> = {
  executor: 'Executor',
  mcp: 'Claude (MCP)',
  skills: 'Skills',
  api: 'API / scripts',
};

export const EXTERNAL_CHANNEL_HINT: Record<string, string> = {
  executor: 'O executor da máquina buscando e rodando tarefas',
  mcp: 'O Claude Code conversando com o PRMake pelas ferramentas',
  skills: 'Scripts das skills chamando o PRMake',
  api: 'Chamadas com chave pessoal (scripts, integrações)',
};

export const KEY_KIND_LABEL: Record<string, string> = {
  executor: 'chave do executor',
  job: 'chave da tarefa',
  claude: 'login do Claude Code',
  personal: 'chave pessoal',
  case: 'especialista',
  base: 'pergunta da Base',
  session: 'chave da sessão',
  legacy: 'chave antiga',
};

export function channelLabel(c: string | null | undefined): string {
  return c ? EXTERNAL_CHANNEL_LABEL[c] ?? c : '—';
}

export interface ExternalChannelStat {
  channel: string;
  requests: number;
  errors: number;
  users?: number;
  avgMs?: number;
  lastAt: string | null;
}

export interface ExternalRow {
  id: number;
  hour: string;
  userExternalId?: string | null;
  userName?: string;
  channel: string;
  keyKind: string;
  area: string;
  requests: number;
  errors: number;
  totalMs: number;
  firstAt: string;
  lastAt: string;
  lastPath: string | null;
  lastStatus: number | null;
  lastUserAgent: string | null;
  lastIp: string | null;
}

export interface ExternalUserStat {
  userExternalId: string | null;
  userName: string;
  requests: number;
  errors: number;
  lastAt: string | null;
  lastArea: string | null;
  lastChannel: string | null;
  lastUserAgent: string | null;
  lastIp: string | null;
  channels: ExternalChannelStat[];
}

export interface ExternalSummary {
  kpis: { users: number; requests: number; errors: number; channels: number; activeNow: number };
  days: { day: string; requests: number; errors: number; users: number }[];
  channels: ExternalChannelStat[];
  users: ExternalUserStat[];
  areas: { channel: string; area: string; requests: number; errors: number; users: number; totalMs: number; lastAt: string }[];
  now: { userExternalId: string; channel: string; userName: string; area: string; requests: number; lastAt: string }[];
  recent: ExternalRow[];
}

export interface ExternalUserDetail {
  totals: { requests: number; errors: number };
  lastAt: string | null;
  channels: ExternalChannelStat[];
  recent: ExternalRow[];
}

export interface UsageUserDetail {
  logins?: UsageLoginItem[] | null;
  sessions?: UsageSessionItem[] | null;
  events?: UsageEventItem[] | null;
  /** 0135: uso por fora da tela nos últimos 30 dias. */
  external?: ExternalUserDetail | null;
  totals?: { sessions?: number; logins?: number; foregroundMs?: number; views?: number; actions?: number; errors?: number } | null;
}

// ---- rótulos e formatação ----

export const PRESENCE_LABEL: Record<PresenceState | 'offline', string> = {
  busy: 'Executando',
  active: 'Ativo',
  background: 'Em segundo plano',
  away: 'Ausente',
  offline: 'Offline',
};

/** Ordem do "mais ativo" quando o usuário tem várias abas. */
export const PRESENCE_RANK: Record<PresenceState, number> = { busy: 4, active: 3, background: 2, away: 1 };

export const EVENT_KIND_LABEL: Record<UsageEventKind, string> = {
  view: 'Tela',
  click: 'Clique',
  action: 'Ação',
  error: 'Erro',
  slow: 'Lenta',
  track: 'Marco',
  login: 'Login',
  logout: 'Logout',
};

export const LOGIN_REASON_LABEL: Record<string, string> = {
  ok: 'Sucesso',
  wrong_password: 'Senha incorreta',
  not_found: 'Usuário não encontrado',
  inactive: 'Usuário desativado',
  unconfirmed: 'E-mail não confirmado',
  error: 'Erro no servidor',
};

/** "1 h 12 min", "8 min", "40 s". */
export function formatDuration(ms: number | null | undefined): string {
  const total = Math.max(0, Math.round((ms ?? 0) / 1000));
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours} h ${rest} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} d ${hours % 24} h`;
}

/** "agora", "há 3 min", "há 2 h", "há 4 dias". */
export function formatAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const t = parseApiDate(iso);
  if (!t) return '—';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'há 1 dia' : `há ${d} dias`;
}

/**
 * Datas da API: `DateTimeOffset` vem com fuso; `DateTime` (auth, sem fuso) vem sem "Z" e é horário local do servidor —
 * tratado como local do navegador (mesmo comportamento das demais telas).
 */
export function parseApiDate(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
}

export function formatDateTime(iso: string | null | undefined): string {
  const t = parseApiDate(iso);
  if (t == null) return '—';
  return new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}
