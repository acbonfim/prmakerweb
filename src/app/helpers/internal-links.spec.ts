import { installInternalLinkGuard, isInternalMarkdownHref } from './internal-links';

describe('links internos do markdown', () => {
  it('reconhece fotografia de código, citação, Base Solvace, item e card', () => {
    for (const h of ['#ref/abc', '#cite/a%2Fb.cs:1-2', '#re/UC-121', '#wi/12', '#card/80291']) expect(isInternalMarkdownHref(h)).toBeTrue();
    for (const h of ['https://x.com', '#topo', '/workbench/1', null]) expect(isInternalMarkdownHref(h)).toBeFalse();
  });

  it('segura o clique que nenhum contêiner tratou (não vai para a raiz/login)', () => {
    const stop = installInternalLinkGuard(document);
    const a = document.createElement('a');
    a.href = '#ref/abc';
    a.setAttribute('href', '#ref/abc');
    document.body.appendChild(a);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBeTrue();
    stop();
    a.remove();
  });
});
