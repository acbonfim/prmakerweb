/**
 * 0129: botão Copiar dos blocos de código do markdown (`.md-code__copy`, gerado pelo renderer de markdown-ext). O HTML vem por
 * [innerHTML] (sem eventos do Angular), então um único ouvinte no documento trata clique e Enter/Espaço em qualquer tela.
 */
export function installCodeCopy(doc: Document): () => void {
  const copy = (target: EventTarget | null): boolean => {
    const button = (target as Element | null)?.closest?.('.md-code__copy');
    if (!button) return false;
    const code = button.closest('.md-code')?.querySelector('pre');
    const text = code?.textContent ?? '';
    if (!text) return true;
    void writeClipboard(doc, text).then((ok) => {
      if (!ok) return;
      button.classList.add('md-code__copy--done');
      setTimeout(() => button.classList.remove('md-code__copy--done'), 1600);
    });
    return true;
  };
  const onClick = (e: MouseEvent) => { if (copy(e.target)) e.preventDefault(); };
  const onKey = (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ' ') && copy(e.target)) e.preventDefault();
  };
  doc.addEventListener('click', onClick);
  doc.addEventListener('keydown', onKey);
  return () => {
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('keydown', onKey);
  };
}

async function writeClipboard(doc: Document, text: string): Promise<boolean> {
  try {
    await doc.defaultView?.navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Sem a API (http, iframe): o jeito antigo.
    const area = doc.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    doc.body.appendChild(area);
    area.select();
    const ok = doc.execCommand('copy');
    area.remove();
    return ok;
  }
}
