/**
 * 0085 rodada 5 (1.2): arquivos de um item de trabalho — só os dele (`GET WorkItems/{number}/files`): os gravados no
 * item (`source: 'item'`) e os do plano ligado (`source: 'plan'`, conteúdo pelo `contentUrl` relativo). Funções puras
 * (agrupamento, rótulos, prévia) — testadas em `work-item-files.spec.ts`.
 */

import { planDocumentFileName, planTerms } from '../execution-plan/plan-terms';
import { WorkItem } from './work-item.model';

export type WorkItemFileKind = 'script' | 'analysis' | 'ticket' | 'evidence' | 'data' | 'attachment' | 'text';
/**
 * `case` = arquivo da conversa do Especialista do caso (só na lista do card); `document` = o plano completo de um item
 * (não existe no servidor: montado na hora pelo `PlanDocumentService`, só na lista do card).
 */
export type WorkItemFileSource = 'item' | 'plan' | 'case' | 'document';
/** Só nos do plano: evidência do card no DevOps ou anexo de comentário do plano (null = gravado pela skill/tela). */
export type WorkItemFileOrigin = 'evidence' | 'comment';

export interface WorkItemFile {
  id: string;
  /** Número do arquivo no item (quando o servidor numera). */
  number?: number | null;
  name: string;
  kind: WorkItemFileKind;
  contentType?: string | null;
  size?: number | null;
  createdAt?: string | null;
  /** Sub-tarefa que gerou o arquivo. */
  taskNumber?: number | null;
  source?: WorkItemFileSource | null;
  origin?: WorkItemFileOrigin | null;
  /** Caminho do conteúdo (relativo à API) — obrigatório para os do plano. */
  contentUrl?: string | null;
  description?: string | null;
  workItemNumber?: number | null;
  /** Plano de origem (`source: 'plan'`). */
  planId?: string | null;
  stepKey?: string | null;
  createdBy?: string | null;
  updatedAt?: string | null;
  /**
   * Evidência grande demais: o PRMake não guardou o conteúdo (tamanho 0) — o original fica só no Azure DevOps e este é o
   * tamanho dele em bytes. null = conteúdo guardado normalmente.
   */
  remoteSize?: number | null;
  /** Este arquivo é a leitura em texto (`<evidência>.leitura.md`) da evidência com este id. */
  readingOfId?: string | null;
}

/** Resultado da lista: `unavailable` = servidor sem o endpoint (404) — a tela mostra um aviso discreto. */
export interface WorkItemFilesResult {
  files: WorkItemFile[];
  unavailable: boolean;
}

/** `POST WorkItems/{number}/files` em JSON (texto gerado — chamado, script, análise). */
export interface CreateWorkItemTextFileRequest {
  name: string;
  kind: WorkItemFileKind;
  content: string;
  taskNumber?: number | null;
}

export interface FileKindLook {
  kind: WorkItemFileKind;
  /** Grupo (plural) — título da seção. */
  group: string;
  /** Um arquivo (singular). */
  label: string;
  icon: string;
  color: string;
}

/** Ordem dos grupos: o chamado primeiro (é o que a pessoa copia para o sistema de chamados). */
export const FILE_KIND_LOOKS: readonly FileKindLook[] = [
  { kind: 'ticket', group: 'Chamados', label: 'Chamado', icon: 'confirmation_number', color: '#d29922' },
  { kind: 'evidence', group: 'Evidências', label: 'Evidência', icon: 'photo_library', color: '#56d364' },
  { kind: 'script', group: 'Scripts', label: 'Script', icon: 'code', color: '#58a6ff' },
  { kind: 'analysis', group: 'Análises', label: 'Análise', icon: 'description', color: '#a371f7' },
  { kind: 'data', group: 'Dados', label: 'Dados', icon: 'dataset', color: '#3fb950' },
  { kind: 'text', group: 'Textos', label: 'Texto', icon: 'notes', color: '#8b949e' },
  { kind: 'attachment', group: 'Anexos', label: 'Anexo', icon: 'attach_file', color: '#8b949e' }
];

const KINDS = new Set<string>(FILE_KIND_LOOKS.map((k) => k.kind));

/** Kind desconhecido (ou `image` do plano) vira anexo. */
export function normalizeFileKind(kind: string | null | undefined): WorkItemFileKind {
  const k = `${kind ?? ''}`.trim().toLowerCase();
  return (KINDS.has(k) ? k : 'attachment') as WorkItemFileKind;
}

export function fileKindLook(kind: string | null | undefined): FileKindLook {
  const k = normalizeFileKind(kind);
  return FILE_KIND_LOOKS.find((x) => x.kind === k)!;
}

/** Ícone por arquivo: imagem ganha `image`, o resto segue o kind. */
export function fileIcon(f: Pick<WorkItemFile, 'kind' | 'name' | 'contentType'>): string {
  if (filePreviewKind(f) === 'image') return 'image';
  return fileKindLook(f.kind).icon;
}

/** Lista crua do servidor → arquivos válidos (kind normalizado, sem repetidos), mais novos primeiro. */
export function normalizeFiles(raw: unknown): WorkItemFile[] {
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as { files?: unknown })?.files) ? (raw as { files: unknown[] }).files : [];
  const seen = new Set<string>();
  const out: WorkItemFile[] = [];
  for (const r of list as Partial<WorkItemFile>[]) {
    if (!r || r.id == null || !`${r.name ?? ''}`.trim()) continue;
    const source: WorkItemFileSource = r.source === 'plan' || r.source === 'case' ? r.source : 'item';
    const key = `${source}:${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const origin = source === 'plan' && (r.origin === 'evidence' || r.origin === 'comment') ? r.origin : null;
    const remoteSize = r.remoteSize != null && isFinite(Number(r.remoteSize)) && Number(r.remoteSize) >= 0 ? Number(r.remoteSize) : null;
    const readingOfId = r.readingOfId != null && `${r.readingOfId}`.trim() ? `${r.readingOfId}`.trim() : null;
    out.push({ ...r, id: `${r.id}`, name: `${r.name}`.trim(), kind: normalizeFileKind(r.kind), source, origin, remoteSize, readingOfId } as WorkItemFile);
  }
  return out.sort(compareFiles);
}

function compareFiles(a: WorkItemFile, b: WorkItemFile): number {
  const ta = a.createdAt ? Date.parse(a.createdAt) : NaN;
  const tb = b.createdAt ? Date.parse(b.createdAt) : NaN;
  if (!isNaN(ta) && !isNaN(tb) && ta !== tb) return tb - ta;
  if (isNaN(ta) !== isNaN(tb)) return isNaN(ta) ? 1 : -1;
  return a.name.localeCompare(b.name);
}

export interface FileSourceChip {
  label: string;
  tooltip: string;
  icon: string;
}

/** Selo de onde veio o arquivo: evidência do DevOps, anexo de comentário, plano ou conversa do especialista; do item = null. */
export function fileSourceChip(f: Pick<WorkItemFile, 'source' | 'origin'>): FileSourceChip | null {
  if (f.source === 'document') return { label: 'gerado', tooltip: 'Montado na hora a partir do plano do item: etapas, documentos, scripts e o código que muda', icon: 'auto_awesome' };
  if (f.source === 'case') return { label: 'especialista', tooltip: 'Da conversa com o Especialista do caso', icon: 'psychology' };
  if (f.source !== 'plan') return null;
  if (f.origin === 'evidence') return { label: 'DevOps', tooltip: 'Evidência do card no Azure DevOps (anexo ou imagem da descrição/discussion)', icon: 'cloud_download' };
  if (f.origin === 'comment') return { label: 'comentário', tooltip: 'Anexado num comentário do plano', icon: 'chat_bubble_outline' };
  return { label: 'plano', tooltip: 'Arquivo do plano ligado ao item', icon: 'account_tree' };
}

/** Evidência guardada só no DevOps (grande demais para o PRMake): não há conteúdo para abrir nem baixar daqui. */
export function isRemoteFile(f: Pick<WorkItemFile, 'remoteSize'> | null | undefined): boolean {
  return f?.remoteSize != null;
}

const sameId = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && `${a}`.toLowerCase() === `${b}`.toLowerCase();

/** A leitura em texto de uma evidência (o arquivo com `readingOfId` = id dela), se já existe. */
export function readingOf(files: readonly WorkItemFile[], f: Pick<WorkItemFile, 'id' | 'source'>): WorkItemFile | null {
  if (f.source === 'document' || f.source === 'case') return null;
  return files.find((x) => sameId(x.readingOfId, f.id) && (x.source ?? 'item') === (f.source ?? 'item')) ?? null;
}

/** A evidência de que este arquivo é a leitura (null se não é leitura ou a evidência não está na lista). */
export function evidenceOfReading(files: readonly WorkItemFile[], reading: Pick<WorkItemFile, 'readingOfId' | 'source'>): WorkItemFile | null {
  if (!reading.readingOfId) return null;
  return files.find((x) => sameId(x.id, reading.readingOfId) && (x.source ?? 'item') === (reading.source ?? 'item')) ?? null;
}

/**
 * O que abrir ao clicar no arquivo: ele mesmo; na evidência só do DevOps, a leitura dela (o conteúdo guardado está vazio);
 * null = evidência só do DevOps ainda sem leitura (a tela mostra `NO_READING_HINT`).
 */
export function openTargetOf(files: readonly WorkItemFile[], f: WorkItemFile): WorkItemFile | null {
  if (!isRemoteFile(f)) return f;
  return readingOf(files, f);
}

export const NO_READING_HINT = 'Ainda sem leitura — a análise transforma este arquivo em texto.';

/** Selo da evidência só do DevOps: "Só no DevOps · 250.0 MB". */
export function remoteChip(f: Pick<WorkItemFile, 'remoteSize'>): FileSourceChip | null {
  if (!isRemoteFile(f)) return null;
  const size = fileSizeLabel(f.remoteSize);
  return {
    label: size ? `Só no DevOps · ${size}` : 'Só no DevOps',
    tooltip: 'Arquivo grande demais para guardar no PRMake: o original fica só no card do Azure DevOps. A leitura em texto mostra o que ele tem.',
    icon: 'cloud'
  };
}

/** Selo da leitura: "Leitura de #12" (o número da evidência) — explica o que é o `.leitura.md`. */
export function readingChip(files: readonly WorkItemFile[], f: WorkItemFile): FileSourceChip | null {
  if (!f.readingOfId) return null;
  const ev = evidenceOfReading(files, f);
  const label = ev?.number != null ? `Leitura de #${ev.number}` : 'Leitura de evidência';
  const what = ev ? `"${ev.name}"` : 'uma evidência do card';
  return {
    label,
    tooltip: `Texto escrito a partir de ${what}: o que aparece e o que se ouve (quadros do vídeo com o tempo, texto na tela, áudio, arquivos de dentro do zip…)`,
    icon: 'subject'
  };
}

/**
 * O plano completo de cada item com plano, como arquivo (aba Arquivos da Bancada): "plano-de-correcao-completo-item-56.md".
 * O conteúdo vem do `PlanDocumentService.buildById(planId)`.
 */
export function planDocumentFiles(items: readonly Pick<WorkItem, 'number' | 'planId' | 'planPhase' | 'title' | 'updatedAt'>[], us: boolean): WorkItemFile[] {
  return items
    .filter((i) => !!i.planId)
    .sort((a, b) => b.number - a.number)
    .map((i) => ({
      id: `doc:${i.planId}`,
      name: planDocumentFileName(i.planPhase, us, i.number),
      kind: 'analysis' as WorkItemFileKind,
      contentType: 'text/markdown',
      source: 'document' as WorkItemFileSource,
      workItemNumber: i.number,
      planId: i.planId,
      description: `${(i.planPhase ?? 'analysis') === 'correction' ? planTerms(us).fixPlan + ' completo' : 'Análise completa'} do item: ${i.title}`,
      createdAt: i.updatedAt,
      updatedAt: i.updatedAt
    }));
}

/** Só os arquivos de uma sub-tarefa (`taskNumber`); sem filtro devolve todos. */
export function filesOfTask(files: readonly WorkItemFile[], taskNumber?: number | null): WorkItemFile[] {
  if (taskNumber == null) return files.slice();
  return files.filter((f) => f.taskNumber != null && Number(f.taskNumber) === Number(taskNumber));
}

/** Chave do filtro por item para os arquivos da conversa do especialista (não são de item nem de plano). */
export const CASE_FILES_KEY = -1;

/** Chave do arquivo no filtro por item: o número do item, `0` = plano sem item, `CASE_FILES_KEY` = conversa do especialista. */
export function fileItemKey(f: Pick<WorkItemFile, 'source' | 'workItemNumber'>): number {
  return f.source === 'case' ? CASE_FILES_KEY : Number(f.workItemNumber ?? 0);
}

/** 0087: só os arquivos de um item (`0` = os de planos sem item, `-1` = da conversa); sem filtro (`undefined`) devolve todos. */
export function filesOfItem(files: readonly WorkItemFile[], itemNumber?: number | null): WorkItemFile[] {
  if (itemNumber === undefined || itemNumber === null) return files.slice();
  return files.filter((f) => fileItemKey(f) === Number(itemNumber));
}

/** 0087: quantos arquivos cada item tem (chave = `fileItemKey`). */
export function countFilesByItem(files: readonly WorkItemFile[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const f of files) {
    const n = fileItemKey(f);
    map.set(n, (map.get(n) ?? 0) + 1);
  }
  return map;
}

export interface FileGroup {
  look: FileKindLook;
  files: WorkItemFile[];
}

/** Agrupa por tipo na ordem de `FILE_KIND_LOOKS` (grupos vazios ficam de fora). */
export function groupFiles(files: readonly WorkItemFile[]): FileGroup[] {
  return FILE_KIND_LOOKS
    .map((look) => ({ look, files: files.filter((f) => normalizeFileKind(f.kind) === look.kind) }))
    .filter((g) => g.files.length > 0);
}

/** "3 arquivos" / "1 arquivo" / "Nenhum arquivo". */
export function filesCountLabel(n: number): string {
  if (!n) return 'Nenhum arquivo';
  return `${n} arquivo${n === 1 ? '' : 's'}`;
}

export function fileSizeLabel(bytes: number | null | undefined): string {
  if (bytes == null || !isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Linha de detalhes: tamanho · data · #sub-tarefa · "do plano". */
export function fileMeta(f: WorkItemFile, formatNumber: (n: number) => string = (n) => `#${n}`, withSource = true): string {
  const parts: string[] = [];
  // Só no DevOps: o tamanho guardado é 0 — o original aparece no selo "Só no DevOps · 250.0 MB".
  const size = isRemoteFile(f) ? '' : fileSizeLabel(f.size);
  if (size) parts.push(size);
  if (f.createdAt) {
    const d = new Date(f.createdAt);
    if (!isNaN(d.getTime())) {
      const p = (n: number) => String(n).padStart(2, '0');
      parts.push(`${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`);
    }
  }
  if (f.taskNumber != null) parts.push(`sub-tarefa ${formatNumber(Number(f.taskNumber))}`);
  if (withSource && f.source === 'plan') parts.push(f.origin === 'evidence' ? 'do DevOps' : f.origin === 'comment' ? 'de comentário' : 'do plano');
  if (withSource && f.source === 'case') parts.push('da conversa do especialista');
  if (withSource && f.source === 'document') parts.push('gerado do plano');
  return parts.join(' · ');
}

export type FilePreviewKind = 'markdown' | 'code' | 'json' | 'text' | 'image' | 'pdf' | 'none';

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const CODE_EXT = /\.(sql|sh|bash|py|ps1|cs|js|ts|xml|ya?ml|html?|css)$/i;
const TEXT_EXT = /\.(txt|log|csv|tsv)$/i;

/** Como abrir o arquivo: markdown renderizado, código/texto/JSON em bloco, imagem, ou só baixar. */
export function filePreviewKind(f: Pick<WorkItemFile, 'kind' | 'name' | 'contentType'>): FilePreviewKind {
  const type = `${f.contentType ?? ''}`.toLowerCase();
  const name = f.name ?? '';
  if (type.startsWith('image/') || IMAGE_EXT.test(name)) return 'image';
  if (type.includes('application/pdf') || /\.pdf$/i.test(name)) return 'pdf';
  if (/\.(md|markdown)$/i.test(name) || type.includes('markdown')) return 'markdown';
  if (/\.json$/i.test(name) || type.includes('json')) return 'json';
  if (CODE_EXT.test(name)) return 'code';
  if (TEXT_EXT.test(name) || type.startsWith('text/')) return 'text';
  // Sem extensão: chamado/análise/texto gerados são markdown.
  if (!/\.[a-z0-9]{1,6}$/i.test(name) && (f.kind === 'ticket' || f.kind === 'analysis' || f.kind === 'text')) return 'markdown';
  return 'none';
}

/** Dá para copiar como texto (abrir no visualizador também). */
export function isTextFile(f: Pick<WorkItemFile, 'kind' | 'name' | 'contentType'>): boolean {
  const k = filePreviewKind(f);
  return k !== 'image' && k !== 'pdf' && k !== 'none';
}

/** Linguagem do bloco de código (cerca do markdown) pelo nome do arquivo. */
export function codeLanguage(name: string): string {
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  const map: Record<string, string> = { sh: 'bash', bash: 'bash', ps1: 'powershell', py: 'python', cs: 'csharp', js: 'javascript', ts: 'typescript', yml: 'yaml', htm: 'html' };
  return map[ext] ?? ext;
}

/** Texto do arquivo → markdown para o visualizador (código/JSON/texto em bloco cercado). */
export function fileTextAsMarkdown(f: Pick<WorkItemFile, 'kind' | 'name' | 'contentType'>, text: string): string {
  const kind = filePreviewKind(f);
  if (kind === 'markdown') return text;
  let body = text;
  if (kind === 'json') {
    try { body = JSON.stringify(JSON.parse(text), null, 2); } catch { /* como veio */ }
  }
  const fence = body.includes('```') ? '~~~~' : '```';
  const lang = kind === 'json' ? 'json' : kind === 'code' ? codeLanguage(f.name) : '';
  return `${fence}${lang}\n${body.replace(/\s+$/, '')}\n${fence}`;
}

/**
 * URL do conteúdo: `contentUrl` absoluto vale como está; `/api/...` ou `api/...` vai no host da API; o resto é
 * relativo a `apiUrl` (que termina com `/api/v1/`). Sem `contentUrl`: `WorkItems/{number}/files/{id}/content`.
 */
export function resolveFileContentUrl(apiUrl: string, itemNumber: number, f: Pick<WorkItemFile, 'id' | 'contentUrl'>): string {
  // (0087: na lista do card cada arquivo traz o seu `contentUrl`; `itemNumber` só vale sem ele.)
  const base = apiUrl.endsWith('/') ? apiUrl : `${apiUrl}/`;
  const url = `${f.contentUrl ?? ''}`.trim();
  if (!url) return `${base}WorkItems/${itemNumber}/files/${encodeURIComponent(f.id)}/content`;
  if (/^https?:\/\//i.test(url)) return url;
  const host = base.replace(/\/api\/v\d+(\.\d+)?\/$/i, '');
  if (/^\/?api\//i.test(url)) return `${host}/${url.replace(/^\//, '')}`;
  return `${base}${url.replace(/^\//, '')}`;
}

/** O evento do tempo real é de arquivo (deste item, ou sem número = recarregar tudo). */
export function isFilesEvent(p: { action?: string | null; number?: number | null } | null, itemNumber: number): boolean {
  if (!p) return true;
  if (p.number != null && Number(p.number) !== itemNumber) return false;
  return !p.action || p.action === 'file' || p.action === 'files' || p.action === 'task' || p.action === 'status';
}

/** Kind sugerido para um upload pelo nome/tipo (a pessoa pode trocar antes de enviar). */
export function guessUploadKind(name: string, contentType?: string | null): WorkItemFileKind {
  const n = name.toLowerCase();
  const t = `${contentType ?? ''}`.toLowerCase();
  if (/\.(sql|sh|bash|ps1|py)$/.test(n)) return 'script';
  if (/\.(csv|tsv|json|xlsx?|xml)$/.test(n) || t.includes('csv') || t.includes('spreadsheet')) return 'data';
  if (/chamado|ticket/.test(n)) return 'ticket';
  if (/an[aá]lise|analysis/.test(n)) return 'analysis';
  if (/\.(md|txt)$/.test(n)) return 'text';
  if ((IMAGE_EXT.test(n) || t.startsWith('image/')) && /evid[eê]ncia|evidence|valida[cç][aã]o|validation/.test(n)) return 'evidence';
  return 'attachment';
}

/**
 * 0092: prints da sub-tarefa (evidências da validação) — imagens do tipo `evidence` ou qualquer imagem ligada a ela,
 * na ordem do nome (`01-…`, `02-…`).
 */
export function evidenceImages(files: readonly WorkItemFile[], taskNumber?: number | null): WorkItemFile[] {
  return files
    .filter((f) => (taskNumber == null || f.taskNumber === taskNumber) && filePreviewKind(f) === 'image')
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Legenda do print: sem extensão, sem a pasta e com o prefixo numérico destacado ("03-tela-salva.jpg" → "03 · tela salva"). */
export function evidenceCaption(name: string): string {
  const base = `${name ?? ''}`.split(/[\\/]/).pop() ?? '';
  const stem = base.replace(/\.[a-z0-9]{1,5}$/i, '');
  const m = /^(\d+)[-_ .]+(.*)$/.exec(stem);
  const words = (m ? m[2] : stem).replace(/[-_]+/g, ' ').trim();
  return m ? (words ? `${m[1]} · ${words}` : m[1]) : words || base;
}
