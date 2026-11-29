import { HttpErrorResponse } from '@angular/common/http';

/**
 * 0111: "configurar agora" na hora do uso — lógica pura (sem Angular além do tipo do erro). Uma ação que precisa de uma
 * integração que falta (403 PERSONAL_INTEGRATION_REQUIRED) ou da IA pelo executor indisponível (409 AI_EXECUTOR_*) vira
 * uma oferta: o passo a passo daquela integração (ou ligar o executor) e, depois de salvar, a ação continua sozinha.
 */

export const PERSONAL_INTEGRATION_REQUIRED = 'PERSONAL_INTEGRATION_REQUIRED';
export const AI_EXECUTOR_PREFIX = 'AI_EXECUTOR_';

export type ConfigureNeed =
  | { kind: 'integration'; plugins: string[] }
  | { kind: 'ai-executor'; code: string; message: string };

export function configureNeed(err: unknown): ConfigureNeed | null {
  if (!(err instanceof HttpErrorResponse)) return null;
  const code = `${err.error?.code ?? ''}`;
  if (err.status === 403 && code === PERSONAL_INTEGRATION_REQUIRED) {
    const plugins = Array.isArray(err.error?.plugins) ? err.error.plugins.map((p: unknown) => `${p}`).filter(Boolean) : [];
    return { kind: 'integration', plugins };
  }
  if (err.status === 409 && code.startsWith(AI_EXECUTOR_PREFIX)) {
    return { kind: 'ai-executor', code, message: `${err.error?.error ?? 'A IA pelo executor não está disponível agora.'}` };
  }
  return null;
}

/** Só ações (POST/PUT/PATCH/DELETE) viram oferta com diálogo; leituras ao abrir uma tela continuam com o aviso discreto. */
export function offersDialog(method: string): boolean {
  const m = (method ?? '').toUpperCase();
  return m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS';
}

/** Integração de IA (configuração da IA ou a chave de um provedor). */
export function isAiPlugin(description: string | null | undefined): boolean {
  const name = `${description ?? ''}`.trim().toLowerCase();
  return name === 'ai configurations' || /^(claude|gemini|openai|copilot|anthropic)\b/.test(name);
}

/** O que a pessoa estava fazendo, em palavras (para o aviso "para X, configure Y"). */
export function actionText(url: string, plugins: readonly string[]): string {
  const u = (url ?? '').toLowerCase();
  if (u.includes('teams/approval')) return 'pedir a aprovação no Teams';
  if (u.includes('/ai/generate')) return 'gerar o texto com IA';
  const p = plugins.map((x) => x.toLowerCase());
  if (p.some((x) => x.startsWith('github'))) return 'abrir e acompanhar os PRs no GitHub';
  if (p.some((x) => x.startsWith('teams'))) return 'pedir a aprovação no Teams';
  if (p.some((x) => x.startsWith('azuredevops'))) return 'ler e mover o card no Azure DevOps';
  if (p.some((x) => isAiPlugin(x))) return 'usar a IA da tela';
  return 'continuar';
}

/** Chave da oferta (rajadas da mesma falta compartilham um diálogo). */
export function needKey(need: ConfigureNeed): string {
  return need.kind === 'integration' ? `i:${[...need.plugins].sort().join('|')}` : 'ai-executor';
}

/** Depois de recusar, não oferece de novo por um tempo (a ação segue mostrando o erro de sempre). */
export const DISMISS_MS = 60_000;

export function recentlyDismissed(dismissedAt: number | undefined, now: number): boolean {
  return dismissedAt != null && now - dismissedAt < DISMISS_MS;
}
