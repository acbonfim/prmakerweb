/**
 * 0112: contrato com a API das skills e ações inteligentes na Governança (`api/v1/Governance/skills…`,
 * `Governance/smart-actions…`, `Governance/tools…`, `Governance/config-history`). Fonte da verdade:
 * `GovernanceSkillsController`, `GovernanceSmartActionsController` e `SmartActionsService` no backend.
 */

export type SkillOverrideMode = 'replace' | 'append' | 'add';
export type SkillOverrideStatus = 'active' | 'disabled';
export type SkillOverrideOrigin = 'screen' | 'specialist';

/** Uma skill na versão vigente (deploy + ajustes da governança). */
export interface SkillSummary {
  name: string;
  description: string;
  /** Versão vigente (a que todo mundo instala). */
  version: string;
  /** Versão do deploy (sem ajustes). */
  baseVersion: string;
  /** Quantos ajustes ativos. */
  overrides: number;
  changedAt: string | null;
  changedBy: string | null;
  /** Ajustes cuja seção não existe mais no deploy (viraram orientação no fim do arquivo). */
  missing: number;
  fileCount: number;
  size: number;
  /** Arquivos `.md` da skill (o primeiro é a `SKILL.md`). */
  files: string[];
}

/** Seção do texto vigente (`line` = linha do título, 1 = primeira). */
export interface SkillSection {
  heading: string;
  level: number;
  line: number;
  /** Regras que valem sempre / governança / padrões — ficam em destaque. */
  main: boolean;
  /** Seção que não existe no deploy (orientação nova da governança). */
  fromGovernance: boolean;
  size: number;
}

export interface SkillOverrideRevision {
  revision: number;
  mode: SkillOverrideMode;
  text: string;
  status: SkillOverrideStatus;
  skills: string[];
  reason: string | null;
  origin: SkillOverrideOrigin;
  by: string;
  at: string;
}

/** Ajuste de skill (código `A<n>`) com o histórico de revisões (a mais nova primeiro). */
export interface SkillOverride {
  id: number;
  code: string;
  skills: string[];
  file: string;
  heading: string;
  mode: SkillOverrideMode;
  text: string;
  status: SkillOverrideStatus;
  revision: number;
  reason: string | null;
  origin: SkillOverrideOrigin;
  createdAt: string;
  createdBy: string;
  updatedAt: string | null;
  updatedBy: string | null;
  history: SkillOverrideRevision[];
}

/** Um arquivo `.md` da skill: texto vigente, do deploy, seções e os ajustes dele. */
export interface SkillDetail {
  skill: string;
  description: string;
  version: string;
  baseVersion: string;
  file: string;
  files: string[];
  effective: string;
  base: string;
  sections: SkillSection[];
  overrides: SkillOverride[];
  /** Ids dos ajustes cuja seção sumiu num deploy. */
  missing: number[];
}

export interface SkillOverrideInput {
  id?: number | null;
  skills: string[];
  file: string;
  heading: string;
  mode: SkillOverrideMode;
  text: string;
  reason?: string;
  expectedRevision?: number | null;
}

export interface SkillPreview {
  skill: string;
  file: string;
  heading: string;
  before: string | null;
  after: string | null;
}

export interface SkillSaveResult {
  override: SkillOverride;
  version: string | null;
}

// ── Ações inteligentes ─────────────────────────────────────────────────────────────────────────

export type SmartPointKind = 'setting' | 'section' | 'orientation' | 'tool' | 'kind' | 'ref';

export interface SettingVariable {
  name: string;
  description: string;
  example?: string | null;
}

/** Resumo do ajuste de skill que um ponto usa (seção/orientação). */
export interface SmartPointOverride {
  id: number;
  mode: SkillOverrideMode;
  status: SkillOverrideStatus;
  revision: number;
  updatedAt: string | null;
  updatedBy: string | null;
  reason: string | null;
}

/**
 * Ponto de configuração de uma ação. Os campos dependem do `kind`; textos grandes (`value`, `default`, `base`, `json`)
 * só vêm no `GET smart-actions/{key}`.
 */
export interface SmartPoint {
  id: string;
  kind: SmartPointKind;
  label: string;
  help: string | null;
  customized: boolean;
  // setting
  plugin?: string;
  key?: string;
  missing?: boolean;
  type?: string | null;
  value?: string | null;
  exists?: boolean;
  default?: string | null;
  variables?: SettingVariable[] | null;
  settingLabel?: string | null;
  settingHelp?: string | null;
  readBy?: string | null;
  // section / ref / orientation
  skill?: string;
  file?: string;
  heading?: string;
  override?: SmartPointOverride | null;
  base?: string | null;
  overrideText?: string | null;
  skills?: string[];
  defaultSkills?: string[];
  // tool / kind
  tool?: string;
  taskKind?: string;
  disabled?: boolean;
  title?: string | null;
  json?: string;
}

export interface SmartGroup {
  key: string;
  title: string;
}

export interface SmartAction {
  key: string;
  group: string;
  name: string;
  description: string;
  /** Onde roda: servidor, executor, skill… */
  runsOn: string[];
  customized?: number;
  points: SmartPoint[];
}

export interface SmartActionsCatalog {
  groups: SmartGroup[];
  actions: SmartAction[];
}

export interface SmartPointSave {
  id: string;
  value?: string | null;
  mode?: SkillOverrideMode | null;
  skills?: string[] | null;
  reset: boolean;
  expected?: string | null;
  hasExpected: boolean;
  expectedRevision?: number | null;
  reason: string;
}

// ── Ferramentas do especialista ────────────────────────────────────────────────────────────────

export interface ToolTemplateRow {
  key: string;
  title: string | null;
  description: string | null;
  group: string | null;
  type: string | null;
  disabled: boolean;
  when: unknown;
  asks: number;
  tasks: number;
  /** Ações inteligentes que citam a ferramenta. */
  actions: string[];
  json: string;
}

export interface TaskKindRow {
  kind: string;
  label: string | null;
  executor: string | null;
  /** A instrução do tipo de sub-tarefa. */
  description: string | null;
  json: string;
}

export interface ToolsCatalog {
  templates: ToolTemplateRow[];
  kinds: TaskKindRow[];
  itemTypes: unknown;
}

// ── Histórico ──────────────────────────────────────────────────────────────────────────────────

export interface ConfigHistoryRow {
  kind: 'setting' | 'skill';
  at: string;
  by: string | null;
  title: string;
  // setting
  plugin?: string;
  key?: string;
  before?: string | null;
  after?: string | null;
  // skill
  overrideId?: number;
  revision?: number;
  mode?: SkillOverrideMode;
  status?: SkillOverrideStatus;
  reason?: string | null;
  origin?: SkillOverrideOrigin;
}
