/**
 * 0131 — tela de consentimento do Claude Code (OAuth do MCP do PRMake): regras puras (testáveis sem Angular).
 * Contrato: `GET api/v1/OAuth/consent?req=` → {@link ConsentInfo}; `POST api/v1/OAuth/consent {req, approve, scopes}` →
 * `{redirectUrl}`.
 */

export interface ConsentInfo {
  clientName: string;
  redirectHost: string;
  scopes: string[];
  expiresAt: string;
}

export type ConsentPhase = 'loading' | 'ask' | 'sending' | 'approved' | 'denied' | 'expired' | 'error';

export const KNOWN_SCOPES = ['full', 'skills', 'read', 'base'];

/** Permissões iniciais: as pedidas (só as conhecidas; "full" engole as outras) ou "Skills e executor". */
export function defaultConsentScopes(requested: string[] | null | undefined): string[] {
  const known = (requested ?? []).map((s) => (s ?? '').trim().toLowerCase()).filter((s) => KNOWN_SCOPES.includes(s));
  const unique = [...new Set(known)];
  if (unique.includes('full')) return ['full'];
  return unique.length ? unique : ['skills'];
}

/** Pedido inválido/vencido (400/404/410) → "expirou"; o resto é erro genérico. */
export function consentErrorPhase(status: number | null | undefined): ConsentPhase {
  return status === 400 || status === 404 || status === 410 ? 'expired' : 'error';
}

/** Só redireciona para o retorno local do Claude Code (loopback) — nunca para outro site. */
export function isLoopbackRedirect(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');
  } catch {
    return false;
  }
}

/** `req` da URL atual (a página pode ter voltado do login com ela na query). */
export function readConsentRequest(search: string): string | null {
  const v = new URLSearchParams(search).get('req');
  return v && v.trim() ? v.trim() : null;
}
