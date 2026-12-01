/**
 * 0113: fluxos conhecidos (Bug, US, RCA) na Governança — `GET/PUT api/v1/Governance/flows`. O padrão vem do código do
 * PRMake; o ajuste fica no banco, com histórico, e vale sem deploy (as skills e o especialista leem o fluxo vigente).
 */
export type FlowType = 'bug' | 'us' | 'rca';
export type FlowStageKind = 'task' | 'code' | 'pr' | 'ticket' | 'validation' | 'question';
/** Quem faz a etapa: o Claude, a pessoa ou o PRMake sozinho (`auto`). */
export type FlowExecutor = 'claude' | 'user' | 'auto';

export interface FlowStage {
  /** Chave da etapa do plano (pode ter `*`, ex.: `chamado-*`). */
  key: string;
  title: string;
  kind: FlowStageKind;
  executor: FlowExecutor;
  /** "Sai quando": o que destrava/conclui a etapa. */
  unblock: string | null;
  /** Estado no DevOps que a etapa deixa (ex.: Dev Test in QA). */
  devopsState: string | null;
  optional: boolean;
  notes: string | null;
}

/** Desvio conhecido: quando sai do normal, o que fazer. */
export interface FlowDetour {
  when: string;
  then: string;
}

export interface FlowDefinition {
  key: string;
  type: FlowType;
  title: string;
  /** Quando o fluxo vale. */
  when: string;
  /** Sinais que indicam o fluxo (classificação, `[RCA] no título`...). */
  signals: string[];
  stages: FlowStage[];
  detours: FlowDetour[];
  /** Como o fluxo fecha (estado final no DevOps). */
  closing: string | null;
}

export interface FlowView extends FlowDefinition {
  source: 'default' | 'custom';
  customized: boolean;
  status: 'active' | 'disabled';
  revision: number | null;
  updatedAt: string | null;
  updatedBy: string | null;
  reason: string | null;
}

export interface FlowRevision {
  revision: number;
  at: string;
  by: string;
  reason: string | null;
  origin: 'screen' | 'specialist';
  status: 'active' | 'disabled';
}

export interface FlowDetail extends FlowView {
  history: FlowRevision[];
  default: FlowDefinition | null;
}

export interface FlowSaveBody {
  flow: FlowDefinition;
  reason: string | null;
  expectedRevision: number | null;
}
