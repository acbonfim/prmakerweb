/**
 * 0116: várias conversas com o especialista — só na Mesa de gestão (épico `E123`) e no Especialista do PRMake (`PRMAKE`).
 * A principal é a chave do caso; as a mais são `{caso}~{n}` (`E123~2`). Em sincronia com o backend (`CaseThreadResponse`).
 */
import { CaseCardType } from '../../helpers/work-item-type-icons';

export interface CaseThread {
  /** Chave da conversa — é o `{card}` das rotas da conversa. */
  key: string;
  caseKey: string;
  number: number;
  main: boolean;
  /** null na principal (a tela usa o nome do especialista). */
  title: string | null;
  titleSource: 'default' | 'message' | 'specialist' | 'person' | null;
  createdAt: string;
  createdByName: string | null;
  lastActivityAt: string;
  /** "Quem: começo da última mensagem". */
  lastMessage: string | null;
  running: boolean;
}

export const THREAD_SEPARATOR = '~';
export const DEFAULT_THREAD_TITLE = 'Novo chat';
export const MAX_THREAD_TITLE = 80;

/** O tipo de conversa aceita conversas a mais? (a Bancada não) */
export const supportsThreads = (type: CaseCardType | null | undefined): boolean => type === 'epic' || type === 'prmake';

/** A chave é de uma conversa a mais deste caso? */
export const isThreadOf = (key: string | null | undefined, caseKey: string | null | undefined): boolean =>
  !!key && !!caseKey && key.startsWith(caseKey + THREAD_SEPARATOR) && /^\d+$/.test(key.slice(caseKey.length + 1));

/** Principal fixa no topo; as outras da última interação para a mais antiga (empate: a mais nova primeiro). */
export function sortThreads(list: readonly CaseThread[]): CaseThread[] {
  const main = list.filter((t) => t.main);
  const rest = list.filter((t) => !t.main).sort((a, b) =>
    (Date.parse(b.lastActivityAt) || 0) - (Date.parse(a.lastActivityAt) || 0) || b.number - a.number);
  return [...main, ...rest];
}

/** Título na tela: a principal leva o nome do especialista. */
export const threadTitle = (t: CaseThread | null | undefined, specialistName: string): string =>
  !t || t.main ? specialistName : (t.title?.trim() || DEFAULT_THREAD_TITLE);

/** "agora", "5 min", "3 h", "ontem", "12/11". */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return '';
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  if (h < 48) return 'ontem';
  const d = new Date(at);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Título que a pessoa digitou: sem espaços sobrando, no máximo 80 (null = vazio, não grava). */
export function cleanTitle(text: string | null | undefined): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, MAX_THREAD_TITLE) : null;
}

const storageKey = (caseKey: string) => `prmake.caseThread.${caseKey}`;

/** Conversa aberta deste caso (recarregar a página volta nela). */
export function recallThread(caseKey: string): string | null {
  try {
    const k = sessionStorage.getItem(storageKey(caseKey));
    return k && isThreadOf(k, caseKey) ? k : null;
  } catch {
    return null;
  }
}

export function rememberThread(caseKey: string, key: string | null): void {
  try {
    if (key && isThreadOf(key, caseKey)) sessionStorage.setItem(storageKey(caseKey), key);
    else sessionStorage.removeItem(storageKey(caseKey));
  } catch {
    // sem armazenamento (aba privada, bloqueado): só não lembra
  }
}
