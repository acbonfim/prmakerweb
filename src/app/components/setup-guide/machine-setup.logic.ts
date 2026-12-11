import { parseFix } from '../fix-suggestion/fix-suggestion.logic';
/**
 * 0132 — instalação por cliques: regras puras (testáveis sem Angular).
 * - A linha de instalação é igual para todo mundo (sem chave nem código): ela baixa o executor e abre o navegador no
 *   "Permitir" da máquina (`/maquina/conectar`).
 * - Depois de conectado, o executor desta máquina (1.22+) prepara o resto e conta o andamento pelo canal local
 *   (`GET /local/setup/status`, `POST /local/setup/run {step?}`).
 */

export type InstallOs = 'mac' | 'linux' | 'windows';

/** Executor que prepara a máquina pela tela (lista ao vivo). */
export const MACHINE_SETUP_FROM = '1.22.0';

/** Sistema do navegador (a aba que já vem escolhida). */
export function detectOs(userAgent: string | null | undefined): InstallOs {
  const ua = userAgent ?? '';
  if (/windows|win32|win64/i.test(ua)) return 'windows';
  if (/macintosh|mac os x|iphone|ipad/i.test(ua)) return 'mac';
  if (/linux|x11|cros/i.test(ua)) return 'linux';
  return 'mac';
}

/** Origem da API (`environment.apiUrl` sem o `/api/v1/`). */
export function apiOrigin(apiUrl: string): string {
  return apiUrl.replace(/\/api\/v\d+\/?$/i, '').replace(/\/+$/, '');
}

/** A linha de instalação do sistema (a mesma para todo mundo). */
export function installCommand(os: InstallOs, apiUrl: string): string {
  const origin = apiOrigin(apiUrl);
  return os === 'windows' ? `irm ${origin}/install.ps1 | iex` : `curl -fsSL ${origin}/install.sh | bash`;
}

/** Onde colar a linha. */
export function installWhere(os: InstallOs): string {
  return os === 'windows' ? 'Cole no PowerShell (não precisa ser administrador).' : 'Cole no Terminal.';
}

export type SetupStepState = 'ok' | 'pending' | 'running' | 'needs-user' | 'error';

export interface SetupLocalStep {
  id: string;
  label: string;
  status: SetupStepState | string;
  message?: string | null;
  action?: string | null;
  /** 0134: passo opcional (ex.: CLI da AWS) — não impede a máquina pronta nem entra no "N de M". */
  optional?: boolean;
  /** 0134: código de correção que veio no texto (`[fix:…]`), já tirado da mensagem. */
  fix?: string | null;
}

export interface SetupLocalStatus {
  running: boolean;
  steps: SetupLocalStep[];
}

/** Botão de um passo: o que mostra e qual passo pede ao executor (`POST /local/setup/run {step}`). */
export interface SetupStepButton {
  label: string;
  step: string;
  icon: string;
  primary: boolean;
}

/** Botão do passo pela ação que o executor indica; erro = "Tentar de novo"; o resto não tem botão. */
export function stepButton(step: SetupLocalStep): SetupStepButton | null {
  if (step.status === 'running' || step.status === 'ok') return null;
  switch (step.action) {
    case 'claude-login': return { label: 'Entrar no Claude', step: 'claude-login', icon: 'login', primary: true };
    case 'claude-connect': return { label: 'Autorizar o Claude Code', step: 'mcp', icon: 'verified_user', primary: true };
    case 'xcode-clt': return { label: 'Instalar ferramentas da Apple', step: 'deps', icon: 'build', primary: true };
  }
  if (step.status === 'error') return { label: 'Tentar de novo', step: step.id, icon: 'refresh', primary: false };
  return null;
}

/** Etiqueta e tom do estado de um passo. */
export function stepChip(status: string): { label: string; tone: 'ok' | 'run' | 'user' | 'err' | 'todo'; icon: string } {
  switch (status) {
    case 'ok': return { label: 'Pronto', tone: 'ok', icon: 'check_circle' };
    case 'running': return { label: 'Fazendo…', tone: 'run', icon: 'autorenew' };
    case 'needs-user': return { label: 'Precisa de você', tone: 'user', icon: 'touch_app' };
    case 'error': return { label: 'Erro', tone: 'err', icon: 'error' };
    default: return { label: 'A fazer', tone: 'todo', icon: 'radio_button_unchecked' };
  }
}

/** Algo em andamento (o executor ou um passo). */
export function setupRunning(status: SetupLocalStatus | null | undefined): boolean {
  return !!status && (status.running || status.steps.some((s) => s.status === 'running'));
}

/** "Preparar tudo": há passo automático por fazer (sem ação da pessoa) e nada rodando. */
export function canPrepareAll(status: SetupLocalStatus | null | undefined): boolean {
  if (!status || setupRunning(status)) return false;
  return status.steps.some((s) => s.status === 'pending' && !s.action && !s.optional);
}

/** Tudo pronto na máquina. */
export function setupDone(status: SetupLocalStatus | null | undefined): boolean {
  // 0134: passo opcional não impede a máquina pronta.
  const required = (status?.steps ?? []).filter((s) => !s.optional);
  return !!status && required.length > 0 && required.every((s) => s.status === 'ok');
}

/** Intervalo da leitura do andamento: rápido enquanto algo roda. */
export function setupPollMs(status: SetupLocalStatus | null | undefined): number {
  return setupRunning(status) ? 2000 : 10_000;
}

/** Compara versões "a.b.c" (texto extra ignorado). */
export function versionAtLeast(version: string | null | undefined, min: string): boolean {
  if (!version) return false;
  const parse = (v: string) => v.split(/[^0-9]+/).filter(Boolean).slice(0, 3).map(Number);
  const a = parse(version), b = parse(min);
  for (let i = 0; i < 3; i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/** Normaliza o que o executor manda (campos ausentes, lista vazia). */
export function normalizeSetupStatus(raw: unknown): SetupLocalStatus {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const steps = Array.isArray(o['steps']) ? (o['steps'] as unknown[]) : [];
  return {
    running: !!o['running'],
    steps: steps
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as any).id === 'string')
      .map((s) => ({
        id: String(s['id']),
        label: typeof s['label'] === 'string' && s['label'] ? String(s['label']) : String(s['id']),
        status: typeof s['status'] === 'string' ? String(s['status']) : 'pending',
        // 0134: o "[fix:…]" do executor nunca aparece para a pessoa — vira o código do passo.
        message: typeof s['message'] === 'string' ? parseFix(String(s['message'])).text || null : null,
        fix: typeof s['message'] === 'string' ? parseFix(String(s['message'])).code : null,
        action: typeof s['action'] === 'string' && s['action'] ? String(s['action']) : null,
        optional: s['optional'] === true,
      })),
  };
}

/** 0132: o que o aviso global "Preparando esta máquina" mostra (fora de Primeiros passos). */
export type SetupBannerView =
  | { kind: 'hidden' }
  | { kind: 'running'; current: string; done: number; total: number }
  | { kind: 'needs-user'; step: SetupLocalStep; button: SetupStepButton; done: number; total: number }
  | { kind: 'error'; step: SetupLocalStep; button: SetupStepButton | null };

/**
 * Rodando → etapa atual e quantas prontas; parado com etapa da pessoa → a primeira e o botão dela; erro → a mensagem e
 * "Tentar de novo"; tudo pronto ou sem executor 1.22+ → nada. "Agora não" só esconde o que pede a pessoa (o andamento sempre aparece).
 */
export function setupBannerView(status: SetupLocalStatus | null | undefined, dismissedToday: boolean): SetupBannerView {
  if (!status || !status.steps.length || setupDone(status)) return { kind: 'hidden' };
  const required = status.steps.filter((s) => !s.optional);
  const total = required.length;
  const done = required.filter((s) => s.status === 'ok').length;
  if (setupRunning(status)) {
    const current = status.steps.find((s) => s.status === 'running')?.label ?? 'preparando';
    return { kind: 'running', current, done, total };
  }
  if (dismissedToday) return { kind: 'hidden' };
  const error = required.find((s) => s.status === 'error');
  if (error) return { kind: 'error', step: error, button: stepButton(error) };
  const user = required.find((s) => s.status === 'needs-user' && stepButton(s));
  if (user) return { kind: 'needs-user', step: user, button: stepButton(user)!, done, total };
  return { kind: 'hidden' };
}
