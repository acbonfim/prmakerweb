/**
 * 0120: limite do mês do tradutor (Configurações → Tradutor) — regras puras do quadro de gasto.
 */

/** Cota grátis do Google por mês (padrão do limite). */
export const FREE_CHARACTERS = 500_000;
/** Preço do Google acima da cota grátis: US$ por milhão de caracteres. */
export const USD_PER_MILLION = 20;
export const LIMIT_KEY = 'TranslatorMonthlyCharLimit';

export interface TranslationUsage {
  month: string;
  characters: number;
  requests: number;
  limit: number;
  freeCharacters: number;
}

const NUMBER = new Intl.NumberFormat('pt-BR');

/** Igual ao servidor: "500.000", "500 000" → 500000; vazio/negativo/texto → null (vale o padrão). */
export function parseLimit(raw: string | null | undefined): number | null {
  const digits = (raw ?? '').trim().replace(/[.,\s_]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

/** Porcentagem usada do limite (inteira); limite 0 = 100 quando já houve gasto. */
export function usagePercent(characters: number, limit: number): number {
  if (limit <= 0) return characters > 0 ? 100 : 0;
  return Math.floor((characters / limit) * 100);
}

/** O mês pode custar até quanto com esse limite (US$), contando a cota grátis. */
export function maxMonthlyCostUsd(limit: number, free = FREE_CHARACTERS): number {
  return Math.max(0, limit - free) / 1_000_000 * USD_PER_MILLION;
}

/** "2026-12" → "dezembro de 2026". */
export function monthTitle(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return 'este mês';
  return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

export function formatNumber(n: number): string {
  return NUMBER.format(n);
}

export function formatUsd(n: number): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
