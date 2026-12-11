import type { WorkItemTypeInfo } from './work-item-types';

/**
 * Itens de trabalho do card (feature 0085) — espelha `WorkItemResponse`/`WorkTaskResponse` da API
 * (`api/v1/WorkItems`). Um card tem vários itens; cada item tem sub-tarefas ordenadas. Itens e sub-tarefas
 * compartilham uma numeração global (`#123`).
 */

/**
 * Tipo do item (rodada 4): os tipos próprios do catálogo (`itemTypes` — task, pull-request, review, analysis, fix…);
 * `bug`/`user-story` só em itens antigos. Ver work-item-types.ts.
 */
export type WorkItemType = 'bug' | 'user-story' | (string & {});
export type WorkItemStatus = 'pending' | 'queued' | 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled' | 'reverting' | 'reverted'
  /** 0114: item recorrente parado entre uma execução e a próxima. */
  | 'recurring';
export type WorkTaskStatus = 'pending' | 'running' | 'waiting' | 'completed' | 'failed' | 'skipped' | 'cancelled' | 'reverted';
export type WorkItemOrigin = 'user' | 'specialist' | 'analysis' | 'correction' | 'template';
export type WorkTaskExecutor = 'claude' | 'user';
/** Kinds do catálogo padrão (`WorkItemTaskKinds`); o catálogo é configurável, então qualquer texto é aceito. */
export type TaskKind = 'branch' | 'cherry-pick' | 'code' | 'pr' | 'devops-state' | 'sql-script' | 'validation' | 'comment' | 'manual'
  | 'ticket' | 'notify' | (string & {});
/**
 * Controle do parâmetro no editor (rodada 3): `repository`/`branch`/`target-branch` = autocomplete pesquisável,
 * `state` = estados do card no DevOps, `commits` = seletor de commits, `select` = `options`. Sem `input` no catálogo,
 * o editor deduz pelo nome do parâmetro (`paramInput` em work-item-pickers).
 */
export type TaskParamInput = 'repository' | 'branch' | 'target-branch' | 'state' | 'commits' | 'text' | 'textarea' | 'select' | 'pull-request' | 'environments'
  /** 0122: grupo do Teams (só os disponíveis) e modelo de mensagem do grupo. */
  | 'teams-group' | 'teams-template';
/** Opção de um parâmetro `select` (texto simples ou `{value, label}`). */
export type TaskParamOption = string | { value: string; label?: string | null };
export type WorkItemLinkKind = 'pr' | 'branch' | 'commit' | 'doc' | 'attachment' | 'timeline' | (string & {});
/** Ações rápidas da sub-tarefa (`POST WorkItems/tasks/{n}/{action}`). */
/** 0113: `retry` = "Tentar de novo" na sub-tarefa que falhou (volta a pendente). */
export type WorkTaskAction = 'start' | 'complete' | 'fail' | 'skip' | 'retry';
/** Filtro da lista. */
export type WorkItemFilter = 'all' | 'open' | 'done' | 'cancelled';

/** Evento do tempo real (grupo `execplan:{card}`) — só sinal; a tela refaz o GET. */
export const WORK_ITEMS_EVENT = 'workItemsUpdated';

export interface WorkItemsUpdatedPayload {
  cardNumber: string;
  number?: number | null;
  taskNumber?: number | null;
  /** 0091: `deliverable` = entrega nova/atualizada no item (`number`) — a tela recarrega o item aberto. */
  action?: 'created' | 'updated' | 'task' | 'status' | 'request' | 'activity' | 'deleted' | 'deliverable' | string;
  status?: string | null;
}

export interface WorkItemLink {
  kind: WorkItemLinkKind;
  title?: string | null;
  url?: string | null;
}

/** Chamado na Bancada: status do chamado (`PUT WorkItems/tasks/{n}/ticket`). */
export type TicketStatus = 'open' | 'resolved' | 'closed';
export type WorkTaskLinkStatus = TicketStatus | 'merged';
export type CiStatus = 'pending' | 'success' | 'failure';

/**
 * Chamado na Bancada: link da sub-tarefa — chamados e PRs da etapa do plano espelhada (ou o chamado anexado na sub-tarefa
 * de item avulso). Servidor antigo não manda (`links` ausente = nenhum).
 */
export interface WorkTaskLink {
  id?: string | null;
  kind: 'ticket' | 'pr' | (string & {});
  title?: string | null;
  url: string;
  status?: WorkTaskLinkStatus | null;
  /** CI do PR (só PR aberto). */
  checksStatus?: CiStatus | null;
  /** 0106: quantas pessoas pedem mudanças no PR aberto. */
  changesRequested?: number | null;
}

/** Corpo do `POST WorkItems/tasks/{n}/ticket` (anexa o chamado; a sub-tarefa passa a aguardar). */
export interface AttachTicketRequest {
  url: string;
  title?: string | null;
}

/** Corpo do `PUT WorkItems/tasks/{n}/ticket` (`resolved` conclui a sub-tarefa; `closed` = fechado sem resolução). */
export interface TicketStatusRequest {
  status: TicketStatus;
  linkId?: string | null;
}

export interface WorkItemUndo {
  action: string;
  params?: Record<string, string> | null;
}

export interface WorkTask {
  id: string;
  number: number;
  order: number;
  title: string;
  description?: string | null;
  kind: TaskKind;
  executor: WorkTaskExecutor;
  params: Record<string, string>;
  status: WorkTaskStatus;
  stepKey?: string | null;
  /** 0113: em espera, de quem é a vez — user (Já resolvi), answer (responder as perguntas), external (chamado/PR). */
  waitingOn?: 'user' | 'answer' | 'external' | null;
  result?: string | null;
  /** JSON livre gravado pelo executor (objeto, na maioria das vezes). */
  output?: unknown;
  undo?: WorkItemUndo | null;
  startedAt?: string | null;
  completedAt?: string | null;
  /** Chamado na Bancada: chamados e PRs ligados à sub-tarefa (ausente = `[]`). */
  links?: WorkTaskLink[] | null;
  /** Card 78680: pausada pela pessoa — o Claude não a faz (nem as que dependem dela) até alguém continuar. */
  held?: boolean | null;
  heldBy?: string | null;
  /** 0103: agendada — pausada até este horário (ISO, UTC); no horário continua sozinha. */
  scheduledAt?: string | null;
  /** Card 78680: dependências e o que dá para fazer agora (null = pode; texto = por que não). */
  controls?: WorkTaskControls | null;
}

/** Card 78680: regras de mover/pausar/cancelar uma sub-tarefa, calculadas no servidor. */
export interface WorkTaskControls {
  /** Sub-tarefas (números) de que ela depende. */
  dependsOn: number[];
  /** Dependência deduzida pelo tipo (PR precisa do código, chamado do script...). */
  implicit?: boolean;
  /** Ainda não feitas que dependem dela (direta ou indiretamente). */
  dependents: number[];
  heldBy?: string | null;
  /** Espera esta sub-tarefa, que está pausada. */
  waitsForHeld?: number | null;
  first?: string | null;
  up?: string | null;
  down?: string | null;
  last?: string | null;
  pause?: string | null;
  canResume?: boolean;
  cancel?: string | null;
  /** 0103: agendar (ou mudar o horário) — null = pode; texto = por que não. */
  schedule?: string | null;
  /** 0103: agendada para (ISO). */
  scheduledAt?: string | null;
}

export type WorkTaskMove = 'first' | 'up' | 'down' | 'last';

/** Card 78680: `POST WorkItems/tasks/{n}/control`. */
export interface WorkTaskControlRequest {
  action: 'move' | 'pause' | 'resume' | 'cancel' | 'schedule';
  /** 0103, schedule: horário (ISO-8601 com fuso). */
  at?: string | null;
  position?: WorkTaskMove | 'before' | null;
  before?: number | null;
  reason?: string | null;
  /** cancel com dependentes: cancela junto ou seguem sem ela. */
  dependents?: 'cancel' | 'keep' | null;
  execute?: boolean | null;
}

/** Card 78680: sub-tarefa que ainda dá para mexer (item aberto e ela ainda não feita). */
export function canControlTask(item: Pick<WorkItem, 'status'> | null | undefined, task: Pick<WorkTask, 'status' | 'controls'>): boolean {
  if (!item || !task.controls) return false;
  if (['completed', 'cancelled', 'reverted', 'reverting'].includes(item.status)) return false;
  return ['pending', 'running', 'waiting', 'failed'].includes(task.status);
}

/** Card 78680: dependências ainda não feitas da sub-tarefa (as que seguram ela), com o título para a dica. */
export function openDependencies(item: Pick<WorkItem, 'tasks'> | null | undefined, task: Pick<WorkTask, 'controls'>): WorkTask[] {
  const deps = task.controls?.dependsOn ?? [];
  if (!item || !deps.length) return [];
  return item.tasks.filter((t) => deps.includes(t.number) && ['pending', 'running', 'waiting', 'failed'].includes(t.status));
}

export interface WorkItemLog {
  id: number;
  taskNumber?: number | null;
  at: string;
  actor?: string | null;
  kind: string;
  text: string;
}

export interface WorkItem {
  id: string;
  number: number;
  cardNumber: string;
  type: WorkItemType;
  title: string;
  description?: string | null;
  status: WorkItemStatus;
  origin: WorkItemOrigin;
  templateKey?: string | null;
  planId?: string | null;
  planPhase?: 'analysis' | 'correction' | null;
  /** 0113: fluxo conhecido que o plano segue (Governança → Fluxos). */
  flowKey?: string | null;
  /** Id do usuário que criou (nulo para o servidor/executor). */
  createdBy?: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  cancelReason?: string | null;
  editable: boolean;
  progress: { done: number; total: number };
  links: WorkItemLink[];
  requestId?: string | null;
  /** Atividade ao vivo do executor (texto curto) enquanto o item roda. */
  activity?: string | null;
  fingerprint: string;
  tasks: WorkTask[];
  logs?: WorkItemLog[] | null;
  /**
   * 0091: o que o item e as sub-tarefas geraram (só no `GET WorkItems/{n}` — a lista leve do card não traz). Ordem do
   * servidor: sub-tarefa, depois `at`. Ausente = servidor antigo (as telas caem nos `links`/`output`).
   */
  deliverables?: WorkDeliverable[] | null;
  /** O `#n` pedido era de uma sub-tarefa deste item (GET por número — a numeração é a mesma). */
  matchedTaskNumber?: number | null;
  /** 0103: item agendado — executa sozinho neste horário (ISO, UTC). */
  scheduledAt?: string | null;
  /** 0103: quem agendou (ou deixou em espera). */
  scheduledBy?: string | null;
  /** 0103: em espera, sem data — opcional, só roda quando alguém executar (ou agendar). */
  parked?: boolean | null;
  /** 0103: próximo horário das sub-tarefas agendadas ainda não feitas. */
  nextScheduledAt?: string | null;
  /** 0103: por que o item não pode ser agendado agora (null = pode). */
  scheduleBlock?: string | null;
  /** 0114: regra de recorrência (null = item comum). */
  recurrence?: WorkRecurrence | null;
}

// ── 0114: recorrência ──────────────────────────────────────────────────────────────────────────

export type WorkRecurrenceUnit = 'minute' | 'hour' | 'day' | 'week' | 'month';
export type WeekDayCode = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/** Regra como a tela/MCP mandam (`recurrence` na criação ou em `POST WorkItems/{n}/recurrence`). */
export interface WorkRecurrenceInput {
  unit: WorkRecurrenceUnit;
  every?: number | null;
  /** Semana: dias (vazio = o dia da primeira execução). */
  days?: WeekDayCode[] | null;
  /** Não roda depois disto (ISO). */
  until?: string | null;
  /** Encerra depois de tantas execuções. */
  maxRuns?: number | null;
}

/** Recorrência do item (resposta do servidor). */
export interface WorkRecurrence {
  unit: WorkRecurrenceUnit;
  every: number;
  days: WeekDayCode[];
  until?: string | null;
  maxRuns?: number | null;
  /** "Todo dia às 08:00". */
  label: string;
  firstAt?: string | null;
  /** Execuções já iniciadas. */
  runs: number;
  /** Próxima execução (null = encerrada). */
  nextAt?: string | null;
  active: boolean;
  endedAt?: string | null;
  endedBy?: string | null;
  /** Execução em andamento: começou neste horário. */
  runStartedAt?: string | null;
}

/** `POST WorkItems/{n}/recurrence`. */
export interface WorkItemRecurrenceRequest {
  action: 'skip-next' | 'stop' | 'set';
  recurrence?: WorkRecurrenceInput | null;
  firstAt?: string | null;
  reason?: string | null;
}

export type WorkItemRunStatus = 'running' | 'waiting' | 'completed' | 'failed' | 'skipped' | 'cancelled';

/** Uma execução do item recorrente (`GET WorkItems/{n}/runs`). */
export interface WorkItemRun {
  id?: number | null;
  /** Número da execução (0 = ocorrência pulada/cancelada, que não rodou). */
  sequence: number;
  status: WorkItemRunStatus;
  trigger: 'schedule' | 'manual';
  scheduledFor?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  actor?: string | null;
  summary?: string | null;
  tasks: { number: number; title: string; kind: string; status: string; result?: string | null }[];
}

export interface WorkItemRuns {
  number: number;
  title: string;
  status: WorkItemStatus;
  recurrence?: WorkRecurrence | null;
  nextAt?: string | null;
  current?: WorkItemRun | null;
  runs: WorkItemRun[];
  more: boolean;
}

/** 0094: origem de um relatado (selo da aba "Relatado"). */
export type WorkItemRelatedSource = 'specialist' | 'plan' | 'timeline' | 'item-ref' | 'manual' | (string & {});

/** 0094: um item relatado ao card (`GET WorkItems/card/{card}/related`) — a relação + o item resolvido (de outro card, em geral). */
export interface WorkItemRelated {
  source: WorkItemRelatedSource;
  context?: string | null;
  /** Sub-tarefa citada (quando a menção foi a um `#n` de sub-tarefa). */
  matchedTaskNumber?: number | null;
  relatedAt: string;
  addedByName?: string | null;
  item: WorkItem;
}

const RELATED_SOURCE_LOOK: Record<string, { label: string; icon: string }> = {
  specialist: { label: 'Especialista', icon: 'psychology' },
  plan: { label: 'Plano', icon: 'account_tree' },
  timeline: { label: 'Timeline', icon: 'timeline' },
  'item-ref': { label: 'Item', icon: 'checklist' },
  manual: { label: 'Manual', icon: 'add_link' }
};

export function relatedSourceLabel(source: string | null | undefined): string {
  return RELATED_SOURCE_LOOK[source ?? '']?.label ?? 'Relatado';
}

export function relatedSourceIcon(source: string | null | undefined): string {
  return RELATED_SOURCE_LOOK[source ?? '']?.icon ?? 'link';
}

export interface TaskKindParam {
  key: string;
  label?: string | null;
  required?: boolean;
  placeholder?: string | null;
  /** Controle no editor (rodada 3); ausente = deduzido pelo nome. */
  input?: TaskParamInput | (string & {}) | null;
  /** Opções do `select`. */
  options?: TaskParamOption[] | null;
}

export interface TaskKindInfo {
  kind: TaskKind;
  label: string;
  icon?: string | null;
  /** Nomes dos parâmetros (texto) ou descrições completas. */
  params: (string | TaskKindParam)[];
  /** Executor padrão do kind (opcional no catálogo). */
  executor?: WorkTaskExecutor | null;
}

export interface WorkItemTemplateTask {
  title: string;
  description?: string | null;
  kind: TaskKind;
  executor?: WorkTaskExecutor | null;
  params?: Record<string, string> | null;
  /** 0092: uma sub-tarefa por valor (ex.: "{ask:environments}"); dentro dela `{each}` e `{eachLabel}`. */
  repeat?: string | null;
}

export interface WorkItemTemplate {
  key: string;
  title: string;
  description?: string | null;
  type?: WorkItemType | null;
  tasks: WorkItemTemplateTask[];
}

export interface WorkItemCatalog {
  taskKinds: TaskKindInfo[];
  templates: WorkItemTemplate[];
  /** Com `?card=`: o card, o tipo, a branch principal e a branch por destino (`release-version` → `hotfix/77434-rv`). */
  card?: string | null;
  type?: WorkItemType | null;
  mainBranch?: string | null;
  branchesByTarget?: Record<string, string> | null;
  /** Destinos dos PRs do fluxo do card ("development, qa") — quando o catálogo trouxer; senão vem do `Skills/rules`. */
  flowTargets?: string | string[] | null;
  /** Repositório padrão do card (regras). */
  defaultRepository?: string | null;
  /** URL base do GitHub (`https://github.com/<owner>`) para os links de repositório/branch. */
  githubUrl?: string | null;
  /** Rodada 4: tipos do item (`WorkItemTypes`); ausente = os semeados (work-item-types.ts). */
  itemTypes?: WorkItemTypeInfo[] | null;
}

export interface WorkTaskInput {
  /** Número da sub-tarefa existente (editar sem recriar); ausente = nova. */
  number?: number | null;
  /** Etapa do plano ligada (sub-tarefas de item de plano). */
  stepKey?: string | null;
  title: string;
  description?: string | null;
  kind: TaskKind;
  executor?: WorkTaskExecutor | null;
  params?: Record<string, string> | null;
  /** 0103: já nasce agendada (ISO-8601 com fuso). */
  scheduledAt?: string | null;
}

export interface CreateWorkItemRequest {
  title: string;
  description?: string | null;
  type?: WorkItemType | null;
  templateKey?: string | null;
  tasks: WorkTaskInput[];
  allowDuplicate?: boolean;
  duplicateReason?: string | null;
  /** 0103: item agendado (ISO-8601 com fuso) — executa sozinho no horário. */
  scheduledAt?: string | null;
  /** 0103: em espera, sem data. */
  parked?: boolean;
  /** 0114: item recorrente — `scheduledAt` é a primeira execução. */
  recurrence?: WorkRecurrenceInput | null;
}

/** 0103: `POST WorkItems/{n}/schedule`. */
export interface WorkItemScheduleRequest {
  action: 'set' | 'park' | 'clear';
  at?: string | null;
}

export interface UpdateWorkItemRequest {
  title: string;
  description?: string | null;
  tasks: WorkTaskInput[];
}

export interface ExecuteWorkItemResponse {
  requestId?: string | null;
  status: string;
  item?: WorkItem | null;
}

export interface DuplicateConflict {
  code: 'duplicate';
  existing: { number: number; title: string; status: WorkItemStatus };
}

/** Erro já traduzido pelo serviço (409 `duplicate`/`notEditable` e afins). */
export class WorkItemError extends Error {
  constructor(
    message: string,
    readonly code: 'duplicate' | 'notEditable' | 'notFound' | 'conflict' | 'scheduled' | 'error',
    readonly existing?: DuplicateConflict['existing'] | null,
    readonly status?: number
  ) {
    super(message);
  }
}

// ── Rótulos e aparência ────────────────────────────────────────────────────────────────────────

export interface StatusLook {
  label: string;
  icon: string;
  color: string;
  /** Ícone girando (em andamento). */
  spin?: boolean;
  /** Ícone balançando como o robô da sessão de execução (classe global `cime-bob`) — "Desfazendo": a seta girando ficava feia. */
  bob?: boolean;
}

const ITEM_STATUS: Record<WorkItemStatus, StatusLook> = {
  pending: { label: 'Pendente', icon: 'radio_button_unchecked', color: '#9aa4b2' },
  queued: { label: 'Na fila', icon: 'schedule', color: '#c9a227' },
  running: { label: 'Em andamento', icon: 'autorenew', color: '#58a6ff', spin: true },
  waiting: { label: 'Aguardando', icon: 'hourglass_top', color: '#d29922' },
  completed: { label: 'Concluído', icon: 'check_circle', color: '#3fb950' },
  failed: { label: 'Falhou', icon: 'error', color: '#f85149' },
  cancelled: { label: 'Cancelado', icon: 'cancel', color: '#8b949e' },
  reverting: { label: 'Desfazendo', icon: 'undo', color: '#bc8cff', bob: true },
  reverted: { label: 'Desfeito', icon: 'undo', color: '#bc8cff' },
  recurring: { label: 'Recorrente', icon: 'repeat', color: '#f0883e' }
};

const TASK_STATUS: Record<WorkTaskStatus, StatusLook> = {
  pending: { label: 'Pendente', icon: 'radio_button_unchecked', color: '#9aa4b2' },
  running: { label: 'Em andamento', icon: 'autorenew', color: '#58a6ff', spin: true },
  waiting: { label: 'Aguardando', icon: 'hourglass_top', color: '#d29922' },
  completed: { label: 'Concluída', icon: 'check_circle', color: '#3fb950' },
  failed: { label: 'Falhou', icon: 'error', color: '#f85149' },
  skipped: { label: 'Pulada', icon: 'redo', color: '#8b949e' },
  cancelled: { label: 'Cancelada', icon: 'cancel', color: '#8b949e' },
  reverted: { label: 'Desfeita', icon: 'undo', color: '#bc8cff' }
};

const UNKNOWN: StatusLook = { label: '—', icon: 'help_outline', color: '#9aa4b2' };

export function itemStatusLook(status: string | null | undefined): StatusLook {
  return ITEM_STATUS[status as WorkItemStatus] ?? { ...UNKNOWN, label: status || '—' };
}

export function taskStatusLook(status: string | null | undefined): StatusLook {
  return TASK_STATUS[status as WorkTaskStatus] ?? { ...UNKNOWN, label: status || '—' };
}

/**
 * Aparência da sub-tarefa. Card 78794 (#1079): a da pessoa em andamento (o plano a iniciou ao passar a vez — abrir o
 * chamado, validar...) é a vez dela: "Aguardando você", sem girar como se o Claude estivesse trabalhando.
 */
export function workTaskLook(task: Pick<WorkTask, 'executor' | 'status'> & Partial<Pick<WorkTask, 'held' | 'scheduledAt'>>): StatusLook {
  if (task.held && task.scheduledAt && task.status === 'pending') return scheduledLook('Agendada', task.scheduledAt);
  return task.executor === 'user' && task.status === 'running' ? WAITS_FOR_YOU : taskStatusLook(task.status);
}

// ── 0103: agendamento ──────────────────────────────────────────────────────────────────────────

/** Lilás do agendamento (relógio de item/sub-tarefa agendado). */
export const SCHEDULE_COLOR = '#b392f0';
export const SCHEDULE_ICON = 'alarm';

/** "hoje 04:30", "amanhã 04:30", "26/11 04:30" (ou com o ano) — no fuso do navegador. */
export function formatSchedule(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (isNaN(at.getTime())) return '';
  const hm = at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(at) - day(now)) / 86_400_000);
  if (diff === 0) return `hoje ${hm}`;
  if (diff === 1) return `amanhã ${hm}`;
  const date = at.toLocaleDateString('pt-BR', at.getFullYear() === now.getFullYear()
    ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `${date} ${hm}`;
}

function scheduledLook(prefix: string, iso: string): StatusLook {
  return { label: `${prefix} · ${formatSchedule(iso)}`, icon: SCHEDULE_ICON, color: SCHEDULE_COLOR };
}

const PARKED: StatusLook = { label: 'Em espera · sem data', icon: SCHEDULE_ICON, color: SCHEDULE_COLOR };

/** Item agendado ou em espera sem data (o Executar vira "Executar agora"). */
export function awaitsSchedule(item: Partial<Pick<WorkItem, 'scheduledAt' | 'parked'>> | null | undefined): boolean {
  return !!item?.scheduledAt || !!item?.parked;
}

/**
 * Item parado esperando um horário: o dele, ou o da próxima sub-tarefa agendada quando tudo o que falta espera por ela
 * (agendada/pausada ou presa a uma) — com sub-tarefa independente por fazer, o item não está "agendado".
 */
export function itemScheduleLook(item: Partial<Pick<WorkItem, 'status' | 'scheduledAt' | 'parked' | 'nextScheduledAt' | 'tasks' | 'recurrence'>> | null | undefined): StatusLook | null {
  if (item?.status === 'recurring') return recurringLook(item);
  if (!item || !(item.status === 'pending' || item.status === 'failed')) return null;
  // 0114: a execução recorrente falhou — o vermelho fica (a próxima ainda roda).
  if (item.recurrence?.active) return null;
  if (item.scheduledAt) return scheduledLook('Agendado', item.scheduledAt);
  if (item.parked) return PARKED;
  if (item.status === 'pending' && item.nextScheduledAt && onlyWaitingLeft(item.tasks)) return scheduledLook('Agendado', item.nextScheduledAt);
  return null;
}

/** Tudo o que falta está pausado/agendado ou preso a uma pausada (sem a lista, considera que sim). */
function onlyWaitingLeft(tasks: WorkTask[] | null | undefined): boolean {
  if (!tasks) return true;
  const open = tasks.filter((t) => ['pending', 'running', 'waiting', 'failed'].includes(t.status));
  return open.length > 0 && open.every((t) => !!t.held || !!t.controls?.waitsForHeld);
}

/** 0114: laranja da recorrência. */
export const RECURRING_COLOR = '#f0883e';
export const RECURRING_ICON = 'repeat';

/** "Recorrente · próxima hoje 08:00" (ou só "Recorrente"). */
export function recurringLook(item: Partial<Pick<WorkItem, 'scheduledAt' | 'recurrence'>> | null | undefined): StatusLook {
  const next = item?.recurrence?.nextAt ?? item?.scheduledAt ?? null;
  return { label: next ? `Recorrente · próxima ${formatSchedule(next)}` : 'Recorrente', icon: RECURRING_ICON, color: RECURRING_COLOR };
}

/** Item com recorrência valendo (ou que já teve — o histórico continua). */
export function isRecurringItem(item: Partial<Pick<WorkItem, 'recurrence'>> | null | undefined): boolean {
  return !!item?.recurrence;
}

export const RECURRENCE_UNITS: { value: WorkRecurrenceUnit; one: string; many: string }[] = [
  { value: 'minute', one: 'minuto', many: 'minutos' },
  { value: 'hour', one: 'hora', many: 'horas' },
  { value: 'day', one: 'dia', many: 'dias' },
  { value: 'week', one: 'semana', many: 'semanas' },
  { value: 'month', one: 'mês', many: 'meses' }
];

export const WEEK_DAYS: { code: WeekDayCode; short: string; js: number }[] = [
  { code: 'mon', short: 'seg', js: 1 }, { code: 'tue', short: 'ter', js: 2 }, { code: 'wed', short: 'qua', js: 3 },
  { code: 'thu', short: 'qui', js: 4 }, { code: 'fri', short: 'sex', js: 5 }, { code: 'sat', short: 'sáb', js: 6 },
  { code: 'sun', short: 'dom', js: 0 }
];

/** Menor intervalo aceito pelo servidor (cada execução abre uma sessão no executor). */
export const MIN_RECURRENCE_MINUTES = 5;

/** O que a regra diz, no fuso do navegador ("Todo dia às 08:00", "Toda seg, qua e sex às 09:30"). */
export function describeRecurrence(rule: WorkRecurrenceInput | null | undefined, firstAt: string | Date | null | undefined): string {
  if (!rule) return '';
  const every = Math.max(1, Math.floor(rule.every ?? 1));
  const first = firstAt ? new Date(firstAt) : null;
  const hm = first && !isNaN(first.getTime()) ? first.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : null;
  const at = hm ? ` às ${hm}` : '';
  const dayName = (d: number) => WEEK_DAYS.find((w) => w.js === d)?.short ?? '';
  const days = (rule.days ?? []).slice().sort((a, b) => WEEK_DAYS.findIndex((w) => w.code === a) - WEEK_DAYS.findIndex((w) => w.code === b));
  let text: string;
  switch (rule.unit) {
    case 'minute': text = `A cada ${every} minutos`; break;
    case 'hour': text = every === 1 ? 'A cada hora' : `A cada ${every} horas`; break;
    case 'day': text = (every === 1 ? 'Todo dia' : `A cada ${every} dias`) + at; break;
    case 'week': {
      const names = days.map((d) => WEEK_DAYS.find((w) => w.code === d)!.short);
      const weekdays = days.length === 5 && !days.includes('sat') && !days.includes('sun');
      if (weekdays && every === 1) { text = `Todo dia útil${at}`; break; }
      const list = names.length ? (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`)
        : first ? dayName(first.getDay()) : '';
      text = (every === 1 ? `Toda ${list}` : `A cada ${every} semanas${list ? `, ${list}` : ''}`) + at;
      break;
    }
    default: text = (every === 1 ? 'Todo mês' : `A cada ${every} meses`) + (first ? ` no dia ${first.getDate()}` : '') + at;
  }
  if (rule.maxRuns) text += `, ${rule.maxRuns} ${rule.maxRuns === 1 ? 'vez' : 'vezes'}`;
  if (rule.until) text += `, até ${formatSchedule(rule.until)}`;
  return text;
}

/** Problema na regra antes de mandar (null = ok). */
export function recurrenceError(rule: WorkRecurrenceInput | null | undefined): string | null {
  if (!rule) return 'Escolha de quanto em quanto tempo repete.';
  const every = Math.floor(rule.every ?? 1);
  if (!Number.isFinite(every) || every < 1 || every > 999) return 'Repetir a cada: de 1 a 999.';
  if (rule.unit === 'minute' && every < MIN_RECURRENCE_MINUTES) return `O menor intervalo é de ${MIN_RECURRENCE_MINUTES} minutos — cada execução abre uma sessão no executor.`;
  if (rule.maxRuns !== null && rule.maxRuns !== undefined && (rule.maxRuns < 1 || rule.maxRuns > 10000)) return 'Número de execuções: de 1 a 10000.';
  if (rule.until && new Date(rule.until).getTime() < Date.now()) return 'O fim da recorrência já passou.';
  return null;
}

const RUN_STATUS: Record<WorkItemRunStatus, StatusLook> = {
  running: { label: 'Em andamento', icon: 'autorenew', color: '#58a6ff', spin: true },
  waiting: { label: 'Aguardando', icon: 'hourglass_top', color: '#d29922' },
  completed: { label: 'Concluída', icon: 'check_circle', color: '#3fb950' },
  failed: { label: 'Falhou', icon: 'error', color: '#f85149' },
  skipped: { label: 'Pulada', icon: 'redo', color: '#8b949e' },
  cancelled: { label: 'Cancelada', icon: 'event_busy', color: '#8b949e' }
};

export function runStatusLook(status: string | null | undefined): StatusLook {
  return RUN_STATUS[status as WorkItemRunStatus] ?? { ...UNKNOWN, label: status || '—' };
}

/** Sub-tarefa agendada (pausada até um horário). */
export function isTaskScheduled(task: Partial<Pick<WorkTask, 'held' | 'scheduledAt' | 'status'>>): boolean {
  return !!task.held && !!task.scheduledAt && task.status === 'pending';
}

/** `datetime-local` (horário do navegador) → ISO com fuso; vazio/inválido = null. */
export function localInputToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO → valor do `datetime-local` (horário do navegador, sem segundos). */
export function isoToLocalInput(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ORIGIN_LABELS: Record<WorkItemOrigin, string> = {
  user: 'Manual',
  specialist: 'Especialista',
  analysis: 'Plano',
  correction: 'Plano',
  template: 'Modelo'
};

export function originLabel(origin: string | null | undefined): string {
  return ORIGIN_LABELS[origin as WorkItemOrigin] ?? (origin || '—');
}

export function originIcon(origin: string | null | undefined): string {
  switch (origin) {
    case 'specialist': return 'psychology';
    case 'analysis':
    case 'correction': return 'account_tree';
    case 'template': return 'content_copy';
    default: return 'person';
  }
}

export function executorLabel(executor: string | null | undefined, kind?: string | null): string {
  // 0122: a mensagem no Teams é enviada pelo servidor, sem o Claude nem o executor; card 80291: a espera do merge também.
  if (kind === 'teams-message' || kind === 'pr-merge') return 'PRMake (automático)';
  return executor === 'user' ? 'Você' : 'Claude';
}

/** Rótulo/ícone padrão de cada kind (quando o catálogo ainda não chegou ou não traz o kind). */
const KIND_DEFAULTS: Record<string, { label: string; icon: string }> = {
  branch: { label: 'Branch', icon: 'call_split' },
  'cherry-pick': { label: 'Cherry-pick', icon: 'commit' },
  code: { label: 'Código', icon: 'code' },
  pr: { label: 'Pull request', icon: 'merge' },
  'devops-state': { label: 'Estado no DevOps', icon: 'swap_horiz' },
  'sql-script': { label: 'Script SQL', icon: 'storage' },
  validation: { label: 'Validação', icon: 'fact_check' },
  comment: { label: 'Comentário', icon: 'chat_bubble_outline' },
  manual: { label: 'Manual', icon: 'pan_tool' },
  ticket: { label: 'Abrir chamado', icon: 'confirmation_number' },
  notify: { label: 'Avisar', icon: 'campaign' },
  'pr-review': { label: 'Revisar PR', icon: 'rate_review' },
  'devops-action': { label: 'Ação no DevOps', icon: 'bolt' },
  'pr-text': { label: 'Texto do PR (PRMake)', icon: 'article' },
  'sql-query': { label: 'Consulta SQL', icon: 'manage_search' },
  'env-validation': { label: 'Validar no ambiente', icon: 'screenshot_monitor' },
  // 0122: mensagem num grupo do Teams (enviada pelo servidor).
  'teams-message': { label: 'Mensagem no Teams', icon: 'forum' },
  // Card 80291: espera do merge dos PRs (o servidor conclui quando todos mesclam).
  'pr-merge': { label: 'Aguardar o merge', icon: 'merge' }
};

export function kindInfo(kind: string | null | undefined, catalog?: WorkItemCatalog | null): { label: string; icon: string } {
  const k = kind ?? '';
  const fromCatalog = catalog?.taskKinds?.find((x) => x.kind === k);
  const def = KIND_DEFAULTS[k];
  return {
    label: fromCatalog?.label || def?.label || k || 'Tarefa',
    icon: fromCatalog?.icon || def?.icon || 'task_alt'
  };
}

/** Parâmetros do kind (normalizados) — os campos que o editor mostra. */
export function kindParams(kind: string | null | undefined, catalog?: WorkItemCatalog | null): TaskKindParam[] {
  const info = catalog?.taskKinds?.find((x) => x.kind === kind);
  return (info?.params ?? []).map((p) => (typeof p === 'string' ? { key: p, label: p } : { ...p, label: p.label || p.key }));
}

/** `#123` (sem zeros à esquerda). */
export function formatWorkNumber(n: number | string | null | undefined): string {
  return n === null || n === undefined || n === '' ? '' : '#' + Number(n);
}

// ── Regras puras ───────────────────────────────────────────────────────────────────────────────

const OPEN_ITEM: ReadonlySet<string> = new Set(['pending', 'queued', 'running', 'waiting', 'failed', 'reverting', 'recurring']);
const DONE_ITEM: ReadonlySet<string> = new Set(['completed']);
const CANCELLED_ITEM: ReadonlySet<string> = new Set(['cancelled', 'reverted']);

export function isOpenItem(item: Pick<WorkItem, 'status'>): boolean {
  return OPEN_ITEM.has(item.status);
}

export function matchesFilter(item: Pick<WorkItem, 'status'>, filter: WorkItemFilter): boolean {
  switch (filter) {
    case 'open': return OPEN_ITEM.has(item.status);
    case 'done': return DONE_ITEM.has(item.status);
    case 'cancelled': return CANCELLED_ITEM.has(item.status);
    default: return true;
  }
}

/**
 * Busca da lista de itens: `#742`/`742` acha o item pelo número (ou pelo de uma sub-tarefa dele) e também títulos com o
 * número (ex.: "GS-104"); texto acha pelo título, sem diferença de maiúsculas e acentos, todas as palavras em qualquer ordem.
 */
export function matchesSearch(item: Pick<WorkItem, 'number' | 'title'> & { tasks?: Pick<WorkTask, 'number'>[] | null }, query: string | null | undefined): boolean {
  const q = foldText(query ?? '').trim();
  if (!q) return true;
  const title = foldText(item.title ?? '');
  const num = /^#?(\d+)$/.exec(q);
  if (num) {
    const d = num[1];
    return `${item.number}`.startsWith(d) || (item.tasks ?? []).some((t) => `${t.number}` === d) || title.includes(d);
  }
  return q.split(/\s+/).every((w) => title.includes(w.replace(/^#/, '')) || (/^#\d+$/.test(w) && `${item.number}`.startsWith(w.slice(1))));
}

function foldText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Item rodando (ou na fila): o botão Executar vira atividade. */
export function isItemBusy(item: Pick<WorkItem, 'status'>): boolean {
  return item.status === 'queued' || item.status === 'running' || item.status === 'reverting';
}

/** Executar só para pending/failed (o servidor decide o resto). */
export function canExecute(item: Pick<WorkItem, 'status'>): boolean {
  return item.status === 'pending' || item.status === 'failed' || item.status === 'recurring';
}

export function canCancel(item: Pick<WorkItem, 'status'>): boolean {
  return !CANCELLED_ITEM.has(item.status) && item.status !== 'completed';
}

/** Desfazer: item cancelado ou concluído (com alguma sub-tarefa concluída para desfazer). */
export function canUndo(item: Pick<WorkItem, 'status' | 'tasks'>): boolean {
  return (item.status === 'cancelled' || item.status === 'completed' || item.status === 'failed')
    && (item.tasks ?? []).some((t) => t.status === 'completed');
}

/** Progresso `done/total` — usa o do servidor, ou calcula pelas sub-tarefas (concluídas + puladas). */
export function itemProgress(item: Pick<WorkItem, 'progress' | 'tasks'>): { done: number; total: number; pct: number } {
  const tasks = item.tasks ?? [];
  const done = item.progress?.done ?? tasks.filter((t) => t.status === 'completed' || t.status === 'skipped').length;
  const total = item.progress?.total ?? tasks.length;
  return { done, total, pct: total > 0 ? Math.round((Math.min(done, total) / total) * 100) : 0 };
}

/**
 * Sub-tarefa que a pessoa pode mexer agora: a dela (iniciar/concluir/falhar/pular) e, 0113, a do Claude que falhou —
 * "Tentar de novo" ou "Pular" (antes a falha travava tudo o que dependia dela).
 */
export function userTaskActions(task: Pick<WorkTask, 'executor' | 'status'>): WorkTaskAction[] {
  if (task.executor !== 'user') return task.status === 'failed' ? ['retry', 'skip'] : [];
  switch (task.status) {
    case 'pending': return ['start', 'complete', 'skip'];
    case 'running':
    case 'waiting': return ['complete', 'fail', 'skip'];
    case 'failed': return ['retry', 'complete', 'skip'];
    default: return [];
  }
}

export const TASK_ACTION_LABELS: Record<WorkTaskAction, { label: string; icon: string }> = {
  start: { label: 'Iniciar', icon: 'play_arrow' },
  complete: { label: 'Concluir', icon: 'check' },
  fail: { label: 'Falhou', icon: 'close' },
  skip: { label: 'Pular', icon: 'redo' },
  retry: { label: 'Tentar de novo', icon: 'replay' }
};

/** Saída que é URL vira link. */
export function isUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

/** Ordem de leitura das saídas (`output` é jsonb livre): pares chave/valor em texto. */
export function outputEntries(output: unknown): { key: string; value: string; url: boolean }[] {
  if (output === null || output === undefined || output === '') return [];
  if (typeof output !== 'object') {
    const value = `${output}`;
    return [{ key: 'saída', value, url: isUrl(value) }];
  }
  return Object.entries(output as Record<string, unknown>).map(([key, v]) => {
    const value = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
    return { key, value, url: isUrl(value) };
  });
}

export function linkIcon(kind: string | null | undefined): string {
  switch (kind) {
    case 'pr': return 'merge';
    case 'branch': return 'call_split';
    case 'commit': return 'commit';
    case 'attachment': return 'attach_file';
    case 'timeline': return 'timeline';
    default: return 'description';
  }
}

// ── Sessão de execução ao vivo (ajustes da 0085: `GET WorkItems/{number}/live`) ─────────────────────────

/** Pedido do executor ligado ao item (item de plano → o pedido ativo da pista main do plano). */
export interface WorkItemLiveRequest {
  id: string;
  kind: string;
  /** queued · claimed · running · done · failed · cancelled · expired */
  status: string;
  workerName?: string | null;
  claimedAt?: string | null;
  startedAt?: string | null;
  lastHeartbeatAt?: string | null;
  /** Por que está esperando (no-worker, offline, paused, busy, budget, retry, throttled, gathering, updating). */
  waitCode?: string | null;
}

/** O que o Claude está fazendo (rótulo montado pelo executor a partir da ferramenta — nunca o comando). */
export interface WorkItemLiveActivity {
  label: string;
  tool?: string | null;
  /** Complemento do rótulo: a descrição que o Claude deu ao comando, o trecho lido, o resto do que ele escreveu. */
  detail?: string | null;
  at: string;
}

export interface WorkItemLiveLog {
  at: string;
  kind: string;
  text: string;
  taskNumber?: number | null;
}

/** `GET WorkItems/{number}/live` — o estado ao vivo da execução do item. */
export interface WorkItemLive {
  number: number;
  status: WorkItemStatus | string;
  request: WorkItemLiveRequest | null;
  activity: WorkItemLiveActivity | null;
  recent: WorkItemLiveActivity[];
  /** Últimos 50 registros, mais novo por último. */
  logs: WorkItemLiveLog[];
  executorOnline: boolean;
  /** 0095: a execução é de quem está vendo — só então a Bancada procura o executor desta máquina ("Ver tela ao vivo"). */
  mine?: boolean;
}

/** Linha do feed da sessão (atividades do executor + registros do item), mais nova por último. */
export interface LiveFeedEntry {
  at: string;
  text: string;
  /** activity = o que o Claude fez · log = registro do item (kind do registro em `kind`). */
  source: 'activity' | 'log';
  kind?: string | null;
  tool?: string | null;
  detail?: string | null;
  taskNumber?: number | null;
}

const LIVE_ITEM: ReadonlySet<string> = new Set(['queued', 'running', 'waiting', 'reverting']);

/** Item que está na sessão de execução agora (na fila, rodando, esperando alguém ou desfazendo). */
export function isExecutingItem(item: Pick<WorkItem, 'status'> | null | undefined): boolean {
  return !!item && LIVE_ITEM.has(item.status);
}

/** Números dos itens em execução, em ordem de número. */
export function executingNumbers(items: readonly Pick<WorkItem, 'status' | 'number'>[]): number[] {
  return items.filter((x) => isExecutingItem(x)).map((x) => x.number).sort((a, b) => a - b);
}

/**
 * Card 79047: itens em que o Claude está mexendo agora (rodando ou desfazendo) e os que estão na fila dele. Item em espera
 * (a vez da pessoa, o merge de um PR, um chamado) fica de fora — o robô da Bancada não pode girar por ele.
 */
export interface ClaudeItems { running: number[]; queued: number[] }

export function claudeItems(items: readonly Pick<WorkItem, 'status' | 'number'>[]): ClaudeItems {
  const nums = (st: ReadonlySet<string>) => items.filter((x) => st.has(x.status)).map((x) => x.number).sort((a, b) => a - b);
  return { running: nums(CLAUDE_RUNNING), queued: nums(CLAUDE_QUEUED) };
}

const CLAUDE_RUNNING: ReadonlySet<string> = new Set(['running', 'reverting']);
const CLAUDE_QUEUED: ReadonlySet<string> = new Set(['queued']);

/**
 * Ordem da lista: criação, do mais antigo ao mais novo (novos por último), com ou sem a sessão de execução aberta —
 * item em execução não sobe. Sem data válida, vale o número (sequência global, também na ordem de criação).
 */
export function sortByCreation<T extends Pick<WorkItem, 'createdAt' | 'number'>>(items: readonly T[]): T[] {
  const time = (s: string | null | undefined) => { const t = s ? Date.parse(s) : NaN; return isNaN(t) ? null : t; };
  return items.slice().sort((a, b) => {
    const ta = time(a.createdAt), tb = time(b.createdAt);
    if (ta !== null && tb !== null && ta !== tb) return ta - tb;
    return a.number - b.number;
  });
}

const WAIT_CODE_LABELS: Record<string, string> = {
  'no-worker': 'Nenhum executor cadastrado — instale o executor na sua máquina',
  offline: 'Seu executor está offline',
  paused: 'Seu executor está pausado',
  busy: 'Executor ocupado — começa quando abrir uma vaga',
  budget: 'Limite diário de gasto atingido',
  retry: 'Vai tentar de novo em instantes',
  throttled: 'Limite de uso do Claude atingido — volta sozinho',
  gathering: 'Juntando os pedidos antes de começar',
  updating: 'Executor se atualizando'
};

/** Motivo da espera do pedido, em português (código desconhecido → texto genérico). */
export function waitCodeLabel(code: string | null | undefined): string | null {
  if (!code) return null;
  return WAIT_CODE_LABELS[code] ?? `Aguardando (${code})`;
}

const REQUEST_LABELS: Record<string, string> = {
  queued: 'Na fila do executor',
  claimed: 'Começando',
  running: 'Rodando',
  done: 'Terminou',
  failed: 'Falhou',
  cancelled: 'Cancelado',
  expired: 'Expirou'
};

export function requestStatusLabel(status: string | null | undefined): string {
  return REQUEST_LABELS[status ?? ''] ?? (status || '—');
}

/** Ícone da ferramenta usada pelo Claude (mesma regra do plano). */
export function activityIcon(tool: string | null | undefined): string {
  if (!tool) return 'bolt';
  if (tool === ACTIVITY_SAY) return 'chat_bubble_outline';
  if (tool === ACTIVITY_TODO) return 'checklist_rtl';
  if (tool === ACTIVITY_ERROR) return 'error_outline';
  if (tool === 'Read') return 'menu_book';
  if (tool === 'Grep' || tool === 'Glob') return 'search';
  if (tool === 'Edit' || tool === 'Write' || tool === 'MultiEdit') return 'edit';
  if (tool.startsWith('mcp__prmake__')) return 'checklist';
  if (tool === 'Task' || tool === 'Agent') return 'hub';
  return 'terminal';
}

/** Ferramentas "virtuais" do executor: o que o Claude escreveu, a lista de tarefas dele e a ferramenta que falhou. */
export const ACTIVITY_SAY = 'Say';
export const ACTIVITY_TODO = 'TodoWrite';
export const ACTIVITY_ERROR = 'Error';

/** Quantas atividades a sessão guarda enquanto está aberta (o servidor devolve só as últimas 40). */
export const MAX_ACTIVITY_HISTORY = 400;

/**
 * Histórico das atividades enquanto a sessão está aberta: o `/live` traz só as últimas, e as que saem da janela continuam
 * no feed (sem repetir; a mais nova por último).
 */
export function mergeActivities(prev: readonly WorkItemLiveActivity[], live: Pick<WorkItemLive, 'recent' | 'activity'> | null | undefined,
  max = MAX_ACTIVITY_HISTORY): WorkItemLiveActivity[] {
  const incoming = [...(live?.recent ?? []), ...(live?.activity ? [live.activity] : [])];
  if (!incoming.length) return prev as WorkItemLiveActivity[];
  const key = (a: WorkItemLiveActivity) => `${a.at}|${a.label}`;
  const seen = new Map(prev.map((a) => [key(a), a] as const));
  let changed = false;
  for (const a of incoming) {
    if (!a?.label) continue;
    const k = key(a);
    const old = seen.get(k);
    if (!old || (!old.detail && a.detail)) { seen.set(k, old ? { ...old, ...a } : a); changed = true; }
  }
  if (!changed) return prev as WorkItemLiveActivity[];
  const time = (s: string) => { const t = Date.parse(s); return isNaN(t) ? 0 : t; };
  return [...seen.values()].sort((a, b) => time(a.at) - time(b.at)).slice(-max);
}

/**
 * Feed da sessão: atividades recentes + registros do item, sem repetir, do mais antigo para o mais novo (o mais novo
 * embaixo). A atividade atual entra no feed também (é a última coisa feita).
 */
export function buildLiveFeed(live: Pick<WorkItemLive, 'recent' | 'logs' | 'activity'> | null | undefined, max = 120): LiveFeedEntry[] {
  if (!live) return [];
  const entries: LiveFeedEntry[] = [];
  const seen = new Set<string>();
  const push = (e: LiveFeedEntry) => {
    const key = `${e.source}|${e.at}|${e.text}`;
    if (!e.text || seen.has(key)) return;
    seen.add(key);
    entries.push(e);
  };
  for (const a of [...(live.recent ?? []), ...(live.activity ? [live.activity] : [])]) {
    push({ at: a.at, text: a.label, source: 'activity', tool: a.tool ?? null, detail: a.detail ?? null });
  }
  for (const l of live.logs ?? []) {
    push({ at: l.at, text: l.text, source: 'log', kind: l.kind, taskNumber: l.taskNumber ?? null });
  }
  const time = (s: string) => { const t = Date.parse(s); return isNaN(t) ? 0 : t; };
  // sort estável: mesmo horário mantém a ordem de chegada.
  return entries.map((e, i) => ({ e, i })).sort((a, b) => time(a.e.at) - time(b.e.at) || a.i - b.i).map((x) => x.e).slice(-max);
}

/** Duração legível: `45 s`, `3 min 12 s`, `1 h 05 min`. */
export function formatElapsed(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || isNaN(ms) || ms < 0) return '';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ${String(sec % 60).padStart(2, '0')} s`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Sub-tarefas cujo status mudou entre duas cargas (para a transição de "concluída"/"em andamento"). */
export function changedTaskNumbers(prev: readonly Pick<WorkTask, 'number' | 'status'>[] | null | undefined, next: readonly Pick<WorkTask, 'number' | 'status'>[]): number[] {
  if (!prev?.length) return [];
  const before = new Map(prev.map((t) => [t.number, t.status]));
  return next.filter((t) => before.has(t.number) && before.get(t.number) !== t.status).map((t) => t.number);
}

const PR_URL = /\/pull(s|request)?\/\d+|\/pullrequest\/\d+/i;

/** Link de PR do item; `status`/`reverted` só quando vem das entregas (0091). */
export interface PullRequestLink {
  title: string;
  url: string;
  status?: string | null;
  reverted?: boolean;
  deliverable?: WorkDeliverable;
}

/**
 * Links de PR do item. 0091: com entregas `pr` (com URL) no item, são elas (com o estado); senão, como antes — links
 * `pr` + saídas das sub-tarefas que são URL de PR, sem repetir.
 */
export function pullRequestLinks(item: Pick<WorkItem, 'links' | 'tasks' | 'deliverables'> | null | undefined): PullRequestLink[] {
  if (!item) return [];
  const out: PullRequestLink[] = [];
  const seen = new Set<string>();
  const add = (url: string | null | undefined, title: string | null | undefined, d?: WorkDeliverable) => {
    const u = (url ?? '').trim();
    if (!isUrl(u) || seen.has(linkKey(u))) return;
    seen.add(linkKey(u));
    out.push(d
      ? { title: (title ?? '').trim() || u, url: u, status: prStatusOf(d), reverted: !!d.reverted, deliverable: d }
      : { title: (title ?? '').trim() || u, url: u });
  };
  for (const d of item.deliverables ?? []) if (d.kind === 'pr') add(d.url, prShortTitle(d), d);
  if (out.length) return out;
  for (const l of item.links ?? []) if (l.kind === 'pr' || PR_URL.test(l.url ?? '')) add(l.url, l.title);
  // Chamado na Bancada: PRs ligados às sub-tarefas (etapas do plano).
  for (const t of item.tasks ?? []) for (const l of t.links ?? []) if (l?.kind === 'pr') add(l.url, l.title);
  for (const t of item.tasks ?? []) {
    for (const o of outputEntries(t.output)) {
      if (o.url && (PR_URL.test(o.value) || /^pr(url|_url|link)?$/i.test(o.key))) add(o.value, t.title);
    }
  }
  return out;
}

/** Links de branch e outros (não-PR) que as sub-tarefas devolveram. */
export function taskOutputLinks(task: Pick<WorkTask, 'output'>): { key: string; url: string; kind: 'pr' | 'branch' | 'link' }[] {
  return outputEntries(task.output).filter((o) => o.url).map((o) => ({
    key: o.key,
    url: o.value,
    kind: PR_URL.test(o.value) || /^pr/i.test(o.key) ? 'pr' : /branch/i.test(o.key) || /\/tree\/|\/branches|version=GB/i.test(o.value) ? 'branch' : 'link'
  }));
}


// ── Chamado na Bancada: links da sub-tarefa (chamados e PRs) ─────────────────────────────────────────

/** Chave de comparação da URL (sem espaços, barra final nem diferença de caixa) — para não repetir o mesmo link. */
export function linkKey(url: string | null | undefined): string {
  return (url ?? '').trim().replace(/\/+$/, '').toLowerCase();
}

/** Links da sub-tarefa válidos (URL http), sem repetir URL (o primeiro vence); ausente = `[]`. */
export function taskLinks(task: Pick<WorkTask, 'links'> | null | undefined): WorkTaskLink[] {
  const out: WorkTaskLink[] = [];
  const seen = new Set<string>();
  for (const l of task?.links ?? []) {
    if (!l || !isUrl(l.url)) continue;
    const k = linkKey(l.url);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ ...l, url: l.url.trim() });
  }
  return out;
}

/** PR/branch da sub-tarefa (entregas, senão saídas-link — 0091) que não repetem um link dela (o link com status já aparece). */
export function taskExtraOutputLinks(item: Pick<WorkItem, 'deliverables'> | null | undefined, task: Pick<WorkTask, 'number' | 'output' | 'links'>): TaskOutputLink[] {
  const known = new Set(taskLinks(task).map((l) => linkKey(l.url)));
  const seen = new Set<string>();
  return taskDeliverableLinks(item, task).filter((o) => {
    const k = linkKey(o.url);
    if (known.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function taskLinkIcon(kind: string | null | undefined): string {
  return kind === 'ticket' ? 'confirmation_number' : kind === 'pr' ? 'merge' : linkIcon(kind);
}

const TICKET_STATUS: Record<string, StatusLook> = {
  open: { label: 'Aberto', icon: 'hourglass_top', color: '#d29922' },
  resolved: { label: 'Resolvido', icon: 'task_alt', color: '#3fb950' },
  closed: { label: 'Fechado', icon: 'do_not_disturb_on', color: '#8b949e' }
};

const PR_STATUS: Record<string, StatusLook> = {
  open: { label: 'Aberto', icon: 'radio_button_checked', color: '#58a6ff' },
  merged: { label: 'Mesclado', icon: 'merge', color: '#bc8cff' },
  closed: { label: 'Fechado', icon: 'block', color: '#8b949e' }
};

/** Status do link (chamado: Aberto/Resolvido/Fechado · PR: Aberto/Mesclado/Fechado); sem status = aberto. Outros kinds: null. */
export function taskLinkStatusLook(link: Pick<WorkTaskLink, 'kind' | 'status'>): StatusLook | null {
  const map = link.kind === 'ticket' ? TICKET_STATUS : link.kind === 'pr' ? PR_STATUS : null;
  if (!map) return null;
  return map[link.status || 'open'] ?? { ...UNKNOWN, label: link.status || '—' };
}

const CI_LABELS: Record<CiStatus, StatusLook> = {
  pending: { label: 'CI rodando', icon: 'pending', color: '#d29922' },
  success: { label: 'CI ok', icon: 'check_circle', color: '#3fb950' },
  failure: { label: 'CI falhou', icon: 'error', color: '#f85149' }
};

/** CI do PR — só PR aberto com `checksStatus` conhecido. */
export function taskLinkCiLook(link: Pick<WorkTaskLink, 'kind' | 'status' | 'checksStatus'>): StatusLook | null {
  if (link.kind !== 'pr' || (link.status && link.status !== 'open') || !link.checksStatus) return null;
  return CI_LABELS[link.checksStatus] ?? null;
}

/** 0106: cor do pedido de mudanças (laranja — vez de quem trata o card). */
export const CHANGES_REQUESTED_COLOR = '#f0883e';

/** 0106: selo "Mudanças pedidas" — PR aberto com pedido de mudanças valendo. */
export function changesRequestedLook(link: { kind?: string | null; status?: string | null; changesRequested?: number | null } | null | undefined): StatusLook | null {
  if (!link || link.kind !== 'pr' || (link.status && link.status !== 'open') || !link.changesRequested) return null;
  return {
    label: link.changesRequested > 1 ? `Mudanças pedidas (${link.changesRequested})` : 'Mudanças pedidas',
    icon: 'rate_review',
    color: CHANGES_REQUESTED_COLOR,
  };
}

/**
 * Sub-tarefa de chamado que a pessoa acompanha (`kind: ticket`): a da pessoa, ou a do Claude que já espera um chamado
 * (card 79229: "devolver o script no chamado" criada pelo especialista com executor `claude` ficava sem nenhum botão —
 * quem sabe que o chamado foi resolvido é a pessoa). A do Claude ainda gerando o texto do chamado fica de fora.
 */
export function isTicketTask(task: Pick<WorkTask, 'kind' | 'executor'> & Partial<Pick<WorkTask, 'status' | 'links'>> | null | undefined): boolean {
  if (!task || task.kind !== 'ticket') return false;
  return task.executor === 'user' || task.status === 'waiting' || taskLinks(task).some((l) => l.kind === 'ticket');
}

/** O chamado em foco da sub-tarefa: o último aberto; sem aberto, o último anexado. */
export function currentTicket(task: Pick<WorkTask, 'links'> | null | undefined): WorkTaskLink | null {
  const tickets = taskLinks(task).filter((l) => l.kind === 'ticket');
  if (!tickets.length) return null;
  return [...tickets].reverse().find((l) => (l.status || 'open') === 'open') ?? tickets[tickets.length - 1];
}

/**
 * "Já resolvi": sub-tarefa do Claude parada esperando a pessoa (sem acesso, falta credencial, decisão…). Fica de fora a
 * espera que destrava sozinha — chamado aberto (menu do chamado) e PR aberto (merge) — e a sub-tarefa da própria pessoa
 * (Concluir).
 */
export function canResolveWait(task: Pick<WorkTask, 'executor' | 'status' | 'links'> & Partial<Pick<WorkTask, 'waitingOn'>>): boolean {
  if (task.status !== 'waiting' || task.executor === 'user') return false;
  // 0113: esperando a resposta das perguntas — destrava respondendo (o servidor recusava o "Já resolvi").
  if (task.waitingOn === 'answer') return false;
  return !taskLinks(task).some((l) => (l.kind === 'ticket' || l.kind === 'pr') && (l.status || 'open') === 'open');
}

/** Sub-tarefa do item que espera a pessoa destravar (a primeira, pela ordem). */
export function waitingForResolve(item: Pick<WorkItem, 'tasks'> | null | undefined): WorkTask | null {
  return (item?.tasks ?? []).slice().sort((a, b) => a.order - b.order).find((t) => canResolveWait(t)) ?? null;
}

const FINISHED_TASK: ReadonlySet<string> = new Set(['completed', 'skipped', 'cancelled', 'reverted']);

/**
 * Card 78720: sub-tarefa da pessoa em que é a vez dela — em espera, em andamento (78794: o plano a inicia ao passar a
 * vez, ex.: abrir o chamado), ou pendente sem pausa e com as dependências terminadas (sem dependências informadas: as
 * anteriores, pela ordem).
 */
export function personTurnTask(item: Pick<WorkItem, 'tasks'> | null | undefined): WorkTask | null {
  const tasks = item?.tasks ?? [];
  const byNumber = new Map(tasks.map((t) => [t.number, t]));
  return tasks.slice().sort((a, b) => a.order - b.order).find((t) => {
    if (t.executor !== 'user') return false;
    if (t.status === 'waiting' || t.status === 'running') return true;
    if (t.status !== 'pending' || t.held || t.controls?.waitsForHeld) return false;
    const deps = t.controls?.dependsOn;
    return deps ? deps.every((n) => FINISHED_TASK.has(byNumber.get(n)?.status ?? 'completed')) : isTaskTurn(item, t);
  }) ?? null;
}

/**
 * Card 79047: a sub-tarefa é da pessoa e chegou a vez dela (em espera/andamento, ou pendente com as dependências feitas)
 * — fica amarela ("Aguardando você") mesmo antes do plano marcá-la como em andamento.
 */
export function isYourTurn(item: Pick<WorkItem, 'tasks'> | null | undefined, task: Pick<WorkTask, 'number' | 'executor' | 'status'>): boolean {
  if (task.executor !== 'user') return false;
  if (task.status === 'waiting' || task.status === 'running') return true;
  return task.status === 'pending' && personTurnTask(item)?.number === task.number;
}

/** Aparência da sub-tarefa dentro do item: a da pessoa na vez dela vira "Aguardando você" (amarelo). */
export function workTaskLookIn(item: Pick<WorkItem, 'tasks'> | null | undefined, task: WorkTask): StatusLook {
  if (task.held && task.scheduledAt && task.status === 'pending') return workTaskLook(task);
  return isYourTurn(item, task) ? WAITS_FOR_YOU : workTaskLook(task);
}

/** O item aguarda a pessoa: em espera por uma sub-tarefa dela ou por uma que ela precisa destravar. */
export function waitsForPerson(item: Pick<WorkItem, 'status' | 'tasks'> | null | undefined): boolean {
  return item?.status === 'waiting' && (!!waitingForResolve(item) || !!personTurnTask(item));
}

const WAITS_FOR_YOU: StatusLook = { label: 'Aguardando você', icon: 'front_hand', color: '#d29922' };
const WAITS_FOR_MERGE: StatusLook = { label: 'Aguardando o merge', icon: 'merge', color: '#a371f7' };

/** Card 79047: sub-tarefa em espera pelo merge de PR aberto (a primeira, pela ordem) — não é a vez da pessoa. */
export function mergeWaitTask(item: Pick<WorkItem, 'tasks'> | null | undefined): WorkTask | null {
  return (item?.tasks ?? []).slice().sort((a, b) => a.order - b.order)
    .find((t) => t.status === 'waiting' && taskLinks(t).some((l) => l.kind === 'pr' && (l.status || 'open') === 'open')) ?? null;
}

/** PRs abertos que a sub-tarefa espera mesclar ("#31443 edv-solvace -> qa"). */
export function openPrTitles(task: Pick<WorkTask, 'links'> | null | undefined): string[] {
  return taskLinks(task).filter((l) => l.kind === 'pr' && (l.status || 'open') === 'open').map((l) => (l.title ?? '').trim() || 'PR');
}

/**
 * Aparência do status do item — "Aguardando" vira "Aguardando você" quando a vez é da pessoa; 0103: parado esperando um
 * horário (dele ou da sub-tarefa agendada) vira o relógio lilás.
 */
export function itemLook(item: (Pick<WorkItem, 'status' | 'tasks'> & Partial<Pick<WorkItem, 'scheduledAt' | 'parked' | 'nextScheduledAt'>>) | null | undefined): StatusLook {
  if (waitsForPerson(item)) return WAITS_FOR_YOU;
  if (item?.status === 'waiting' && mergeWaitTask(item)) return WAITS_FOR_MERGE;
  return itemScheduleLook(item) ?? itemStatusLook(item?.status);
}
/** Item fechado/cancelado/desfeito (ou desfazendo): a Bancada só mostra. */
const READONLY_ITEM: ReadonlySet<string> = new Set(['completed', 'cancelled', 'reverting', 'reverted']);

/**
 * É a vez da sub-tarefa: rodando/aguardando/falhou, ou pendente com todas as anteriores (pela ordem) finalizadas
 * (concluída, pulada, cancelada ou desfeita).
 */
export function isTaskTurn(item: Pick<WorkItem, 'tasks'> | null | undefined, task: Pick<WorkTask, 'number' | 'order' | 'status'>): boolean {
  if (task.status === 'running' || task.status === 'waiting' || task.status === 'failed') return true;
  if (task.status !== 'pending') return false;
  return (item?.tasks ?? []).filter((t) => t.number !== task.number && t.order < task.order).every((t) => FINISHED_TASK.has(t.status));
}

/** Ações de chamado: `attach` (anexar outro), `resolved`, `closed` (sem resolução) e `open` (reabrir). */
export type TicketAction = 'attach' | TicketStatus;

export const TICKET_ACTION_LABELS: Record<TicketAction, { label: string; icon: string }> = {
  attach: { label: 'Anexar chamado', icon: 'add_link' },
  resolved: { label: 'Marcar como resolvido', icon: 'task_alt' },
  closed: { label: 'Fechado sem resolução', icon: 'do_not_disturb_on' },
  open: { label: 'Reabrir', icon: 'replay' }
};

/** Aviso depois de mudar o status do chamado (snackbar). */
export const TICKET_STATUS_DONE: Record<TicketStatus, string> = {
  resolved: 'chamado resolvido — sub-tarefa concluída',
  closed: 'chamado fechado sem resolução — anexe outro ou conclua a sub-tarefa',
  open: 'chamado reaberto — a sub-tarefa volta a aguardar'
};

/**
 * O que a pessoa pode fazer com o chamado da sub-tarefa agora. Só sub-tarefa de chamado da pessoa, na vez dela e não
 * finalizada, com o item aberto. Sem chamado → anexar; aberto → resolvido/fechado sem resolução; fechado → anexar outro
 * ou reabrir; resolvido (sub-tarefa ainda não concluída) → reabrir.
 */
export function ticketTaskActions(item: Pick<WorkItem, 'status' | 'tasks'> | null | undefined, task: WorkTask | null | undefined): TicketAction[] {
  if (!item || !task || !isTicketTask(task) || READONLY_ITEM.has(item.status)) return [];
  if (FINISHED_TASK.has(task.status) || !isTaskTurn(item, task)) return [];
  const ticket = currentTicket(task);
  switch (ticket ? ticket.status || 'open' : null) {
    case null: return ['attach'];
    case 'open': return ['resolved', 'closed'];
    case 'closed': return ['attach', 'open'];
    case 'resolved': return ['open'];
    default: return ['attach'];
  }
}

/**
 * Rótulo da sub-tarefa pendente que já tem PR (etapa de PR do plano): "PR aberto"/"PR mesclado" no lugar de
 * "Pendente". Null quando não se aplica.
 */
export function taskPrHint(task: Pick<WorkTask, 'status' | 'links'>): string | null {
  if (task.status !== 'pending') return null;
  const prs = taskLinks(task).filter((l) => l.kind === 'pr');
  if (!prs.length) return null;
  if (prs.some((l) => (l.status || 'open') === 'open')) return prs.length > 1 ? 'PRs abertos' : 'PR aberto';
  if (prs.every((l) => l.status === 'merged')) return prs.length > 1 ? 'PRs mesclados' : 'PR mesclado';
  return null;
}

// ── Entregas do item e das sub-tarefas (0091: `WorkDeliverableResponse`) ────────────────────────────

/** Tipos de entrega (o servidor pode mandar outros; a tela mostra como "Link"). */
export type WorkDeliverableKind = 'pr' | 'branch' | 'commit' | 'code' | 'ticket' | 'pr-text' | 'devops-state' | 'comment'
  | 'timeline' | 'hours' | 'notify' | 'doc' | (string & {});
/** auto = gravada pelo servidor · task = output/links da sub-tarefa · plan = etapa do plano · deduced = deduzida dos registros do card. */
export type WorkDeliverableSource = 'auto' | 'task' | 'plan' | 'deduced' | (string & {});
/** Estado do PR (`pr`) ou do chamado (`ticket`); os demais tipos vêm sem estado. */
export type WorkDeliverableStatus = 'open' | 'merged' | 'closed' | 'draft' | 'resolved' | (string & {});

export interface DeliverableCommit {
  sha: string;
  title?: string | null;
}

export interface DeliverableFileStat {
  path: string;
  status?: 'modified' | 'added' | 'removed' | 'renamed' | (string & {}) | null;
  additions?: number | null;
  deletions?: number | null;
}

/** `data` do `pr`. */
export interface PrDeliverableData {
  alreadyExisted?: boolean | null;
  checks?: 'success' | 'failure' | 'pending' | (string & {}) | null;
  checksFailed?: number | null;
  approvals?: number | null;
  /** Contagem (ou `true`) de revisões pedindo alteração. */
  changesRequested?: number | boolean | null;
  isDraft?: boolean | null;
}

/** `data` do `code`/`branch` (cherry-pick incluso). `fileList` vem com até 300 arquivos. */
export interface CodeDeliverableData {
  base?: string | null;
  mergeBase?: string | null;
  commits?: DeliverableCommit[] | null;
  files?: number | null;
  additions?: number | null;
  deletions?: number | null;
  truncated?: boolean | null;
  fileList?: DeliverableFileStat[] | null;
}

export interface CommitDeliverableData { title?: string | null }
export interface TicketDeliverableData { system?: string | null }
export interface DevopsStateDeliverableData { from?: string | null; to?: string | null; action?: string | null }
export interface HoursDeliverableData { hours?: number | string | null }
export interface TimelineDeliverableData { entryId?: string | number | null }

/** Extras por tipo — objeto, nunca nulo (a tela trata ausente como `{}`). */
export type WorkDeliverableData = PrDeliverableData & CodeDeliverableData & CommitDeliverableData & TicketDeliverableData
  & DevopsStateDeliverableData & HoursDeliverableData & TimelineDeliverableData & { [key: string]: unknown };

export interface WorkDeliverable {
  /** Guid da entrega gravada ou sintético (`out:57:pr`, `link:<guid>`, `pr:edv-solvace#123`) — codificar na URL. */
  id: string;
  /** Sub-tarefa (#n); nulo = do item. */
  taskNumber?: number | null;
  kind: WorkDeliverableKind;
  title?: string | null;
  url?: string | null;
  status?: WorkDeliverableStatus | null;
  repository?: string | null;
  /** pr = origem; branch/code/commit = a branch. */
  branch?: string | null;
  /** pr = destino; branch/code = base. */
  target?: string | null;
  number?: number | null;
  sha?: string | null;
  /** timeline/comment/pr-text/notify: texto curto (≤ 600); horas: "1.5". */
  text?: string | null;
  data?: WorkDeliverableData | null;
  source?: WorkDeliverableSource | null;
  reverted?: boolean | null;
  hasDiff?: boolean | null;
  at?: string | null;
}

export interface WorkDeliverableDiffFile {
  path: string;
  previousPath?: string | null;
  status?: 'modified' | 'added' | 'removed' | 'renamed' | (string & {}) | null;
  additions?: number | null;
  deletions?: number | null;
  /** Diff unificado do arquivo; ausente = binário ou grande demais. */
  patch?: string | null;
}

/** `GET WorkItems/{n}/deliverables/{id}/diff`. `error` = o GitHub não respondeu (branch apagada etc.). */
export interface WorkDeliverableDiff {
  source?: 'snapshot' | 'github' | (string & {}) | null;
  repository?: string | null;
  base?: string | null;
  head?: string | null;
  truncated?: boolean | null;
  compareUrl?: string | null;
  files?: WorkDeliverableDiffFile[] | null;
  error?: string | null;
}

const DELIVERABLE_LOOK: Record<string, { label: string; icon: string }> = {
  pr: { label: 'Pull request', icon: 'merge' },
  branch: { label: 'Branch', icon: 'call_split' },
  commit: { label: 'Commit', icon: 'commit' },
  code: { label: 'Código alterado', icon: 'code' },
  ticket: { label: 'Chamado', icon: 'confirmation_number' },
  'pr-text': { label: 'Texto do PR', icon: 'article' },
  'devops-state': { label: 'Card no DevOps', icon: 'swap_horiz' },
  comment: { label: 'Comentário no card', icon: 'chat_bubble_outline' },
  timeline: { label: 'Timeline', icon: 'timeline' },
  hours: { label: 'Horas lançadas', icon: 'schedule' },
  notify: { label: 'Aviso', icon: 'campaign' },
  doc: { label: 'Link', icon: 'link' }
};

export function deliverableLabel(kind: string | null | undefined): string {
  return DELIVERABLE_LOOK[kind ?? '']?.label ?? 'Link';
}

export function deliverableIcon(kind: string | null | undefined): string {
  return DELIVERABLE_LOOK[kind ?? '']?.icon ?? 'link';
}

/** Entregas do item; com `taskNumber`, só as daquela sub-tarefa (sem ele, todas — inclusive as do item). */
export function deliverablesOf(item: Pick<WorkItem, 'deliverables'> | null | undefined, taskNumber?: number | null): WorkDeliverable[] {
  const all = item?.deliverables ?? [];
  if (taskNumber === undefined || taskNumber === null) return all.slice();
  return all.filter((d) => d.taskNumber != null && Number(d.taskNumber) === Number(taskNumber));
}

export type DeliverableGroupKey = 'prs' | 'code' | 'tickets' | 'card' | 'other';

export interface DeliverableGroup {
  key: DeliverableGroupKey;
  label: string;
  icon: string;
  items: WorkDeliverable[];
}

/** Ordem dos grupos da aba Entregas do item; tipo fora da lista → Outros. */
export const DELIVERABLE_GROUPS: readonly { key: DeliverableGroupKey; label: string; icon: string; kinds: readonly string[] }[] = [
  { key: 'prs', label: 'Pull requests', icon: 'merge', kinds: ['pr', 'pr-text'] },
  { key: 'code', label: 'Código e branches', icon: 'code', kinds: ['code', 'branch', 'commit'] },
  { key: 'tickets', label: 'Chamados', icon: 'confirmation_number', kinds: ['ticket'] },
  { key: 'card', label: 'Card', icon: 'style', kinds: ['devops-state', 'comment', 'timeline', 'hours'] },
  { key: 'other', label: 'Outros', icon: 'link', kinds: [] }
];

export function deliverableGroupKey(kind: string | null | undefined): DeliverableGroupKey {
  return DELIVERABLE_GROUPS.find((g) => g.kinds.includes(kind ?? ''))?.key ?? 'other';
}

/** Agrupa na ordem dos grupos (só os que têm entrega), mantendo a ordem do servidor dentro de cada grupo. */
export function groupDeliverables(list: readonly WorkDeliverable[] | null | undefined): DeliverableGroup[] {
  const by = new Map<DeliverableGroupKey, WorkDeliverable[]>();
  for (const d of list ?? []) {
    const k = deliverableGroupKey(d.kind);
    const bucket = by.get(k);
    if (bucket) bucket.push(d); else by.set(k, [d]);
  }
  return DELIVERABLE_GROUPS.filter((g) => by.has(g.key)).map((g) => ({ key: g.key, label: g.label, icon: g.icon, items: by.get(g.key)! }));
}

/** Estado do PR para a tela: `draft` quando o servidor manda `draft` ou `open` com `isDraft`. */
export function prStatusOf(d: Pick<WorkDeliverable, 'status' | 'data'>): string | null {
  const s = `${d.status ?? ''}`.trim().toLowerCase();
  if (s === 'open' && d.data?.isDraft) return 'draft';
  return s || (d.data?.isDraft ? 'draft' : null);
}

const PR_STATUS_LABELS: Record<string, string> = { open: 'Aberto', merged: 'Mesclado', closed: 'Fechado', draft: 'Rascunho' };
const TICKET_STATUS_LABELS: Record<string, string> = { open: 'Aberto', resolved: 'Resolvido', closed: 'Fechado' };

export function prStatusLabel(status: string | null | undefined): string {
  return PR_STATUS_LABELS[`${status ?? ''}`.toLowerCase()] ?? (status || '');
}

export function ticketStatusLabel(status: string | null | undefined): string {
  return TICKET_STATUS_LABELS[`${status ?? ''}`.toLowerCase()] ?? (status || '');
}

/** "PR #4521 · edv-solvace" (sem número: o título ou a URL). */
export function prShortTitle(d: Pick<WorkDeliverable, 'number' | 'repository' | 'title' | 'url'>): string {
  if (d.number != null) return [`PR #${d.number}`, d.repository].filter(Boolean).join(' · ');
  return (d.title ?? '').trim() || (d.url ?? '');
}

/** URLs das entregas (para não repetir os mesmos links na lista antiga de `links`). */
export function deliverableUrls(list: readonly WorkDeliverable[] | null | undefined): Set<string> {
  return new Set((list ?? []).map((d) => (d.url ?? '').trim()).filter((u) => !!u));
}

/** Horas da entrega `hours` (`data.hours` ou o texto "1.5"); nulo quando não dá número. */
export function deliverableHours(d: Pick<WorkDeliverable, 'data' | 'text'>): number | null {
  const raw = d.data?.hours ?? d.text;
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : parseFloat(`${raw}`.replace(',', '.'));
  return isNaN(n) ? null : n;
}

/** "1,5h" (pt-BR). */
export function formatHours(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return '';
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}h`;
}

export function shortSha(sha: string | null | undefined): string {
  return `${sha ?? ''}`.trim().slice(0, 7);
}

/** Link de PR/branch de uma sub-tarefa (sessão de execução). */
export interface TaskOutputLink {
  key: string;
  url: string;
  kind: 'pr' | 'branch' | 'link';
  title?: string | null;
  status?: string | null;
}

/**
 * Links de PR/branch da sub-tarefa (sessão de execução): as entregas `pr`/`branch` dela quando há (com URL); senão os
 * links que a sub-tarefa devolveu no `output` (como antes).
 */
export function taskDeliverableLinks(item: Pick<WorkItem, 'deliverables'> | null | undefined, task: Pick<WorkTask, 'number' | 'output'>): TaskOutputLink[] {
  const seen = new Set<string>();
  const out: TaskOutputLink[] = [];
  for (const d of deliverablesOf(item, task.number)) {
    if ((d.kind !== 'pr' && d.kind !== 'branch') || !isUrl(d.url)) continue;
    const url = d.url.trim();
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(d.kind === 'pr'
      ? { key: 'pr', url, kind: 'pr', title: prShortTitle(d), status: prStatusOf(d) }
      : { key: 'branch', url, kind: 'branch', title: d.branch || d.title || null, status: null });
  }
  return out.length ? out : taskOutputLinks(task);
}
