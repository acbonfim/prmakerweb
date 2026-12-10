/** 0128: número de card no trecho selecionado ("80285", "#80285", "card #80285", "AB#80285") — só quando é só isso. */
export function selectionCard(text: string): string | null {
  const m = /^\s*(?:card\s*#?|AB#|#)?\s*(\d{4,7})\s*$/i.exec(text ?? '');
  return m ? m[1] : null;
}

/** Trecho como citação de markdown (cada linha com "> "), curto o bastante para a conversa. */
export function quoteForChat(text: string, max = 3000): string {
  const t = (text ?? '').trim();
  const cut = t.length > max ? t.slice(0, max) + '…' : t;
  return cut.split(/\r?\n/).map((l) => `> ${l}`).join('\n');
}
