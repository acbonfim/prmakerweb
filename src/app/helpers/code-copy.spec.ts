import { installCodeCopy } from './code-copy';

describe('0129: installCodeCopy', () => {
  let host: HTMLElement;
  let stop: () => void;

  beforeEach(() => {
    host = document.createElement('div');
    host.innerHTML = '<div class="md-code"><div class="md-code__head"><span class="md-code__copy" role="button">c</span></div><pre><code>linha 1\nlinha 2</code></pre></div>';
    document.body.appendChild(host);
    stop = installCodeCopy(document);
  });

  afterEach(() => {
    stop();
    host.remove();
  });

  it('copia o texto do bloco e marca "Copiado"', async () => {
    const spy = spyOn(navigator.clipboard, 'writeText').and.returnValue(Promise.resolve());
    const button = host.querySelector('.md-code__copy') as HTMLElement;
    button.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(spy).toHaveBeenCalledWith('linha 1\nlinha 2');
    expect(button.classList).toContain('md-code__copy--done');
  });
});
