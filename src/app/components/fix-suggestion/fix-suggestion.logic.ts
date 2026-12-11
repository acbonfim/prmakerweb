/**
 * 0134: correção sugerida pelo PRMake. Textos que vêm do executor podem começar com `[fix:<código>]` (problema que ele sabe
 * resolver); a tela tira o prefixo, mostra o texto simples e os botões do código. Lógica pura (testável sem Angular).
 */

export interface ParsedFix {
  code: string | null;
  text: string;
}

const FIX_TOKEN = /\[fix:([a-z0-9-]+)\]\s*/i;

/**
 * Separa o código de correção do texto. Vale no começo ou logo depois de um prefixo de contexto ("A coleta falhou: ",
 * "ERRO: ", "Último erro: "); o "ERRO:" grudado no código some do texto (ruído para a pessoa).
 */
export function parseFix(message: string | null | undefined): ParsedFix {
  const raw = `${message ?? ''}`;
  const m = FIX_TOKEN.exec(raw);
  if (!m) return { code: null, text: raw.trim() };
  let before = raw.slice(0, m.index);
  if (before.trim() && !/:\s*$/.test(before)) return { code: null, text: raw.trim() };
  before = before.replace(/ERRO:\s*$/i, '');
  const text = (before + raw.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
  return { code: m[1].toLowerCase(), text };
}

/** Só o texto (para onde a mensagem do executor aparece sem botões). */
export function stripFix(message: string | null | undefined): string {
  return parseFix(message).text;
}

export type FixButtonKind = 'fix' | 'retry' | 'open-keys' | 'open-setup';

export interface FixButton {
  label: string;
  kind: FixButtonKind;
  primary: boolean;
}

export interface FixEntry {
  title: string;
  buttons: FixButton[];
  hint?: string;
}

/** O que a tela oferece para cada problema conhecido (o executor faz a correção; a tela só mostra e acompanha). */
export const FIX_CATALOG: Readonly<Record<string, FixEntry>> = {
  'aws-cli-missing': {
    title: 'A CLI da AWS não está nesta máquina.',
    buttons: [{ label: 'Instalar a CLI da AWS', kind: 'fix', primary: true }],
    hint: 'O PRMake instala por você. Se o macOS pedir a sua senha, é para instalar o programa.',
  },
  'aws-cli-slow': {
    title: 'A CLI da AWS demorou a responder — a máquina pode estar ocupada.',
    buttons: [{ label: 'Tentar de novo', kind: 'retry', primary: true }],
  },
  'aws-sso-expired': {
    title: 'O seu login da AWS venceu.',
    buttons: [{ label: 'Entrar na AWS', kind: 'fix', primary: true }],
    hint: 'Abre o navegador para você entrar na AWS; depois é só tentar de novo.',
  },
  'aws-no-profile': {
    title: 'Esta máquina não tem acesso à conta AWS da Solvace.',
    buttons: [{ label: 'Configurar com SSO', kind: 'fix', primary: true }],
    hint: 'Se você ainda não tem acesso à conta, peça a quem administra a AWS.',
  },
  'claude-missing': {
    title: 'O Claude Code não está nesta máquina.',
    buttons: [{ label: 'Instalar o Claude Code', kind: 'fix', primary: true }],
  },
  'claude-login': {
    title: 'O Claude Code desta máquina está sem login.',
    buttons: [{ label: 'Entrar no Claude', kind: 'fix', primary: true }],
    hint: 'Abre o navegador para você entrar com a sua conta do Claude.',
  },
  'mcp-auth': {
    title: 'Falta autorizar o Claude Code desta máquina no PRMake.',
    buttons: [{ label: 'Autorizar o Claude Code', kind: 'fix', primary: true }],
    hint: 'Abre o PRMake no navegador para você clicar em Permitir.',
  },
  'gh-missing': {
    title: 'O GitHub CLI não está nesta máquina.',
    buttons: [{ label: 'Instalar o GitHub CLI', kind: 'fix', primary: true }],
  },
  'skills-missing': {
    title: 'As skills do PRMake não estão instaladas nesta máquina.',
    buttons: [{ label: 'Reinstalar as skills', kind: 'fix', primary: true }],
  },
  'repos-missing': {
    title: 'Esta máquina ainda não sabe onde estão os repositórios.',
    buttons: [{ label: 'Mapear repositórios', kind: 'fix', primary: true }],
  },
  'db-driver-missing': {
    title: 'Falta o componente de banco desta máquina.',
    buttons: [{ label: 'Instalar o componente de banco', kind: 'fix', primary: true }],
    hint: 'É o que as skills usam para consultar o SQL Server. Instala em menos de um minuto.',
  },
};

/** Entrada do catálogo (null = código desconhecido: só o texto). */
export function fixEntry(code: string | null | undefined): FixEntry | null {
  return code ? FIX_CATALOG[code] ?? null : null;
}

/** Botões que a tela mostra: "Tentar de novo" (retry) só existe se quem usa o componente souber repetir a ação. */
export function visibleButtons(entry: FixEntry | null, canRetry: boolean): FixButton[] {
  if (!entry) return [];
  return entry.buttons.filter((b) => b.kind !== 'retry' || canRetry);
}

/** Andamento de uma correção no executor (`GET /local/setup/fix/{code}`). */
export interface FixProgress {
  code?: string;
  running?: boolean;
  status?: string;
  message?: string | null;
}

export type FixPhase = 'idle' | 'running' | 'ok' | 'error' | 'needs-user' | 'elsewhere' | 'old-executor' | 'busy';

/** Fase da tela a partir do andamento do executor. */
export function fixPhase(p: FixProgress | null | undefined): FixPhase {
  if (!p) return 'running';
  if (p.running || p.status === 'running') return 'running';
  switch (p.status) {
    case 'ok': return 'ok';
    case 'needs-user': return 'needs-user';
    case 'error': return 'error';
    default: return 'running';
  }
}

/** Erro HTTP do canal local ao pedir a correção → fase e texto (409 = outra correção rodando; 404 = executor antigo). */
export function fixStartError(status: number): { phase: FixPhase; text: string } {
  if (status === 409) return { phase: 'busy', text: 'Já tem uma correção em andamento nesta máquina — espere ela terminar.' };
  if (status === 404) return { phase: 'old-executor', text: 'Atualize o executor desta máquina — ele se atualiza sozinho em instantes.' };
  return { phase: 'error', text: 'O executor desta máquina não respondeu.' };
}

/** A máquina que falhou é outra (o executor que responde aqui é de outro worker)? Sem ids, não dá para saber: false. */
export function isOtherMachine(failedWorkerId: string | null | undefined, localWorkerId: string | null | undefined): boolean {
  if (!failedWorkerId || !localWorkerId) return false;
  return failedWorkerId.toLowerCase() !== localWorkerId.toLowerCase();
}

/** Texto de "abra o PRMake na outra máquina". */
export function elsewhereText(machineName: string | null | undefined): string {
  return machineName
    ? `Abra o PRMake na máquina ${machineName} para corrigir.`
    : 'Abra o PRMake na máquina que deu o erro para corrigir.';
}
