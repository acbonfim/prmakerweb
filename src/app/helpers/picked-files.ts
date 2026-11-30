/**
 * Copia para a memória os arquivos escolhidos num `<input type="file">`, antes de limpar o campo.
 *
 * No iPhone, a foto escolhida da Fototeca é um arquivo temporário que o Safari apaga quando o campo é limpo
 * (`input.value = ''`): o `File` continua com nome e miniatura, mas o envio sai com 0 bytes e a API recusa
 * ("arquivo vazio"). Lida a cópia, o arquivo não depende mais do campo (nem no "tentar de novo").
 */
export async function readPickedFiles(input: HTMLInputElement): Promise<{ files: File[]; failed: string[] }> {
  const picked = Array.from(input.files ?? []);
  const files: File[] = [];
  const failed: string[] = [];
  for (const f of picked) {
    try {
      files.push(new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified }));
    } catch {
      failed.push(f.name);
    }
  }
  input.value = '';
  return { files, failed };
}

export function unreadableMessage(failed: string[]): string {
  return `Não foi possível ler ${failed.join(', ')} — escolha o arquivo de novo.`;
}
