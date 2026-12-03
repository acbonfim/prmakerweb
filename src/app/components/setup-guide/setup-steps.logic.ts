import { UserIntegration } from '../../services/user-integration.service';
import { AiRunnerInfo, aiRunnerSummary } from '../../services/ai-runner.service';
import { ExecutionDoctorCheck } from '../execution-plan/execution-queue.model';
import { isAiIntegration } from './setup-profile.logic';

/**
 * 0111: Primeiros passos só com o necessário — para começar bastam o token do Azure DevOps e o executor desta pessoa (um
 * comando instala Claude Code, skills e executor). GitHub (os três caminhos da 0108), IA (pelo executor sem chave, ou uma
 * chave), Teams e Meus acessos (0109) ficam "quando precisar", com o motivo — e a tela pede na hora do uso. Lógica pura.
 */

export const AZURE_PLUGIN = 'AzureDevOps Configurations';
export const GITHUB_PLUGIN_NAME = 'Github Configurations';
export const TEAMS_PLUGIN = 'Teams Configurations';
/** 0118: leitura dos erros dos módulos revamp no Sentry (opcional, token pessoal). */
export const SENTRY_PLUGIN = 'Sentry Configurations';
export const AI_CONFIGURATIONS = 'AI Configurations';

/** O que o doctor precisa confirmar para o executor contar como pronto (o resto vira aviso, não bloqueia começar). */
export const ESSENTIAL_CHECKS = ['Claude Code', 'Login do Claude Code', 'Skills do PRMake', 'api-key do usuário'];

/** Integração obrigatória para começar: o Azure DevOps — e alguma desconhecida que o admin marcou como obrigatória. */
export function isRequiredToStart(i: Pick<UserIntegration, 'description' | 'optional'>): boolean {
  if (i.description === AZURE_PLUGIN) return true;
  if (i.description === GITHUB_PLUGIN_NAME || i.description === TEAMS_PLUGIN || i.description === SENTRY_PLUGIN ||
      isAiIntegration(i.description)) return false;
  return !i.optional;
}

/** Erros do doctor que impedem o executor de trabalhar (Claude Code, login, skills, api-key). */
export function essentialErrors(doctor: readonly ExecutionDoctorCheck[] | null | undefined): ExecutionDoctorCheck[] {
  return (doctor ?? []).filter((c) => !c.ok && c.severity !== 'warning' && ESSENTIAL_CHECKS.includes(c.name));
}

export type LaterKey = 'github' | 'ai' | 'teams' | 'sentry' | 'accesses';

export interface LaterItem {
  key: LaterKey;
  title: string;
  icon: string;
  /** Para que serve e quando a tela pede. */
  why: string;
  done: boolean;
  /** Estado de hoje, em uma frase. */
  detail: string;
  /** Integração a abrir no "Configurar agora" (null = Meus acessos). */
  plugin: string | null;
}

/**
 * Itens "quando precisar" para o perfil: dev vê GitHub, IA, Teams e Meus acessos; Gestão só a IA. Integração que o admin
 * não cadastrou não aparece (GitHub/Teams); a IA aparece sempre (roda pelo executor mesmo sem plugin de chave).
 */
export function laterItems(list: readonly UserIntegration[], management: boolean, ai: AiRunnerInfo | null,
                           doctor: readonly ExecutionDoctorCheck[] | null | undefined): LaterItem[] {
  const find = (name: string) => list.find((i) => i.description === name);
  const items: LaterItem[] = [];
  const github = find(GITHUB_PLUGIN_NAME);
  if (!management && github) {
    const c = github.connection;
    items.push({
      key: 'github', title: 'GitHub', icon: 'merge', plugin: github.description, done: github.configured,
      why: 'Para abrir e acompanhar os PRs do card. Três caminhos: <b>Conectar com GitHub</b> (web), <b>usar o GitHub desta máquina</b> ' +
        '(o executor usa o <code>gh</code> já logado) ou <b>colar um token</b>. Se faltar quando você abrir um PR, a tela pede na hora.',
      detail: github.configured
        ? `Conectado${c?.account ? ` como @${c.account}` : ''}${c?.method === 'oauth' ? ' · via GitHub (web)' : c?.method === 'gh' ? ' · GitHub desta máquina' : ''}`
        : 'Quando for abrir o primeiro PR'
    });
  }
  const summary = aiRunnerSummary(ai);
  const aiPlugin = list.find((i) => i.description !== AI_CONFIGURATIONS && isAiIntegration(i.description) && !i.configured)
    ?? list.find((i) => isAiIntegration(i.description));
  items.push({
    key: 'ai', title: 'IA da tela', icon: 'auto_awesome', plugin: aiPlugin?.description ?? null, done: !!summary?.ready,
    why: 'Descrição do PR, Root Cause, resumos e assistente. Com o executor ligado, rodam pelo <b>Claude Code da sua máquina</b> — sem ' +
      'chave de API. Prefere uma chave sua (Claude ou Gemini)? Configure e escolha em <b>IA da tela</b>.',
    detail: summary?.text ?? 'Verificando…'
  });
  const teams = find(TEAMS_PLUGIN);
  if (!management && teams) {
    items.push({
      key: 'teams', title: 'Teams', icon: 'groups', plugin: teams.description, done: teams.configured,
      why: 'Para o botão <b>Pedir aprovação</b> do PR no grupo do Teams. Na primeira vez que você clicar, a tela abre o passo a passo.',
      detail: teams.configured ? 'Configurado' : 'Quando for pedir a primeira aprovação'
    });
  }
  const sentry = find(SENTRY_PLUGIN);
  if (sentry) {
    items.push({
      key: 'sentry', title: 'Sentry', icon: 'bug_report', plugin: sentry.description, done: sentry.configured,
      why: 'Para a análise e o especialista lerem os <b>erros dos módulos revamp</b> no Sentry (desde quando, quais clientes, onde no ' +
        'código) — só leitura, com o <b>seu token</b>. Sem ele, a análise segue pelas outras fontes.',
      detail: sentry.configured ? 'Configurado' : 'Quando quiser que a análise consulte o Sentry'
    });
  }
  if (!management) {
    const banks = (doctor ?? []).filter((c) => c.name.startsWith('Banco '));
    const ok = banks.filter((c) => c.ok);
    items.push({
      key: 'accesses', title: 'Meus acessos (bancos e ambientes)', icon: 'key', plugin: null, done: ok.length > 0,
      why: 'Senhas de banco (consultas da análise) e dos ambientes (validação com prints) — ficam <b>só na sua máquina</b>. Quando uma ' +
        'análise precisar, ela para em "Aguardando você" e indica cadastrar em <b>Meus acessos</b>.',
      detail: ok.length ? `Acessível: ${ok.map((c) => c.name.replace('Banco ', '')).join(', ')}` : 'Quando uma análise pedir'
    });
  }
  return items;
}
