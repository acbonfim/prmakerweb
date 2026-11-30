import { readPickedFiles } from './picked-files';

/** Campo falso: `value = ''` "apaga" os arquivos, como o Safari do iPhone faz com a foto da Fototeca. */
function fakeInput(files: File[]): HTMLInputElement {
  const state = { files: files as unknown as FileList | null };
  return {
    get files() { return state.files; },
    set value(v: string) { if (v === '') state.files = null; },
    get value() { return ''; }
  } as unknown as HTMLInputElement;
}

describe('readPickedFiles (foto da Fototeca do iPhone)', () => {
  it('lê os arquivos antes de limpar o campo e devolve cópias com nome, tipo e conteúdo', async () => {
    const original = new File(['abc'], 'IMG_0001.jpeg', { type: 'image/jpeg' });
    const input = fakeInput([original]);

    const { files, failed } = await readPickedFiles(input);

    expect(failed).toEqual([]);
    expect(files.length).toBe(1);
    expect(files[0]).not.toBe(original);
    expect(files[0].name).toBe('IMG_0001.jpeg');
    expect(files[0].type).toBe('image/jpeg');
    expect(await files[0].text()).toBe('abc');
    expect(input.files).toBeNull();
  });

  it('separa o arquivo que não dá para ler sem perder os outros', async () => {
    const broken = new File(['x'], 'quebrado.png', { type: 'image/png' });
    spyOn(broken, 'arrayBuffer').and.returnValue(Promise.reject(new DOMException('NotReadableError')));
    const ok = new File(['ok'], 'ok.txt', { type: 'text/plain' });

    const { files, failed } = await readPickedFiles(fakeInput([broken, ok]));

    expect(files.map((f) => f.name)).toEqual(['ok.txt']);
    expect(failed).toEqual(['quebrado.png']);
  });
});
