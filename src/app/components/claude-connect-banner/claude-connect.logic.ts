/**
 * 0131 — aviso "Autorizar o Claude Code desta máquina": regras puras. O executor desta máquina (canal local, propósito
 * `claude`) responde `GET /local/claude/status` e começa a autorização em `POST /local/claude/connect`.
 */

export interface ClaudeLocalStatus {
  claudeFound: boolean;
  mcp: 'none' | 'header' | 'oauth' | string;
  connected: boolean;
  running?: boolean;
  step?: string | null;
  error?: string | null;
}

/** Executor que sabe autorizar o Claude Code pelo navegador. */
export const CLAUDE_CONNECT_FROM = '1.21.0';

export type ClaudeBannerView = 'hidden' | 'ask' | 'waiting' | 'done' | 'error';

/** Compara versões "a.b.c" (texto extra ignorado). */
export function agentAtLeast(version: string | null | undefined, min: string): boolean {
  if (!version) return false;
  const parse = (v: string) => v.split(/[^0-9]+/).filter(Boolean).slice(0, 3).map(Number);
  const a = parse(version), b = parse(min);
  for (let i = 0; i < 3; i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/** Precisa autorizar: Claude Code instalado e o MCP do PRMake ainda não está conectado pelo navegador. */
export function needsClaudeAuthorization(status: ClaudeLocalStatus | null | undefined): boolean {
  return !!status && status.claudeFound && !(status.mcp === 'oauth' && status.connected);
}

/**
 * O que o aviso mostra (antes de a pessoa clicar): escondido sem executor novo, sem Claude Code, já autorizado, dispensado
 * hoje ou com o aviso da chave antiga na tela (ele tem prioridade).
 */
export function claudeBannerView(input: {
  agentVersion: string | null | undefined;
  status: ClaudeLocalStatus | null | undefined;
  dismissedToday: boolean;
  legacyBannerVisible: boolean;
}): ClaudeBannerView {
  if (input.legacyBannerVisible || input.dismissedToday) return 'hidden';
  if (!agentAtLeast(input.agentVersion, CLAUDE_CONNECT_FROM)) return 'hidden';
  if (input.status?.running) return 'waiting';
  return needsClaudeAuthorization(input.status) ? 'ask' : 'hidden';
}

/** Andamento depois do clique em Autorizar (status lido a cada 2 s). */
export function connectProgress(status: ClaudeLocalStatus | null | undefined): 'waiting' | 'done' | 'error' {
  if (!status) return 'waiting';
  if (status.step === 'erro' || (!status.running && status.error)) return 'error';
  if (status.step === 'pronto' || (status.mcp === 'oauth' && status.connected && !status.running)) return 'done';
  return 'waiting';
}

/** Comandos para quem não tem o executor (Skills do Claude). `apiUrl` = environment.apiUrl (…/api/v1/). */
export function claudeMcpCommands(apiUrl: string): string[] {
  const origin = apiUrl.replace(/\/api\/v\d+\/?$/i, '').replace(/\/+$/, '');
  return [
    `claude mcp add --transport http --scope user prmake ${origin}/mcp --client-id prmake-claude-code --callback-port 47631`,
    'claude mcp login prmake',
  ];
}
