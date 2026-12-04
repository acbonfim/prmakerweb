/**
 * 0119: tradutor da barra do topo — regras puras (idiomas, texto copiado sugerido, prévia).
 */

export const AUTO = 'auto';
export const MAX_CHARS = 5000;
/** Pausa na digitação antes de traduzir. */
export const TYPING_DEBOUNCE_MS = 350;

export interface TranslateResult {
  text: string;
  source: string;
  target: string;
  detected: boolean;
}

/** Códigos do Google Cloud Translation; os mais usados primeiro. */
export const LANGUAGES: ReadonlyArray<{ code: string; name: string }> = [
  { code: 'pt', name: 'Português' },
  { code: 'en', name: 'Inglês' },
  { code: 'es', name: 'Espanhol' },
  { code: 'fr', name: 'Francês' },
  { code: 'de', name: 'Alemão' },
  { code: 'it', name: 'Italiano' },
  { code: 'nl', name: 'Holandês' },
  { code: 'pl', name: 'Polonês' },
  { code: 'ru', name: 'Russo' },
  { code: 'uk', name: 'Ucraniano' },
  { code: 'tr', name: 'Turco' },
  { code: 'ro', name: 'Romeno' },
  { code: 'cs', name: 'Tcheco' },
  { code: 'hu', name: 'Húngaro' },
  { code: 'sv', name: 'Sueco' },
  { code: 'da', name: 'Dinamarquês' },
  { code: 'no', name: 'Norueguês' },
  { code: 'fi', name: 'Finlandês' },
  { code: 'el', name: 'Grego' },
  { code: 'he', name: 'Hebraico' },
  { code: 'ar', name: 'Árabe' },
  { code: 'hi', name: 'Hindi' },
  { code: 'id', name: 'Indonésio' },
  { code: 'vi', name: 'Vietnamita' },
  { code: 'th', name: 'Tailandês' },
  { code: 'ja', name: 'Japonês' },
  { code: 'ko', name: 'Coreano' },
  { code: 'zh-CN', name: 'Chinês (simplificado)' },
  { code: 'zh-TW', name: 'Chinês (tradicional)' },
];

let displayNames: Intl.DisplayNames | null | undefined;

/** Nome do idioma em português; código fora da lista usa o nome do navegador (ou o próprio código). */
export function languageName(code: string | null | undefined): string {
  if (!code || code === 'und') return 'Desconhecido';
  const known = LANGUAGES.find((l) => l.code.toLowerCase() === code.toLowerCase());
  if (known) return known.name;
  if (displayNames === undefined) {
    try { displayNames = new Intl.DisplayNames(['pt-BR'], { type: 'language' }); } catch { displayNames = null; }
  }
  try {
    const name = displayNames?.of(code);
    if (name && name.toLowerCase() !== code.toLowerCase()) return name.charAt(0).toUpperCase() + name.slice(1);
  } catch { /* código que o navegador não conhece */ }
  return code.toUpperCase();
}

/** Mesmo idioma? <c>pt</c> = <c>pt-BR</c>, mas <c>zh-CN</c> ≠ <c>zh-TW</c> (a mesma regra da API). */
export function sameLanguage(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const [ba, ra] = a.toLowerCase().split('-');
  const [bb, rb] = b.toLowerCase().split('-');
  return ba === bb && (!ra || !rb);
}

/**
 * Inverter (⇄): a origem passa a ser o destino efetivo e o destino a origem efetiva (a detectada, quando era automática).
 * Sem origem conhecida não inverte.
 */
export function swapLanguages(source: string, target: string, last: TranslateResult | null): { source: string; target: string } | null {
  const from = source !== AUTO ? source : last?.source && last.source !== 'und' ? last.source : null;
  const to = target !== AUTO ? target : last?.target ?? null;
  if (!from || !to) return null;
  return { source: to, target: from };
}

/** Prévia curta do texto copiado: uma linha, até <paramref name="max"/> caracteres no fim de uma palavra. */
export function clipPreview(text: string, max = 60): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max / 2 ? cut.slice(0, space) : cut).replace(/[,;:.\-\s]+$/, '') + '…';
}

/** Hash curto (marca o texto copiado que já foi sugerido sem guardar o texto). */
export function textHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ':' + text.length;
}

/**
 * Sugere o texto copiado? O navegador não diz QUANDO foi copiado: "recente" = ainda não sugerido (hash diferente do último),
 * diferente do que já está no tradutor e da tradução (copiar o resultado não vira sugestão), com letras e não só um link.
 */
export function shouldSuggestClipboard(clip: string | null | undefined, seenHash: string | null, current: string,
                                       lastTranslation: string | null): boolean {
  const t = (clip ?? '').trim();
  if (t.length < 2 || !/\p{L}/u.test(t)) return false;
  if (/^https?:\/\/\S+$/i.test(t)) return false;
  if (seenHash === textHash(t)) return false;
  if (t === current.trim()) return false;
  if (lastTranslation && t === lastTranslation.trim()) return false;
  return true;
}
