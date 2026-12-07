import type { PmComboOption } from '../components/pm-combo/pm-combo.logic';

/**
 * 0122 — Grupos do Teams: tipos do contrato `api/v1/TeamsGroups` (features/0122/plan.md) e a lógica pura das telas
 * (situação do grupo, opções das comboboxes, bloqueios da remoção, cores do título, variáveis, sub-tarefa de mensagem,
 * escolha do grupo no pedido de aprovação). Sem Angular (testável direto em teams-groups.logic.spec.ts).
 */

// ── Contrato ──────────────────────────────────────────────────────────────────────────────────

export interface TeamsGroup {
  id: number;
  name: string;
  description?: string | null;
  active: boolean;
  /** Tem a URL do Workflow. */
  configured: boolean;
  /** Ativo + URL válida: entra nas escolhas. */
  available: boolean;
  /** Sugestão semeada (ainda sem URL, em geral). */
  suggested?: boolean;
  webhookMasked?: string | null;
  /** URL inteira: só para quem pode editar. */
  webhookUrl?: string | null;
  defaultTemplateId?: number | null;
  defaultTemplateName?: string | null;
  canEdit: boolean;
  createdByName?: string | null;
  createdAt?: string | null;
  updatedByName?: string | null;
  updatedAt?: string | null;
  lastSentAt?: string | null;
  lastError?: string | null;
  openTasks?: number | null;
  /** É o grupo do envio automático (Configurações → Teams). */
  approvalDefault?: boolean;
}

export interface TeamsGroupRequest {
  name: string;
  description?: string | null;
  /** No PUT, null/"" mantém a URL gravada. */
  webhookUrl?: string | null;
  active: boolean;
  defaultTemplateId?: number | null;
}

/** O que impede apagar o grupo (409). */
export interface TeamsGroupBlocker {
  card?: string | null;
  itemNumber?: number | null;
  taskNumber?: number | null;
  title?: string | null;
  status?: string | null;
  scheduledAt?: string | null;
  recurring?: boolean | null;
}

export interface TeamsGroupDeleteConflict {
  error: string;
  blockers: TeamsGroupBlocker[];
}

export type TeamsTitleColor = 'Default' | 'Dark' | 'Light' | 'Accent' | 'Good' | 'Warning' | 'Attention';

export interface TeamsTemplate {
  /** null = modelo do sistema (`pr-approval`). */
  id: number | null;
  key?: string | null;
  name: string;
  description?: string | null;
  title?: string | null;
  body?: string | null;
  buttonText?: string | null;
  buttonUrl?: string | null;
  titleColor?: TeamsTitleColor | string | null;
  active: boolean;
  suggested?: boolean;
  system?: boolean;
  groupIds?: number[] | null;
  canEdit: boolean;
  createdByName?: string | null;
  updatedAt?: string | null;
}

export interface TeamsTemplateRequest {
  name: string;
  description?: string | null;
  title?: string | null;
  body?: string | null;
  buttonText?: string | null;
  buttonUrl?: string | null;
  titleColor?: string | null;
  active: boolean;
  groupIds: number[];
}

export interface TeamsVariable {
  key: string;
  description?: string | null;
}

export interface TeamsPreviewRequest {
  templateId?: number | null;
  title?: string | null;
  body?: string | null;
  buttonText?: string | null;
  buttonUrl?: string | null;
  titleColor?: string | null;
  message?: string | null;
  card?: string | null;
}

export interface TeamsPreview {
  title?: string | null;
  body?: string | null;
  buttonText?: string | null;
  buttonUrl?: string | null;
  titleColor?: string | null;
}

export interface TeamsSendRequest {
  groupId: number;
  templateId?: number | null;
  title?: string | null;
  message?: string | null;
  card?: string | null;
}

export interface TeamsSendResult {
  sent: boolean;
  groupName?: string | null;
}

export interface TeamsLogEntry {
  id: number;
  groupId?: number | null;
  groupName?: string | null;
  templateName?: string | null;
  title?: string | null;
  card?: string | null;
  itemNumber?: number | null;
  taskNumber?: number | null;
  sentByName?: string | null;
  sentAt?: string | null;
  success: boolean;
  error?: string | null;
}

/** Saída da sub-tarefa `teams-message` enviada (`output.teams`). */
export interface TeamsTaskOutput {
  groupId?: number | string | null;
  groupName?: string | null;
  sentAt?: string | null;
  prs: { number?: number | string | null; url?: string | null }[];
}

// ── Constantes ────────────────────────────────────────────────────────────────────────────────

/** Kind da sub-tarefa de mensagem no Teams (executada pelo servidor). */
export const TEAMS_TASK_KIND = 'teams-message';
/** Chave do modelo do sistema (pedido de aprovação de PR). */
export const PR_APPROVAL_TEMPLATE = 'pr-approval';
export const PR_APPROVAL_TEMPLATE_NAME = 'Pedido de aprovação de PR';
export const NO_TEMPLATE_LABEL = 'Sem modelo';
/** Quem executa a sub-tarefa de mensagem. */
export const TEAMS_TASK_EXECUTOR_LABEL = 'PRMake (automático)';

/** Passo a passo para pegar a URL do Workflow no Teams. */
export const WEBHOOK_HELP_STEPS: readonly string[] = [
  'No Teams, abra o chat ou o grupo que vai receber as mensagens.',
  'Clique em "…" (mais opções) e escolha Workflows.',
  'Escolha "Enviar alertas de webhook para um chat" e conclua o assistente.',
  'Copie a URL que o Teams mostra no fim e cole aqui.'
];

export interface TitleColorOption {
  value: TeamsTitleColor;
  label: string;
  /** Cor na prévia (tema escuro do Teams). */
  css: string;
}

export const TITLE_COLORS: readonly TitleColorOption[] = [
  { value: 'Default', label: 'Padrão', css: 'var(--cc-text-1, #e6edf3)' },
  { value: 'Dark', label: 'Escura', css: '#8b949e' },
  { value: 'Light', label: 'Clara', css: '#ffffff' },
  { value: 'Accent', label: 'Destaque (azul)', css: '#6cb6ff' },
  { value: 'Good', label: 'Verde', css: '#3fb950' },
  { value: 'Warning', label: 'Amarela', css: '#d29922' },
  { value: 'Attention', label: 'Vermelha', css: '#f85149' }
];

/** Cor CSS do título na prévia (desconhecida = padrão). */
export function titleColorCss(color: string | null | undefined): string {
  const c = `${color ?? ''}`.trim().toLowerCase();
  return (TITLE_COLORS.find((x) => x.value.toLowerCase() === c) ?? TITLE_COLORS[0]).css;
}

// ── Grupos ────────────────────────────────────────────────────────────────────────────────────

export type ChipTone = 'ok' | 'off' | 'warn' | 'info' | 'accent';

export interface GroupChip {
  label: string;
  tone: ChipTone;
  icon: string;
  tooltip?: string;
}

/** Selos da situação do grupo na lista. */
export function groupChips(g: Pick<TeamsGroup, 'active' | 'configured' | 'suggested' | 'approvalDefault'>): GroupChip[] {
  const chips: GroupChip[] = [];
  chips.push(g.active
    ? { label: 'Ativo', tone: 'ok', icon: 'check_circle' }
    : { label: 'Inativo', tone: 'off', icon: 'pause_circle', tooltip: 'Não aparece nas escolhas até ser ativado.' });
  if (!g.configured) chips.push({ label: 'Sem URL do Workflow', tone: 'warn', icon: 'link_off', tooltip: 'Cole a URL do Workflow do Teams para o grupo poder receber mensagens.' });
  if (g.suggested) chips.push({ label: 'Sugestão', tone: 'info', icon: 'lightbulb', tooltip: 'Grupo sugerido pelo PRMake — ajuste o nome e cole a URL do Workflow.' });
  if (g.approvalDefault) chips.push({ label: 'Grupo da aprovação automática', tone: 'accent', icon: 'verified', tooltip: 'Recebe o pedido de aprovação dos PRs (Configurações → Teams).' });
  return chips;
}

/** Grupos na ordem da lista: disponíveis primeiro, depois por nome. */
export function sortGroups(groups: readonly TeamsGroup[] | null | undefined): TeamsGroup[] {
  return [...(groups ?? [])].sort((a, b) =>
    Number(!!b.available) - Number(!!a.available) || `${a.name}`.localeCompare(`${b.name}`, 'pt-BR', { sensitivity: 'base' }));
}

/**
 * Opções da combobox de grupos — só os disponíveis (ativo + URL), a não ser que `includeUnavailable`. O valor é o id
 * em texto. Um valor atual que não está entre os disponíveis entra marcado, para não sumir da tela.
 */
export function groupOptions(groups: readonly TeamsGroup[] | null | undefined, opts: { includeUnavailable?: boolean; current?: string | number | null; currentName?: string | null } = {}): PmComboOption[] {
  const list = sortGroups(groups).filter((g) => opts.includeUnavailable || g.available);
  const out: PmComboOption[] = list.map((g) => ({
    value: `${g.id}`,
    label: g.name,
    hint: g.approvalDefault ? 'aprovação automática' : (g.available ? null : (!g.active ? 'inativo' : 'sem URL')),
    icon: 'forum',
    color: g.available ? null : '#d29922',
    keywords: g.description ?? null
  }));
  const cur = `${opts.current ?? ''}`.trim();
  if (cur && !out.some((o) => o.value === cur)) {
    const known = (groups ?? []).find((g) => `${g.id}` === cur);
    out.push({ value: cur, label: known?.name || opts.currentName || `Grupo ${cur}`, hint: 'indisponível', icon: 'forum', color: '#d29922' });
  }
  return out;
}

/** Nome do grupo pelo id (texto ou número); senão o `fallback`. */
export function groupNameOf(groups: readonly Pick<TeamsGroup, 'id' | 'name'>[] | null | undefined, id: string | number | null | undefined, fallback?: string | null): string {
  const v = `${id ?? ''}`.trim();
  if (!v) return '';
  return (groups ?? []).find((g) => `${g.id}` === v)?.name || fallback || `Grupo ${v}`;
}

/** Id numérico a partir do texto da combobox (vazio/inválido = null). */
export function toId(value: string | number | null | undefined): number | null {
  const v = `${value ?? ''}`.trim();
  if (!/^\d+$/.test(v)) return null;
  return Number(v);
}

/** O valor salvo na configuração (`ApprovalGroupId`) aponta para um grupo disponível? */
export function isAvailableGroup(groups: readonly TeamsGroup[] | null | undefined, id: string | number | null | undefined): boolean {
  const v = `${id ?? ''}`.trim();
  return !!v && (groups ?? []).some((g) => `${g.id}` === v && g.available);
}

// ── Formulário do grupo ───────────────────────────────────────────────────────────────────────

export interface GroupDraft {
  name: string;
  description: string;
  webhookUrl: string;
  active: boolean;
  defaultTemplateId: string | null;
}

export function groupDraft(g?: TeamsGroup | null): GroupDraft {
  return {
    name: g?.name ?? '',
    description: g?.description ?? '',
    webhookUrl: g?.webhookUrl ?? '',
    active: g ? !!g.active : true,
    defaultTemplateId: g?.defaultTemplateId != null ? `${g.defaultTemplateId}` : null
  };
}

/** Motivo de não poder salvar o grupo (null = pode). */
export function groupDraftError(d: GroupDraft): string | null {
  if (!d.name.trim()) return 'Informe o nome do grupo.';
  if (d.name.trim().length > 120) return 'O nome pode ter até 120 caracteres.';
  const url = d.webhookUrl.trim();
  if (url && !/^https:\/\/\S+$/i.test(url)) return 'A URL do Workflow começa com https:// (copie a URL inteira que o Teams mostra).';
  return null;
}

/** Corpo do POST/PUT do grupo (URL vazia no PUT = mantém a gravada). */
export function groupRequest(d: GroupDraft): TeamsGroupRequest {
  return {
    name: d.name.trim(),
    description: d.description.trim() || null,
    webhookUrl: d.webhookUrl.trim() || null,
    active: d.active,
    defaultTemplateId: toId(d.defaultTemplateId)
  };
}

// ── Remoção ───────────────────────────────────────────────────────────────────────────────────

const TASK_STATUS_TEXT: Record<string, string> = {
  pending: 'pendente',
  queued: 'na fila',
  running: 'rodando',
  waiting: 'aguardando',
  failed: 'com falha',
  held: 'pausada',
  scheduled: 'agendada',
  recurring: 'recorrente',
  completed: 'concluída',
  skipped: 'pulada',
  cancelled: 'cancelada'
};

export function taskStatusText(status: string | null | undefined): string {
  const s = `${status ?? ''}`.trim().toLowerCase();
  return TASK_STATUS_TEXT[s] ?? s;
}

/** Data curta dd/MM HH:mm (sem fuso: o servidor manda sem `Z`, já no horário local). */
export function shortWhen(iso: string | null | undefined): string {
  const v = `${iso ?? ''}`.trim();
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  const p = (n: number) => `${n}`.padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Uma linha do bloqueio: "Card 78123 · item #4 · sub-tarefa #12". */
export function blockerWhere(b: TeamsGroupBlocker): string {
  const parts: string[] = [];
  if (b.card) parts.push(`Card ${b.card}`);
  if (b.itemNumber != null) parts.push(`item #${b.itemNumber}`);
  if (b.taskNumber != null) parts.push(`sub-tarefa #${b.taskNumber}`);
  return parts.join(' · ') || 'Configurações';
}

/** Situação do bloqueio: "pendente", "agendada para 10/12 14:00", "recorrente"... */
export function blockerState(b: TeamsGroupBlocker): string {
  const parts: string[] = [];
  const st = taskStatusText(b.status);
  if (st) parts.push(st);
  if (b.scheduledAt) parts.push(`agendada para ${shortWhen(b.scheduledAt)}`);
  if (b.recurring && !parts.includes('recorrente')) parts.push('recorrente');
  return parts.join(', ');
}

/** Lê o 409 do DELETE (corpo `{error, blockers}`); outro erro = null. */
export function parseDeleteConflict(err: unknown): TeamsGroupDeleteConflict | null {
  const e = err as { status?: number; error?: unknown } | null;
  if (!e || e.status !== 409) return null;
  const body = (e.error && typeof e.error === 'object' ? e.error : {}) as { error?: unknown; message?: unknown; blockers?: unknown };
  const blockers = Array.isArray(body.blockers) ? (body.blockers as TeamsGroupBlocker[]) : [];
  const error = `${body.error ?? body.message ?? ''}`.trim() || 'O grupo está em uso e não pode ser removido agora.';
  return { error, blockers };
}

/** Mensagem do erro HTTP (corpo `{error}`, texto, ou o padrão). */
export function teamsApiError(err: unknown, fallback: string): string {
  const e = err as { status?: number; error?: unknown; message?: unknown } | null;
  if (!e) return fallback;
  if (e.status === 0) return `${fallback} Sem conexão com o servidor.`;
  if (e.status === 403) return 'Você não tem permissão para isso (só quem criou ou um administrador).';
  const body = e.error as { error?: unknown; message?: unknown; detail?: unknown; title?: unknown } | string | null | undefined;
  if (typeof body === 'string' && body.trim() && !body.trim().startsWith('<')) return body.trim();
  if (body && typeof body === 'object') {
    const text = body.error ?? body.message ?? body.detail;
    if (typeof text === 'string' && text.trim()) return text.trim();
  }
  return fallback;
}

// ── Modelos ───────────────────────────────────────────────────────────────────────────────────

/** Valor do modelo na combobox/parâmetro: o id, ou a chave do modelo do sistema. */
export function templateValue(t: Pick<TeamsTemplate, 'id' | 'key'>): string {
  return t.id != null ? `${t.id}` : `${t.key ?? PR_APPROVAL_TEMPLATE}`;
}

/** Nome do modelo pelo valor (vazio = "Sem modelo"). */
export function templateNameOf(templates: readonly TeamsTemplate[] | null | undefined, value: string | number | null | undefined): string {
  const v = `${value ?? ''}`.trim();
  if (!v) return NO_TEMPLATE_LABEL;
  const found = (templates ?? []).find((t) => templateValue(t) === v);
  if (found) return found.name;
  if (v === PR_APPROVAL_TEMPLATE) return PR_APPROVAL_TEMPLATE_NAME;
  return `Modelo ${v}`;
}

/** O modelo vale para o grupo: ligado a ele, ou sem grupo ligado (vale para todos). */
export function templateFitsGroup(t: Pick<TeamsTemplate, 'groupIds'>, groupId: string | number | null | undefined): boolean {
  const g = `${groupId ?? ''}`.trim();
  const ids = t.groupIds ?? [];
  return !g || !ids.length || ids.some((x) => `${x}` === g);
}

/**
 * Opções da combobox de modelos: os ativos que valem para o grupo (os ligados a ele primeiro, com a dica "deste
 * grupo"), sem o do sistema (a não ser `includeSystem`). Um valor atual fora da lista entra para não sumir.
 */
export function templateOptions(templates: readonly TeamsTemplate[] | null | undefined, opts: { groupId?: string | number | null; includeSystem?: boolean; current?: string | null } = {}): PmComboOption[] {
  const g = `${opts.groupId ?? ''}`.trim();
  const list = (templates ?? []).filter((t) => t.active && (opts.includeSystem || !t.system) && templateFitsGroup(t, g));
  const linked = (t: TeamsTemplate) => !!g && (t.groupIds ?? []).some((x) => `${x}` === g);
  list.sort((a, b) => Number(linked(b)) - Number(linked(a)) || `${a.name}`.localeCompare(`${b.name}`, 'pt-BR', { sensitivity: 'base' }));
  const out: PmComboOption[] = list.map((t) => ({
    value: templateValue(t),
    label: t.name,
    hint: t.system ? 'do sistema' : linked(t) ? 'deste grupo' : null,
    icon: t.system ? 'verified' : 'article',
    keywords: `${t.description ?? ''} ${t.title ?? ''}`
  }));
  const cur = `${opts.current ?? ''}`.trim();
  if (cur && !out.some((o) => o.value === cur)) out.push({ value: cur, label: templateNameOf(templates, cur), icon: 'article', hint: 'fora da lista' });
  return out;
}

export interface TemplateDraft {
  name: string;
  description: string;
  title: string;
  body: string;
  buttonText: string;
  buttonUrl: string;
  titleColor: string;
  active: boolean;
  groupIds: string[];
}

export function templateDraft(t?: TeamsTemplate | null, groupId?: string | number | null): TemplateDraft {
  return {
    name: t?.name ?? '',
    description: t?.description ?? '',
    title: t?.title ?? '',
    body: t?.body ?? '',
    buttonText: t?.buttonText ?? '',
    buttonUrl: t?.buttonUrl ?? '',
    titleColor: t?.titleColor || 'Default',
    active: t ? !!t.active : true,
    groupIds: t ? (t.groupIds ?? []).map((x) => `${x}`) : (groupId != null && `${groupId}` ? [`${groupId}`] : [])
  };
}

export function templateDraftError(d: TemplateDraft): string | null {
  if (!d.name.trim()) return 'Informe o nome do modelo.';
  if (!d.title.trim() && !d.body.trim()) return 'Escreva o título ou o texto da mensagem.';
  if (d.buttonText.trim() && !d.buttonUrl.trim()) return 'O botão precisa de um link (ou deixe o texto do botão vazio).';
  if (d.buttonUrl.trim() && !/^(https?:\/\/|\{)/i.test(d.buttonUrl.trim())) return 'O link do botão começa com https:// (ou é uma variável, como {cardUrl}).';
  return null;
}

export function templateRequest(d: TemplateDraft): TeamsTemplateRequest {
  return {
    name: d.name.trim(),
    description: d.description.trim() || null,
    title: d.title.trim() || null,
    body: d.body.trim() || null,
    buttonText: d.buttonText.trim() || null,
    buttonUrl: d.buttonUrl.trim() || null,
    titleColor: d.titleColor || 'Default',
    active: d.active,
    groupIds: d.groupIds.map(toId).filter((x): x is number => x !== null)
  };
}

/** `{chave}` da variável (a chave pode já vir com as chaves). */
export function variableToken(key: string): string {
  const k = `${key ?? ''}`.trim();
  return /^\{.*\}$/.test(k) ? k : `{${k}}`;
}

/** Insere o texto na posição do cursor (substitui a seleção) — devolve o texto novo e onde o cursor fica. */
export function insertAtCursor(text: string | null | undefined, insert: string, start?: number | null, end?: number | null): { text: string; caret: number } {
  const t = text ?? '';
  const s = start == null || start < 0 || start > t.length ? t.length : start;
  const e = end == null || end < s || end > t.length ? s : end;
  return { text: t.slice(0, s) + insert + t.slice(e), caret: s + insert.length };
}

// ── Sub-tarefa de mensagem ────────────────────────────────────────────────────────────────────

/** Situações em que o grupo da sub-tarefa ainda pode ser trocado (antes do envio, ou depois de falhar). */
const TEAMS_EDITABLE: ReadonlySet<string> = new Set(['pending', 'failed', 'waiting', 'held', 'scheduled']);

export function canEditTeamsTask(task: { kind?: string | null; status?: string | null; held?: boolean | null; scheduledAt?: string | null } | null | undefined): boolean {
  if (!task || task.kind !== TEAMS_TASK_KIND) return false;
  return TEAMS_EDITABLE.has(`${task.status ?? ''}`) || !!task.held || !!task.scheduledAt && task.status !== 'completed';
}

/** `output.teams` da sub-tarefa enviada (aceita o output como texto JSON). */
export function teamsTaskOutput(output: unknown): TeamsTaskOutput | null {
  let o: unknown = output;
  if (typeof o === 'string') {
    try { o = JSON.parse(o); } catch { return null; }
  }
  const teams = o && typeof o === 'object' ? (o as Record<string, unknown>)['teams'] : null;
  if (!teams || typeof teams !== 'object') return null;
  const t = teams as Record<string, unknown>;
  const prs = Array.isArray(t['prs']) ? (t['prs'] as TeamsTaskOutput['prs']).filter((p) => p && (p.url || p.number != null)) : [];
  return {
    groupId: (t['groupId'] as number | string | null | undefined) ?? null,
    groupName: (t['groupName'] as string | null | undefined) ?? null,
    sentAt: (t['sentAt'] as string | null | undefined) ?? null,
    prs
  };
}

// ── Pedido de aprovação (botão) ───────────────────────────────────────────────────────────────

export interface ApprovalStatusLike {
  available?: boolean;
  configured?: boolean;
  approvalGroupId?: number | string | null;
  approvalGroupName?: string | null;
  groupsAvailable?: number | null;
}

/** Há grupo do Teams para escolher (o clique abre a escolha do grupo, sem exigir o Workflow pessoal). */
export function approvalUsesGroups(status: ApprovalStatusLike | null | undefined): boolean {
  return (status?.groupsAvailable ?? 0) > 0;
}

/** Sem grupo disponível e sem o Workflow pessoal: o clique oferece configurar o Teams. */
export function approvalNeedsSetup(status: ApprovalStatusLike | null | undefined): boolean {
  return !!status?.available && !status.configured && !approvalUsesGroups(status);
}

/** A integração está fora (nem o plugin nem grupos). */
export function approvalUnavailable(status: ApprovalStatusLike | null | undefined): boolean {
  return !status?.available && !approvalUsesGroups(status);
}

/** Grupo que vem escolhido na janela: o das Configurações, se disponível; senão o primeiro. */
export function defaultApprovalGroup(status: ApprovalStatusLike | null | undefined, groups: readonly TeamsGroup[] | null | undefined): string | null {
  const id = `${status?.approvalGroupId ?? ''}`.trim();
  if (id && isAvailableGroup(groups, id)) return id;
  const first = sortGroups(groups).find((g) => g.available);
  return first ? `${first.id}` : null;
}

// ── Prévia ────────────────────────────────────────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Markdown simples do Teams para a prévia (o mesmo que o cartão aceita): **negrito**, _itálico_, [texto](link),
 * linhas com "- " viram lista e as quebras de linha ficam. O HTML do texto é escapado antes.
 */
export function teamsMarkdownHtml(text: string | null | undefined): string {
  const lines = escapeHtml(`${text ?? ''}`.replace(/\r\n/g, '\n')).split('\n');
  const inline = (s: string) => s
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])_(.+?)_(?=[\s).,;!?]|$)/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const out: string[] = [];
  let inList = false;
  for (const line of lines) {
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    if (inList) { out.push('</ul>'); inList = false; }
    out.push(line.trim() ? `${inline(line)}<br>` : '<br>');
  }
  if (inList) out.push('</ul>');
  return out.join('').replace(/(<br>)+$/, '');
}

/** Chave da prévia (só pede de novo quando algo que muda o cartão mudou). */
export function previewKey(req: TeamsPreviewRequest): string {
  return JSON.stringify([req.templateId ?? null, req.title ?? '', req.body ?? '', req.buttonText ?? '', req.buttonUrl ?? '',
    req.titleColor ?? '', req.message ?? '', req.card ?? '']);
}
