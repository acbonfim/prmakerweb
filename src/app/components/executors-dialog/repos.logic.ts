/**
 * 0110 — "Repositórios" em Meus executores: o executor clona sozinho (clone parcial em ~/.prmake/repos, "gerenciado") o
 * que falta no mapa da máquina; o clone da pessoa sempre vence. A lista vem do executor desta máquina pelo canal local da
 * 0108 (propósito `repos`) e, nas outras máquinas, do que o executor manda no sinal de vida (`capabilities.repoMap`).
 */
export const REPOS_PURPOSE = 'repos';

export interface LocalRepoItem {
  name: string;
  path: string;
  kind?: string | null;
  source?: string | null;
  managed: boolean;
  exists: boolean;
  branch?: string | null;
  fetchedAt?: string | null;
  error?: string | null;
}

export interface LocalReposList {
  machine: string;
  root: string;
  owner?: string | null;
  canClone: boolean;
  mapExists: boolean;
  updatedAt?: string | null;
  items: LocalRepoItem[];
  ambiguous: Record<string, string[]>;
  missing: string[];
  cloning: string[];
  failed: { name: string; error: string }[];
  suggestions: string[];
  patterns: string[];
}

export interface CloneResult {
  state: 'mapped' | 'done' | 'ambiguous' | 'cloning' | 'refused' | 'failed';
  repo?: string | null;
  path?: string | null;
  message?: string | null;
  error?: string | null;
}

/** Origem como a pessoa entende: o clone dela (busca / fixado / variável) ou o gerenciado pelo executor. */
export function originText(source?: string | null, confirmed?: boolean): string {
  switch (source) {
    case 'managed': return 'gerenciado pelo executor';
    case 'manual': return 'meu clone (fixado)';
    case 'env': return 'meu clone (variável)';
    default: return confirmed ? 'meu clone (busca, confirmado)' : 'meu clone (busca)';
  }
}

/** Nome aceito para "clonar agora" (o mesmo do executor: repo ou owner/repo, sem caminho). */
export function validRepoName(name: string): boolean {
  const n = (name ?? '').trim();
  return /^([A-Za-z0-9][A-Za-z0-9-]{0,38}\/)?[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/.test(n) && !n.includes('..');
}

/** Mensagem do resultado de "clonar agora". */
export function cloneMessage(r: CloneResult, name: string): string {
  switch (r.state) {
    case 'mapped': return `${r.repo || name} já está nesta máquina (o seu clone em ${r.path}) — nada a clonar.`;
    case 'done': return `${r.repo || name} pronto em ${r.path}.`;
    case 'cloning': return `Clonando ${r.repo || name} em segundo plano (clone parcial) — a lista atualiza sozinha.`;
    case 'ambiguous': return `${name} tem mais de um clone seu nesta máquina — escolha qual usar abaixo.`;
    default: return r.error || r.message || `Não deu para clonar ${name}.`;
  }
}

/** A máquina do card é esta (o executor que respondeu no canal local é o desta linha). */
export function isThisMachine(workerName: string | null | undefined, helloWorker: string | null | undefined): boolean {
  return !!workerName && !!helloWorker && workerName.trim().toLowerCase() === helloWorker.trim().toLowerCase();
}
