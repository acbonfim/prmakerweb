import {
  SkillOverride, SkillOverrideMode, SkillPreview, SkillSection, SkillSummary, SmartAction, SmartActionsCatalog, SmartGroup, SmartPoint,
  SmartPointSave, TaskKindRow, ToolTemplateRow,
} from './skills-governance.model';

/**
 * 0112: lógica pura das abas Skills e Ações inteligentes da Governança — índice das seções (principais primeiro), texto
 * de uma seção, ajustes de uma seção, prévia antes × depois, rascunho de cada ponto e validação do JSON de uma
 * ferramenta/tipo de sub-tarefa (a API confere de novo; aqui é para avisar antes de gravar).
 */

export const MODE_LABEL: Record<SkillOverrideMode, string> = {
  replace: 'Substituir a seção',
  append: 'Acrescentar no fim da seção',
  add: 'Orientação nova',
};

/** Rótulo curto do modo (selo do ajuste). */
export const MODE_SHORT: Record<SkillOverrideMode, string> = { replace: 'substitui', append: 'acrescenta', add: 'orientação nova' };

export const ORIGIN_LABEL: Record<string, string> = { screen: 'pela tela', specialist: 'pelo Especialista do PRMake' };

export const POINT_KIND_LABEL: Record<string, string> = {
  setting: 'Prompt / texto',
  section: 'Seção de skill',
  orientation: 'Orientação compartilhada',
  tool: 'Ferramenta do especialista',
  kind: 'Tipo de sub-tarefa',
  ref: 'Onde a skill trata disso',
};

/** Sufixo que a API põe no título quando a seção ajustada não existe mais no deploy. */
const MISSING_SUFFIX = /\s*\(ajuste da governança — a seção original não existe mais nesta versão\)\s*$/;
/** Marca que a composição põe no texto vigente antes de cada ajuste. */
const MARKER = /^\s*<!-- governança do PRMake: ajuste A\d+ \(revisão \d+\) -->\s*$/;

export function fold(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Título sem `#`, espaços repetidos nem o sufixo de "seção que sumiu". */
export function cleanHeading(h: string | null | undefined): string {
  return (h ?? '').replace(MISSING_SUFFIX, '').replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim();
}

/** Mesmo título (sem acento/caixa/espaços), como o `SkillMarkdown.Find` da API. */
export function sameHeading(a: string | null | undefined, b: string | null | undefined): boolean {
  return fold(cleanHeading(a).replace(/`/g, ' ')).replace(/\s+/g, ' ').trim() === fold(cleanHeading(b).replace(/`/g, ' ')).replace(/\s+/g, ' ').trim();
}

// ── Lista de skills ────────────────────────────────────────────────────────────────────────────

/** Busca por nome/descrição; as com ajuste primeiro, depois por nome. */
export function filterSkills(list: SkillSummary[], search: string): SkillSummary[] {
  const q = fold(search.trim());
  return list
    .filter((s) => !q || fold(`${s.name} ${s.description}`).includes(q))
    .sort((a, b) => (b.overrides > 0 ? 1 : 0) - (a.overrides > 0 ? 1 : 0) || a.name.localeCompare(b.name));
}

// ── Índice e texto das seções ──────────────────────────────────────────────────────────────────

export interface OutlineRow extends SkillSection {
  /** Chave estável na tela (linha do título). */
  key: string;
  /** Recuo relativo ao menor nível do arquivo (0 = topo). */
  indent: number;
}

export interface SkillOutline {
  /** Seções principais (regras que valem sempre, governança, padrões) — aparecem primeiro, em "Principais regras". */
  main: OutlineRow[];
  /** Todas, na ordem do arquivo. */
  rows: OutlineRow[];
}

export function buildOutline(sections: SkillSection[]): SkillOutline {
  const sorted = [...sections].sort((a, b) => a.line - b.line);
  const min = sorted.reduce((m, s) => Math.min(m, s.level), 9);
  const rows = sorted.map((s) => ({ ...s, key: String(s.line), indent: Math.max(0, s.level - (min === 9 ? 1 : min)) }));
  return { main: rows.filter((r) => r.main), rows };
}

/** Linha final (exclusiva, 1 = primeira) da seção: o próximo título de nível igual ou maior, ou o fim do texto. */
function sectionEnd(sections: SkillSection[], section: SkillSection, totalLines: number): number {
  const next = [...sections].sort((a, b) => a.line - b.line).find((s) => s.line > section.line && s.level <= section.level);
  return next ? next.line : totalLines + 1;
}

/** Tira as marcas `<!-- governança do PRMake: ajuste … -->` (só servem para quem lê a skill instalada). */
export function stripMarkers(text: string): string {
  return text.split('\n').filter((l) => !MARKER.test(l)).join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Markdown da seção (título + corpo + subseções), sem as marcas da governança. */
export function sectionMarkdown(markdown: string, sections: SkillSection[], section: SkillSection | null | undefined): string {
  if (!section) return '';
  const lines = (markdown ?? '').split('\n');
  const end = sectionEnd(sections, section, lines.length);
  return stripMarkers(lines.slice(section.line - 1, end - 1).join('\n')).trim();
}

/** Só o corpo da seção (sem a linha do título) — o ponto de partida de "Substituir a seção". */
export function sectionBody(markdown: string, sections: SkillSection[], section: SkillSection | null | undefined): string {
  if (!section) return '';
  const lines = (markdown ?? '').split('\n');
  const end = sectionEnd(sections, section, lines.length);
  return stripMarkers(lines.slice(section.line, end - 1).join('\n')).trim();
}

/** Ajustes ativos que mexem nesta seção (substituir/acrescentar pelo título; orientação nova pelo próprio título). */
export function overridesOfSection(overrides: SkillOverride[], heading: string | null | undefined): SkillOverride[] {
  if (!heading) return [];
  return overrides.filter((o) => o.status === 'active' && sameHeading(o.heading, heading));
}

/** Ajuste (substituir/acrescentar) já existente para a seção — o editor grava por cima dele (mesmo lugar). */
export function sectionOverride(overrides: SkillOverride[], heading: string | null | undefined): SkillOverride | null {
  return overridesOfSection(overrides, heading).find((o) => o.mode !== 'add') ?? null;
}

// ── Editor de ajuste ───────────────────────────────────────────────────────────────────────────

export interface OverrideDraft {
  id: number | null;
  skills: string[];
  file: string;
  heading: string;
  mode: SkillOverrideMode;
  text: string;
  reason: string;
  expectedRevision: number | null;
}

/**
 * Rascunho para "Ajustar seção": com ajuste existente, parte dele (mesmo modo e texto); sem ajuste, "acrescentar"
 * vazio (o mais seguro: não apaga nada do deploy).
 */
export function sectionDraft(skill: string, file: string, heading: string, existing: SkillOverride | null): OverrideDraft {
  return existing
    ? { id: existing.id, skills: existing.skills, file, heading: existing.heading, mode: existing.mode, text: existing.text, reason: '',
        expectedRevision: existing.revision }
    : { id: null, skills: [skill], file, heading: cleanHeading(heading), mode: 'append', text: '', reason: '', expectedRevision: null };
}

export function orientationDraft(skill: string, file: string): OverrideDraft {
  return { id: null, skills: [skill], file, heading: '', mode: 'add', text: '', reason: '', expectedRevision: null };
}

export function validateDraft(d: OverrideDraft | null): string | null {
  if (!d) return null;
  if (!d.skills.length) return 'Escolha ao menos uma skill.';
  if (!d.heading.trim()) return d.mode === 'add' ? 'Dê um título à orientação nova.' : 'Escolha a seção.';
  if (!d.text.trim()) return 'Escreva o texto do ajuste.';
  if (!d.reason.trim()) return 'Diga o motivo (fica no histórico).';
  return null;
}

export interface PreviewRow extends SkillPreview {
  /** `new` = a seção passa a existir; `changed` = muda; `same` = sem diferença; `missing` = a seção não foi achada. */
  change: 'new' | 'changed' | 'same' | 'missing';
}

/** Prévia por skill: o antes e o depois da seção (sem as marcas), com o tipo da mudança. */
export function previewRows(preview: SkillPreview[]): PreviewRow[] {
  return preview.map((p) => {
    const before = p.before == null ? null : stripMarkers(p.before).trim();
    const after = p.after == null ? null : stripMarkers(p.after).trim();
    const change: PreviewRow['change'] = after == null ? 'missing' : before == null ? 'new' : before === after ? 'same' : 'changed';
    return { ...p, before, after, change };
  });
}

// ── Ações inteligentes ─────────────────────────────────────────────────────────────────────────

export interface ActionGroup {
  key: string;
  title: string;
  actions: SmartAction[];
}

/** Ações agrupadas na ordem dos grupos do catálogo; grupo desconhecido vai para "Outras". */
export function groupActions(catalog: SmartActionsCatalog | null, search = ''): ActionGroup[] {
  if (!catalog) return [];
  const q = fold(search.trim());
  const visible = catalog.actions.filter((a) => !q || fold(`${a.name} ${a.description} ${a.key} ${a.points.map((p) => p.label).join(' ')}`).includes(q));
  const known = new Set(catalog.groups.map((g) => g.key));
  const groups: SmartGroup[] = [...catalog.groups, ...(visible.some((a) => !known.has(a.group)) ? [{ key: '', title: 'Outras' }] : [])];
  return groups
    .map((g) => ({ key: g.key, title: g.title, actions: visible.filter((a) => (g.key ? a.group === g.key : !known.has(a.group))) }))
    .filter((g) => g.actions.length > 0);
}

export interface PointDraft {
  value: string;
  mode: SkillOverrideMode;
  skills: string[];
  reason: string;
}

/** Rascunho inicial do editor de um ponto, a partir do que a API devolveu. */
export function pointDraft(p: SmartPoint): PointDraft {
  switch (p.kind) {
    case 'section':
      return {
        value: p.overrideText ?? '',
        mode: p.override && p.override.status === 'active' && p.override.mode !== 'add' ? p.override.mode : 'append',
        skills: p.skill ? [p.skill] : [],
        reason: '',
      };
    case 'orientation':
      return { value: p.value ?? '', mode: 'add', skills: [...(p.skills ?? p.defaultSkills ?? [])], reason: '' };
    default:
      // Configuração: só o valor gravado (sem chave = vale o padrão, campo vazio).
      return { value: p.exists ? p.value ?? '' : '', mode: 'replace', skills: [], reason: '' };
  }
}

/** O que o rascunho muda em relação ao ponto lido (para habilitar "Gravar"). */
export function pointDirty(p: SmartPoint, d: PointDraft): boolean {
  const start = pointDraft(p);
  return d.value !== start.value || d.mode !== start.mode || [...d.skills].sort().join(',') !== [...start.skills].sort().join(',');
}

export function validatePointDraft(p: SmartPoint, d: PointDraft): string | null {
  if (!d.value.trim()) return p.kind === 'setting' ? 'Texto vazio: use "Voltar ao padrão" para usar o padrão.' : 'Escreva o texto.';
  if (p.kind === 'orientation' && !d.skills.length) return 'Escolha ao menos uma skill.';
  if (!d.reason.trim()) return 'Diga o motivo (fica no histórico).';
  return null;
}

/**
 * Corpo do `PUT smart-actions/points`. Configuração: `expected` = o valor lido (null = a chave não existia), para a API
 * recusar se outra pessoa mudou depois. Seção/orientação: `expectedRevision` = a revisão do ajuste lido.
 */
export function pointSaveBody(p: SmartPoint, d: PointDraft): SmartPointSave {
  const base = { id: p.id, reset: false, reason: d.reason.trim() };
  switch (p.kind) {
    case 'setting':
      return { ...base, value: d.value, expected: p.exists ? p.value ?? null : null, hasExpected: true };
    case 'section':
      return { ...base, value: d.value, mode: d.mode === 'add' ? 'append' : d.mode, hasExpected: false, expectedRevision: p.override?.revision ?? null };
    default:
      return { ...base, value: d.value, skills: d.skills, hasExpected: false, expectedRevision: p.override?.revision ?? null };
  }
}

/** "Voltar ao padrão" / "Voltar ao texto da skill" / "Remover orientação". */
export function pointResetBody(p: SmartPoint, reason: string): SmartPointSave {
  return {
    id: p.id, reset: true, reason: reason.trim() || 'Voltou ao padrão pela tela.',
    ...(p.kind === 'setting' ? { expected: p.exists ? p.value ?? null : null, hasExpected: true } : { hasExpected: false }),
  };
}

// ── Ferramentas e tipos de sub-tarefa ──────────────────────────────────────────────────────────

export interface JsonCheck<T> {
  value: T | null;
  error: string | null;
}

/** JSON de um objeto (não lista nem valor solto). */
export function parseJsonObject(text: string): JsonCheck<Record<string, unknown>> {
  if (!text.trim()) return { value: null, error: 'JSON vazio.' };
  try {
    const v = JSON.parse(text) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { value: null, error: 'O JSON precisa ser um objeto ({ … }).' };
    return { value: v as Record<string, unknown>, error: null };
  } catch (e) {
    return { value: null, error: `JSON inválido: ${(e as Error).message}` };
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Confere uma ferramenta como a API (`SmartActionsService.ValidateTemplate`): título, sub-tarefas com título e tipo existente. */
export function validateTool(text: string, kinds: string[] = []): JsonCheck<Record<string, unknown>> {
  const parsed = parseJsonObject(text);
  if (!parsed.value) return parsed;
  const t = parsed.value;
  const fail = (error: string) => ({ value: null, error });
  if (!str(t['title'])) return fail('Informe o título (title) da ferramenta.');
  const tasks = t['tasks'];
  if (!Array.isArray(tasks) || !tasks.length) return fail('A ferramenta precisa de ao menos uma sub-tarefa (tasks).');
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i] as Record<string, unknown> | null;
    if (!task || typeof task !== 'object' || Array.isArray(task)) return fail(`Sub-tarefa ${i + 1}: precisa ser um objeto.`);
    if (!str(task['title'])) return fail(`Sub-tarefa ${i + 1}: informe o título.`);
    const kind = str(task['kind']);
    if (!kind) return fail(`Sub-tarefa ${i + 1}: informe o tipo (kind).`);
    if (kinds.length && !kinds.includes(kind)) return fail(`Sub-tarefa ${i + 1}: o tipo '${kind}' não existe (tipos de sub-tarefa).`);
  }
  if (t['ask'] != null && !Array.isArray(t['ask'])) return fail('ask é uma lista de perguntas.');
  if (t['when'] != null && (typeof t['when'] !== 'object' || Array.isArray(t['when']))) return fail('when é um objeto ({type, flow, repoKinds, states}).');
  return parsed;
}

/** Confere um tipo de sub-tarefa (rótulo, executor claude/user, params lista). */
export function validateKind(text: string): JsonCheck<Record<string, unknown>> {
  const parsed = parseJsonObject(text);
  if (!parsed.value) return parsed;
  const k = parsed.value;
  if (!str(k['label'])) return { value: null, error: 'Informe o rótulo (label) do tipo.' };
  const ex = k['executor'];
  if (ex != null && ex !== 'claude' && ex !== 'user') return { value: null, error: 'executor: claude ou user.' };
  if (k['params'] != null && !Array.isArray(k['params'])) return { value: null, error: 'params é uma lista.' };
  return parsed;
}

/** Chave de ferramenta/tipo como a API aceita (minúsculas, números e hífen). */
export function validKey(key: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,59}$/.test(key.trim());
}

/** Campos do formulário da ferramenta, lidos do JSON (o JSON é a fonte; o formulário só reescreve estes campos). */
export interface ToolFields {
  title: string;
  description: string;
  group: string;
  disabled: boolean;
}

export function toolFields(obj: Record<string, unknown> | null): ToolFields | null {
  if (!obj) return null;
  return { title: str(obj['title']), description: str(obj['description']), group: str(obj['group']), disabled: obj['disabled'] === true };
}

/** Reescreve um campo no JSON (null = o JSON está inválido; arrume o JSON antes). `disabled: false` tira a chave. */
export function patchJson(text: string, patch: Record<string, unknown>): string | null {
  const parsed = parseJsonObject(text);
  if (!parsed.value) return null;
  const next: Record<string, unknown> = { ...parsed.value };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || (k === 'disabled' && v === false) || v === '') delete next[k];
    else next[k] = v;
  }
  return JSON.stringify(next, null, 2);
}

/** Esqueleto de uma ferramenta nova (uma sub-tarefa manual), para a pessoa completar. */
export function newToolJson(key: string): string {
  return JSON.stringify({ key, title: '', description: '', group: 'outros', tasks: [{ title: '', kind: 'manual' }] }, null, 2);
}

export function newKindJson(kind: string): string {
  return JSON.stringify({ kind, label: '', executor: 'claude', description: '' }, null, 2);
}

export function filterTools(list: ToolTemplateRow[], search: string): ToolTemplateRow[] {
  const q = fold(search.trim());
  return list.filter((t) => !q || fold(`${t.key} ${t.title} ${t.description} ${t.group} ${t.actions.join(' ')}`).includes(q));
}

export function filterKinds(list: TaskKindRow[], search: string): TaskKindRow[] {
  const q = fold(search.trim());
  return list.filter((k) => !q || fold(`${k.kind} ${k.label} ${k.description}`).includes(q));
}

// ── Erros da API ───────────────────────────────────────────────────────────────────────────────

/** Mensagem da API (`{ error }` dos controllers 0112, `{ message }` dos outros) ou o texto padrão. */
export function govApiError(err: unknown, fallback: string): string {
  const e = err as { error?: unknown; status?: number } | null;
  const body = e?.error;
  if (body && typeof body === 'object') {
    for (const k of ['error', 'message', 'title']) {
      const v = (body as Record<string, unknown>)[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
  }
  if (typeof body === 'string' && body.trim() && body.length < 300 && !body.trim().startsWith('<')) return body.trim();
  if (e?.status === 403) return 'Só administradores gravam ajustes.';
  return fallback;
}

export function isConflict(err: unknown): boolean {
  return (err as { status?: number } | null)?.status === 409;
}
