/**
 * 0130 — Minhas chaves: tipos do contrato (auth `v2/keys`) e regras puras da tela.
 */

export type AccessKeyKind = 'session' | 'personal' | 'executor' | 'job' | 'claude' | string;
export type AccessKeyStatus = 'active' | 'expired' | 'revoked';

export interface AccessKeyDto {
  id: string;
  kind: AccessKeyKind;
  name: string | null;
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  lastUsedOrigin: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  status: AccessKeyStatus;
  machine: string | null;
  workerId: string | null;
  /** Só na lista do admin. */
  userName?: string | null;
  fullName?: string | null;
}

export interface AccessKeyScopeOption {
  id: string;
  label: string;
  description: string;
}

export interface AccessKeyOptions {
  scopes: AccessKeyScopeOption[];
  dayOptions: number[];
  defaultDays: number;
  maxDays: number;
}

export interface CreatedAccessKey {
  key: AccessKeyDto;
  token: string;
}

export interface LegacyUsage {
  kind: string;
  origin: string;
  lastSeenAt: string;
  count: number;
  userAgent: string | null;
  /** Só no painel do admin. */
  userName?: string | null;
  fullName?: string | null;
  firstSeenAt?: string | null;
  lastIp?: string | null;
}

export interface SecuritySettings {
  legacyKeysUntil: string | null;
  sessionKeyHours: number;
  personalKeyDefaultDays: number;
  personalKeyMaxDays: number;
  executorKeyDays: number;
  jobKeyMaxHours: number;
}

export type StatusFilter = AccessKeyStatus | 'all';

/** Situação pelo que o servidor manda; sem ela, calculada (revogada > vencida > ativa). */
export function keyStatus(k: Pick<AccessKeyDto, 'status' | 'revokedAt' | 'expiresAt'>, now: number): AccessKeyStatus {
  if (k.status === 'active' || k.status === 'expired' || k.status === 'revoked') return k.status;
  if (k.revokedAt) return 'revoked';
  if (k.expiresAt && Date.parse(k.expiresAt) <= now) return 'expired';
  return 'active';
}

export function filterKeys(keys: AccessKeyDto[], filter: StatusFilter, now: number): AccessKeyDto[] {
  const list = filter === 'all' ? keys : keys.filter((k) => keyStatus(k, now) === filter);
  // Ativas primeiro, depois as mais recentes.
  return [...list].sort((a, b) => {
    const sa = keyStatus(a, now) === 'active' ? 0 : 1;
    const sb = keyStatus(b, now) === 'active' ? 0 : 1;
    return sa - sb || Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

/** `svgIcon`: ícone SVG registrado (ex.: a marca do Claude) no lugar do ícone do Material. */
export interface KindInfo { label: string; icon: string; tone: string; svgIcon?: string; }

export function kindInfo(kind: AccessKeyKind): KindInfo {
  switch (kind) {
    case 'session': return { label: 'Navegador', icon: 'language', tone: 'blue' };
    case 'executor': return { label: 'Máquina (executor)', icon: 'dns', tone: 'teal' };
    case 'claude': return { label: 'Claude Code', icon: 'smart_toy', tone: 'accent', svgIcon: 'claude' };
    case 'personal': return { label: 'Criada por você', icon: 'vpn_key', tone: 'amber' };
    case 'job': return { label: 'Execução', icon: 'bolt', tone: 'gray' };
    default: return { label: 'Outra', icon: 'key', tone: 'gray' };
  }
}

const SCOPE_LABELS: Record<string, string> = {
  full: 'Tudo o que você faz na tela',
  skills: 'Skills e executor',
  read: 'Somente leitura',
  base: 'Base Solvace',
};

export function scopeLabel(scope: string, options?: AccessKeyScopeOption[]): string {
  return options?.find((o) => o.id === scope)?.label ?? SCOPE_LABELS[scope] ?? scope;
}

export const EXPIRING_SOON_MS = 7 * 24 * 60 * 60 * 1000;

/** Ativa e vence em menos de 7 dias (aviso na lista). */
export function expiresSoon(k: Pick<AccessKeyDto, 'status' | 'revokedAt' | 'expiresAt'>, now: number): boolean {
  return keyStatus(k, now) === 'active' && !!k.expiresAt && Date.parse(k.expiresAt) - now < EXPIRING_SOON_MS;
}

/** "Navegador — Chrome em 189.x" a partir da origem/IP do último uso. */
export function lastUseWhere(k: Pick<AccessKeyDto, 'lastUsedOrigin' | 'lastUsedIp'>): string {
  const origin = originLabel(k.lastUsedOrigin);
  return [origin, k.lastUsedIp].filter(Boolean).join(' · ');
}

export function originLabel(origin: string | null | undefined): string {
  switch ((origin ?? '').toLowerCase()) {
    case '': return '';
    case 'navegador': case 'browser': return 'Navegador';
    case 'skills': case 'skill': return 'Skills';
    case 'mcp': return 'Claude Code (MCP)';
    case 'executor': case 'agent': return 'Executor';
    case 'outro': case 'other': return 'Outro programa';
    default: return origin!;
  }
}

/** Rascunho do "Criar chave" → corpo do POST, ou o motivo de não poder criar. */
export interface KeyDraft { name: string; scopes: string[]; days: number | null; }

/** Validade em palavras: 365 → "1 ano", 180 → "6 meses", o resto em dias. */
export function dayLabel(days: number): string {
  if (days > 0 && days % 365 === 0) return days === 365 ? '1 ano' : `${days / 365} anos`;
  if (days === 180) return '6 meses';
  return days === 1 ? '1 dia' : `${days} dias`;
}

export function keyDraftError(d: KeyDraft, options: AccessKeyOptions | null): string | null {
  if (!d.name.trim()) return 'Dê um nome para lembrar onde a chave vai ser usada.';
  if (d.name.trim().length > 80) return 'Use um nome com até 80 caracteres.';
  if (!d.scopes.length) return 'Escolha ao menos uma permissão.';
  if (!d.days || d.days <= 0) return 'Escolha a validade.';
  if (options && d.days > options.maxDays) return `A validade máxima é de ${dayLabel(options.maxDays)}.`;
  return null;
}

/** "Tudo" já inclui as outras: marcar "full" deixa só ela; marcar outra tira o "full". */
export function toggleScope(current: string[], scope: string): string[] {
  if (current.includes(scope)) return current.filter((s) => s !== scope);
  if (scope === 'full') return ['full'];
  return [...current.filter((s) => s !== 'full'), scope];
}

/** Configurações de segurança: validação antes de salvar. */
export function settingsError(s: SecuritySettings): string | null {
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  if (!positive(s.sessionKeyHours)) return 'A validade da sessão precisa ser maior que zero.';
  if (!positive(s.personalKeyDefaultDays) || !positive(s.personalKeyMaxDays)) return 'As validades das chaves precisam ser maiores que zero.';
  if (s.personalKeyDefaultDays > s.personalKeyMaxDays) return 'A validade padrão não pode passar da máxima.';
  if (!positive(s.executorKeyDays)) return 'A validade da chave da máquina precisa ser maior que zero.';
  if (!positive(s.jobKeyMaxHours)) return 'A validade da chave de execução precisa ser maior que zero.';
  return null;
}

// ---------------------------------------------------------------- aviso de chave antiga

/** Dia local (AAAA-MM-DD) — o "não mostrar mais hoje" vale até a meia-noite. */
export function dayKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function legacyBannerDismissed(stored: string | null, now: number): boolean {
  return !!stored && stored === dayKey(now);
}

export const LEGACY_CHECK_EVERY_MS = 3 * 60 * 60 * 1000;

/**
 * Usos de chave antiga que pedem ação na máquina: o navegador troca a própria chave sozinho no próximo login/renovação,
 * então o uso dele não conta para o aviso.
 */
export function legacyMachineUsages(items: LegacyUsage[]): LegacyUsage[] {
  return items.filter((u) => !['navegador', 'browser'].includes((u.origin ?? '').toLowerCase()));
}

/** Versão do executor que troca a chave antiga sozinho (credencial, skills e Claude Code). */
export const EXECUTOR_MIGRATES_FROM = '1.20.0';

/** Compara versões "a.b.c" (texto extra ignorado). */
export function versionAtLeast(version: string | null | undefined, min: string): boolean {
  const parse = (v: string) => v.split(/[^0-9]+/).filter(Boolean).slice(0, 3).map(Number);
  if (!version) return false;
  const a = parse(version), b = parse(min);
  for (let i = 0; i < 3; i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

export interface BannerWorker { status: string; online: boolean; agentVersion?: string | null; }

/**
 * O que o aviso de chave antiga mostra — sem pedir comando a quem tem executor (ele troca tudo sozinho):
 * - `hidden`: nada pendente, ou a máquina já está com o executor que troca a chave (o uso antigo para sozinho);
 * - `updating`: executor ligado mas antigo — ele se atualiza sozinho em instantes;
 * - `offline`: tem executor, mas desligado — basta ligar a máquina com o PRMake;
 * - `install`: sem executor — aí sim, instalar (tela de Skills);
 * - `script`: a máquina está em dia, mas um script/integração da pessoa usa a chave antiga — criar uma nova em Minhas chaves.
 */
export type LegacyBannerState = 'hidden' | 'updating' | 'offline' | 'install' | 'script';

const MACHINE_ORIGINS = ['executor', 'skills', 'mcp'];

export function legacyBannerState(usages: LegacyUsage[], workers: BannerWorker[]): LegacyBannerState {
  const pending = legacyMachineUsages(usages);
  if (!pending.length) return 'hidden';
  const machine = pending.some((u) => MACHINE_ORIGINS.includes((u.origin ?? '').toLowerCase()));
  const others = pending.some((u) => !MACHINE_ORIGINS.includes((u.origin ?? '').toLowerCase()));
  const alive = workers.filter((w) => w.status !== 'revoked');
  const current = alive.some((w) => w.online && versionAtLeast(w.agentVersion, EXECUTOR_MIGRATES_FROM));
  if (machine && !current) {
    if (!alive.length) return 'install';
    return alive.some((w) => w.online) ? 'updating' : 'offline';
  }
  return others ? 'script' : 'hidden';
}
