import { FlowDefinition, FlowExecutor, FlowStage, FlowStageKind, FlowType, FlowView } from './flows-governance.model';

/** 0113: lógica pura da vista Fluxos (agrupar, filtrar, desenhar, validar e editar o rascunho). */

export const FLOW_TYPES: { key: FlowType; label: string }[] = [
  { key: 'bug', label: 'Bug' },
  { key: 'us', label: 'US' },
  { key: 'rca', label: 'RCA' },
];

export const FLOW_KINDS: { key: FlowStageKind; label: string; icon: string }[] = [
  { key: 'task', label: 'Tarefa', icon: 'task_alt' },
  { key: 'code', label: 'Código', icon: 'code' },
  { key: 'pr', label: 'PR', icon: 'merge' },
  { key: 'ticket', label: 'Chamado', icon: 'confirmation_number' },
  { key: 'validation', label: 'Validação', icon: 'fact_check' },
  { key: 'question', label: 'Pergunta', icon: 'help' },
];

/** Cores por quem faz: Claude roxo, pessoa como o "Aguardando você" da Bancada, PRMake sozinho cinza. */
export const FLOW_EXECUTORS: { key: FlowExecutor; label: string; color: string }[] = [
  { key: 'claude', label: 'Claude', color: '#8957e5' },
  { key: 'user', label: 'Pessoa', color: '#d29922' },
  { key: 'auto', label: 'PRMake (automático)', color: '#8b949e' },
];

export function flowTypeLabel(t: FlowType | string): string {
  return FLOW_TYPES.find((x) => x.key === t)?.label ?? t;
}

export function stageIcon(kind: FlowStageKind | string): string {
  return FLOW_KINDS.find((k) => k.key === kind)?.icon ?? 'task_alt';
}

export function executorLook(executor: FlowExecutor | string): { label: string; color: string } {
  const e = FLOW_EXECUTORS.find((x) => x.key === executor) ?? FLOW_EXECUTORS[0];
  return { label: e.label, color: e.color };
}

/** Badge da lista: desligado > personalizado > padrão. */
export function flowBadge(f: Pick<FlowView, 'status' | 'customized' | 'source'>): { label: string; cls: string } {
  if (f.status === 'disabled') return { label: 'desligado', cls: 'badge--off' };
  if (f.customized || f.source === 'custom') return { label: 'personalizado', cls: 'badge--custom' };
  return { label: 'padrão', cls: 'badge--builtin' };
}

function norm(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Busca no título, chave, "quando vale", sinais e etapas; `type` null = todos. */
export function filterFlows(flows: FlowView[], search: string, type: FlowType | null): FlowView[] {
  const q = norm(search).trim();
  return flows.filter((f) => {
    if (type && f.type !== type) return false;
    if (!q) return true;
    const hay = [f.title, f.key, f.when, ...(f.signals ?? []), ...(f.stages ?? []).map((s) => `${s.title} ${s.key}`)].map(norm).join(' ');
    return q.split(/\s+/).every((w) => hay.includes(w));
  });
}

/** Grupos na ordem Bug, US, RCA (só os que têm fluxo), cada um por título. */
export function groupFlows(flows: FlowView[]): { type: FlowType; label: string; flows: FlowView[] }[] {
  return FLOW_TYPES.map((t) => ({
    type: t.key,
    label: t.label,
    flows: flows.filter((f) => f.type === t.key).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')),
  })).filter((g) => g.flows.length > 0);
}

/** Primeira linha (ou frase) curta do "quando vale" para a lista. */
export function shortWhen(when: string | null | undefined, max = 110): string {
  const line = (when ?? '').split('\n')[0].trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

export function blankStage(): FlowStage {
  return { key: '', title: '', kind: 'task', executor: 'claude', unblock: null, devopsState: null, optional: false, notes: null };
}

/** Cópia profunda do fluxo (o editor nunca mexe no que veio da API). */
export function toDraft(f: FlowDefinition): FlowDefinition {
  return {
    key: f.key,
    type: f.type,
    title: f.title ?? '',
    when: f.when ?? '',
    signals: [...(f.signals ?? [])],
    stages: (f.stages ?? []).map((s) => ({ ...blankStage(), ...s })),
    detours: (f.detours ?? []).map((d) => ({ ...d })),
    closing: f.closing ?? null,
  };
}

/** Move a etapa `index` uma posição (`-1` sobe, `+1` desce); fora dos limites não muda. Devolve lista nova. */
export function moveStage<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Acrescenta um sinal (sem repetir, sem vazio). */
export function addSignal(signals: string[], raw: string): string[] {
  const s = raw.trim();
  if (!s || signals.some((x) => x.toLowerCase() === s.toLowerCase())) return signals;
  return [...signals, s];
}

const STAGE_KEY = /^[a-z0-9][a-z0-9*-]*$/;

/** Confere o rascunho antes de gravar (a API valida de novo). Devolve a primeira mensagem de erro, ou null. */
export function validateFlowDraft(f: FlowDefinition): string | null {
  if (!f.title.trim()) return 'Dê um título ao fluxo.';
  if (!f.when.trim()) return 'Diga quando o fluxo vale.';
  if (!FLOW_TYPES.some((t) => t.key === f.type)) return 'Tipo inválido (bug, us ou rca).';
  if (f.stages.length === 0) return 'O fluxo precisa de pelo menos uma etapa.';
  const keys = new Set<string>();
  for (const [i, s] of f.stages.entries()) {
    const n = `Etapa ${i + 1}`;
    const key = s.key.trim();
    if (!s.title.trim()) return `${n}: falta o título.`;
    if (!key) return `${n}: falta a chave (ex.: chamado-*).`;
    if (!STAGE_KEY.test(key)) return `${n}: chave "${key}" inválida — minúsculas, números, hífen e *.`;
    if (keys.has(key)) return `${n}: a chave "${key}" já aparece em outra etapa.`;
    keys.add(key);
    if (!FLOW_KINDS.some((k) => k.key === s.kind)) return `${n}: tipo inválido.`;
    if (!FLOW_EXECUTORS.some((e) => e.key === s.executor)) return `${n}: quem faz inválido.`;
  }
  for (const [i, d] of f.detours.entries()) {
    if (!d.when.trim() || !d.then.trim()) return `Desvio ${i + 1}: preencha o "quando" e o "então".`;
  }
  return null;
}

/** Corpo do PUT: textos aparados, opcionais vazios como null. */
export function cleanFlow(f: FlowDefinition): FlowDefinition {
  const opt = (v: string | null | undefined) => (v ?? '').trim() || null;
  return {
    key: f.key,
    type: f.type,
    title: f.title.trim(),
    when: f.when.trim(),
    signals: f.signals.map((s) => s.trim()).filter(Boolean),
    stages: f.stages.map((s) => ({
      key: s.key.trim(),
      title: s.title.trim(),
      kind: s.kind,
      executor: s.executor,
      unblock: opt(s.unblock),
      devopsState: opt(s.devopsState),
      optional: !!s.optional,
      notes: opt(s.notes),
    })),
    detours: f.detours.map((d) => ({ when: d.when.trim(), then: d.then.trim() })),
    closing: opt(f.closing),
  };
}

/** O rascunho mudou em relação ao gravado? */
export function flowDirty(draft: FlowDefinition | null, saved: FlowDefinition | null): boolean {
  if (!draft || !saved) return false;
  return JSON.stringify(cleanFlow(draft)) !== JSON.stringify(cleanFlow(toDraft(saved)));
}

/** Texto inicial para pedir ao Especialista do PRMake um ajuste no fluxo. */
export function askSpecialistText(f: Pick<FlowDefinition, 'title' | 'key'>): string {
  return `Fluxo ${f.title} (${f.key}): `;
}
