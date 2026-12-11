/**
 * Links internos do markdown (`#ref/…` fotografia de código/diff, `#cite/…` citação, `#re/…` item da Base Solvace, `#wi/…`
 * item de trabalho, `#card/…` card). Quem abre o popover é a `appCodeRefHost` do contêiner; um texto renderizado fora de um
 * contêiner com ela deixaria o navegador seguir o href — com o `<base href="/">` isso vai para a raiz do site (e cai no
 * login). Um único ouvinte no documento segura esses cliques que ninguém tratou.
 */
const INTERNAL = /^#(ref|cite|re|wi|card)\//;

export function isInternalMarkdownHref(href: string | null | undefined): boolean {
  return INTERNAL.test((href ?? '').trim());
}

export function installInternalLinkGuard(doc: Document): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented) return;
    const a = (e.target as Element | null)?.closest?.('a[href]');
    if (a && isInternalMarkdownHref(a.getAttribute('href'))) e.preventDefault();
  };
  // Na volta da propagação (bubble): a appCodeRefHost do contêiner trata primeiro.
  doc.addEventListener('click', onClick);
  return () => doc.removeEventListener('click', onClick);
}
