import { UserIntegrationConnection } from '../../services/user-integration.service';

/** 0108: como o GitHub foi conectado. */
export type GitHubMethod = 'oauth' | 'gh' | 'token';

export const GITHUB_PLUGIN = 'Github Configurations';

/** Parâmetros que o callback do OAuth põe na URL de volta (o código é concluído pela tela, com a api-key de quem está logado). */
export interface OAuthReturn {
  code: string | null;
  state: string | null;
  error: string | null;
}

const PARAMS = ['ghOauthCode', 'ghOauthState', 'ghOauthError'];

export function parseOAuthReturn(search: string): OAuthReturn | null {
  const q = new URLSearchParams(search);
  const code = q.get('ghOauthCode');
  const state = q.get('ghOauthState');
  const error = q.get('ghOauthError');
  if (!error && !(code && state)) return null;
  return { code, state, error };
}

/** URL sem os parâmetros do retorno do OAuth (para não reaplicar o código ao recarregar e não deixá-lo no histórico). */
export function withoutOAuthParams(pathname: string, search: string, hash = ''): string {
  const q = new URLSearchParams(search);
  PARAMS.forEach((p) => q.delete(p));
  const rest = q.toString();
  return `${pathname}${rest ? `?${rest}` : ''}${hash}`;
}

export function methodLabel(method: string | null | undefined): string {
  switch (method) {
    case 'oauth': return 'GitHub (web)';
    case 'gh': return 'GitHub desta máquina';
    default: return 'token';
  }
}

/** "Conectado como @login · via GitHub (web)" — token colado antes da 0108 não tem login (só "via token"). */
export function connectionLabel(configured: boolean, connection: UserIntegrationConnection | null | undefined): string {
  if (connection?.status === 'reconnect') return 'A conexão com o GitHub venceu — conecte de novo';
  if (!configured) return 'Não conectado';
  const who = connection?.account ? `Conectado como @${connection.account}` : 'Conectado';
  return `${who} · via ${methodLabel(connection?.method)}`;
}

/** Mensagem do erro devolvido pelo GitHub no retorno do OAuth. */
export function oauthErrorText(error: string): string {
  switch (error) {
    case 'access_denied': return 'Você cancelou a autorização no GitHub.';
    case 'state': return 'O link de autorização expirou — clique em "Conectar com GitHub" de novo.';
    default: return `O GitHub não concluiu a autorização (${error}).`;
  }
}
