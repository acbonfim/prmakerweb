/**
 * 0130 — chave da sessão (x-api-key do navegador) e regras puras ligadas a ela.
 *
 * A chave nova é um JWT com `kid` no cabeçalho, `jti` (id no registro de chaves) e `exp` (12 h por padrão). A antiga
 * (sem `kid`) nunca expirava — o `exp` dela já nascia no passado e não serve para nada aqui.
 */

export interface JwtParts {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
}

/** Cabeçalho e corpo de um JWT (sem conferir assinatura); null se não for um JWT legível. */
export function decodeJwt(token: string | null | undefined): JwtParts | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    return { header: JSON.parse(b64UrlDecode(parts[0])), payload: JSON.parse(b64UrlDecode(parts[1])) };
  } catch {
    return null;
  }
}

function b64UrlDecode(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Chave do formato novo (com `kid`): tem validade e id no registro. */
export function isRegisteredKey(token: string | null | undefined): boolean {
  const jwt = decodeJwt(token);
  return !!jwt && typeof jwt.header['kid'] === 'string' && (jwt.header['kid'] as string).length > 0;
}

/** Id (jti) da chave do formato novo — o que "Revogar todas as outras" mantém. Null para a antiga. */
export function keyIdOf(token: string | null | undefined): string | null {
  if (!isRegisteredKey(token)) return null;
  const jti = decodeJwt(token)!.payload['jti'];
  return typeof jti === 'string' && jti ? jti : null;
}

/** Validade (ms desde a época) da chave do formato novo; null para a antiga ou sem `exp`. */
export function keyExpiresAt(token: string | null | undefined): number | null {
  if (!isRegisteredKey(token)) return null;
  const exp = decodeJwt(token)!.payload['exp'];
  return typeof exp === 'number' ? exp * 1000 : null;
}

/** Faltando menos de 30 min (ou já vencida), a sessão renova antes de seguir. A chave antiga nunca pede renovação. */
export const SESSION_KEY_RENEW_BEFORE_MS = 30 * 60 * 1000;

export function sessionKeyNeedsRenewal(token: string | null | undefined, now: number,
                                       before = SESSION_KEY_RENEW_BEFORE_MS): boolean {
  const exp = keyExpiresAt(token);
  return exp !== null && exp - now < before;
}

/** Motivos que a API devolve no 401 (contrato 0130). */
export type ApiKeyRejection = 'missing' | 'invalid' | 'expired' | 'revoked' | 'legacy_disabled' | 'unavailable';

const SESSION_ENDED: ReadonlySet<string> = new Set(['missing', 'invalid', 'expired', 'revoked', 'legacy_disabled']);

/** Lê o `{error}` do corpo de um 401 (objeto ou texto JSON). */
export function apiKeyRejectionOf(status: number, body: unknown): ApiKeyRejection | null {
  if (status !== 401) return null;
  let parsed: any = body;
  if (typeof body === 'string') {
    try { parsed = JSON.parse(body); } catch { return null; }
  }
  const error = parsed && typeof parsed === 'object' ? parsed.error : null;
  if (error === 'unavailable' || (typeof error === 'string' && SESSION_ENDED.has(error))) return error as ApiKeyRejection;
  return null;
}

/** 401 que encerra a sessão (volta ao login) × indisponível (mantém a sessão e só avisa). */
export function rejectionEndsSession(r: ApiKeyRejection | null): boolean {
  return r !== null && r !== 'unavailable';
}

/** Texto para a pessoa na tela de login, por motivo (sem jargão). */
export function sessionEndedMessage(r: ApiKeyRejection | null | string): string {
  switch (r) {
    case 'legacy_disabled':
      return 'O acesso antigo deste navegador foi desativado. Entre de novo para continuar.';
    case 'revoked':
      return 'Esta sessão foi encerrada (o acesso foi revogado). Entre de novo para continuar.';
    default:
      return 'Sua sessão terminou. Entre de novo para continuar.';
  }
}

// ---------------------------------------------------------------- "Lembrar login" (só o usuário)

/** O que fica guardado no "Lembrar login": só o nome de usuário. */
export interface RememberedLogin {
  username: string;
}

/**
 * Normaliza o que estava guardado. Versões antigas guardavam `{username, password}`: `rewrite` = true manda regravar
 * sem a senha. Qualquer coisa ilegível vira null (e é apagada).
 */
export function sanitizeRememberedLogin(stored: unknown): { value: RememberedLogin | null; rewrite: boolean } {
  if (!stored || typeof stored !== 'object') return { value: null, rewrite: stored !== null && stored !== undefined && stored !== '' };
  const obj = stored as Record<string, unknown>;
  const username = typeof obj['username'] === 'string' ? (obj['username'] as string).trim() : '';
  if (!username) return { value: null, rewrite: true };
  const rewrite = Object.keys(obj).some((k) => k !== 'username');
  return { value: { username }, rewrite };
}

/**
 * 0131: para onde o login volta — só telas internas (`/auth/...`), o "Permitir" do Claude Code (`/oauth/consent?...`) e
 * (0132) o "Permitir" da máquina (`/maquina/conectar?code=...`).
 * Qualquer outra coisa (inclusive URL de outro site) = null (vai para o painel).
 */
export function loginReturnUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith('/') || url.startsWith('//')) return null;
  if (url.startsWith('/auth/') || url.startsWith('/oauth/consent') || url.startsWith('/maquina/conectar')) return url;
  return null;
}

/** 0131/0132: telas de "Permitir" (Claude Code, máquina) — nada abre por cima delas (oferta de biometria, guia). */
export function isPermitPage(url: string | null | undefined): boolean {
  return !!url && (url.startsWith('/oauth/') || url.startsWith('/maquina/'));
}
