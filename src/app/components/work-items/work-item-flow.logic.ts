import { FlowDefinition, FlowStage } from '../../services/governance/flows-governance.model';
import { WorkTask } from './work-item.model';

/** 0113: como cada etapa do fluxo conhecido está no plano do item. `absent` = o plano não tem essa etapa. */
export type FlowStageState = 'done' | 'current' | 'todo' | 'absent';

export interface FlowStageView {
  stage: FlowStage;
  state: FlowStageState;
  /** Sub-tarefas do item que são esta etapa (`chamado-*` casa `chamado-restaurar-rnc`). */
  tasks: WorkTask[];
}

export interface FlowProgress {
  stages: FlowStageView[];
  /** Etapa onde o caso está (a primeira em andamento/espera/falha; sem nenhuma, a primeira por fazer). */
  current: FlowStageView | null;
  /** Sub-tarefas do plano fora do fluxo (as pedidas na conversa — `pedido-*` — não contam: são o desvio de propósito). */
  outside: WorkTask[];
}

const DONE: ReadonlySet<string> = new Set(['completed', 'skipped', 'cancelled', 'reverted']);
const ACTIVE: ReadonlySet<string> = new Set(['running', 'waiting', 'failed']);

/** A chave da etapa do plano casa a chave da etapa do fluxo (igual, ou prefixo quando o fluxo termina em `*`). */
export function stageMatches(stageKey: string, stepKey: string | null | undefined): boolean {
  if (!stepKey) return false;
  const k = stepKey.trim().toLowerCase();
  const s = stageKey.trim().toLowerCase();
  return s.endsWith('*') ? k.startsWith(s.slice(0, -1)) : k === s;
}

/** Onde o item está no fluxo: estado de cada etapa pelas sub-tarefas espelho (com `stepKey`). */
export function flowProgress(flow: Pick<FlowDefinition, 'stages'>, tasks: readonly WorkTask[]): FlowProgress {
  const mirrored = tasks.filter((t) => !!t.stepKey);
  const used = new Set<WorkTask>();
  const stages = flow.stages.map((stage): FlowStageView => {
    const mine = mirrored.filter((t) => !used.has(t) && stageMatches(stage.key, t.stepKey));
    mine.forEach((t) => used.add(t));
    // Etapa refeita/pulada e substituída: vale a que ainda conta (não cancelada), se houver.
    const live = mine.filter((t) => t.status !== 'cancelled');
    const pool = live.length ? live : mine;
    let state: FlowStageState = 'absent';
    if (pool.length) {
      if (pool.some((t) => ACTIVE.has(t.status))) state = 'current';
      else if (pool.every((t) => DONE.has(t.status))) state = 'done';
      else state = 'todo';
    }
    return { stage, state, tasks: mine };
  });
  const current = stages.find((s) => s.state === 'current') ?? stages.find((s) => s.state === 'todo') ?? null;
  const outside = mirrored.filter((t) => !used.has(t) && !(t.stepKey ?? '').startsWith('pedido-'));
  return { stages, current, outside };
}

/** Texto curto do estado para o tooltip. */
export function flowStateLabel(state: FlowStageState): string {
  switch (state) {
    case 'done': return 'feita';
    case 'current': return 'agora';
    case 'todo': return 'a fazer';
    default: return 'não está no plano';
  }
}
