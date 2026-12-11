/**
 * 0132 — "Conectar esta máquina ao seu PRMake?": regras puras (testáveis sem Angular).
 * Contrato: `GET api/v1/ExecutionWorker/pairing/{userCode}` → {@link PairingInfo};
 * `POST api/v1/ExecutionWorker/pairing/{userCode} {approve}` → `{status, workerId?}`.
 */

export interface PairingInfo {
  userCode: string;
  host: string;
  name: string;
  os: string;
  arch?: string | null;
  agentVersion?: string | null;
  createdAt?: string | null;
  expiresAt?: string | null;
  status: string;
}

export type PairPhase = 'input' | 'loading' | 'ask' | 'sending' | 'approved' | 'denied' | 'expired' | 'used' | 'notfound' | 'error';

/** Código como a pessoa digita ("abcd 2345", "ABCD2345") → "ABCD-2345". Vazio/curto demais = null. */
export function normalizePairingCode(input: string | null | undefined): string | null {
  const clean = (input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 6 || clean.length > 12) return null;
  if (clean.length === 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return clean;
}

/** `code` da URL atual (a página pode ter voltado do login com ele na query). */
export function readPairingCode(search: string): string | null {
  return normalizePairingCode(new URLSearchParams(search).get('code'));
}

/** Fase pelo estado do pareamento que a API devolve. */
export function phaseFromStatus(status: string | null | undefined): PairPhase {
  switch ((status ?? '').toLowerCase()) {
    case 'pending': return 'ask';
    case 'approved': return 'approved';
    case 'denied': return 'denied';
    case 'expired': return 'expired';
    case 'used':
    case 'consumed': return 'used';
    default: return 'error';
  }
}

/** Erro da API → fase: 404 = código não existe; 410/400 = expirou ou já usado (pelo `status` do corpo, se vier). */
export function pairErrorPhase(httpStatus: number | null | undefined, body?: { status?: string | null } | null): PairPhase {
  if (httpStatus === 404) return 'notfound';
  if (httpStatus === 410 || httpStatus === 400 || httpStatus === 409) {
    const p = phaseFromStatus(body?.status);
    return p === 'error' || p === 'ask' ? 'expired' : p;
  }
  return 'error';
}

/** "macOS · Apple Silicon", "Windows · 64 bits", "Linux · ARM". */
export function systemLabel(os: string | null | undefined, arch: string | null | undefined): string {
  const o = (os ?? '').toLowerCase();
  const name = /mac|osx|darwin/.test(o) ? 'macOS' : /win/.test(o) ? 'Windows' : /linux/.test(o) ? 'Linux' : (os || 'Sistema desconhecido');
  const a = (arch ?? '').toLowerCase();
  const chip = /arm64|aarch64/.test(a) ? (name === 'macOS' ? 'Apple Silicon' : 'ARM 64 bits')
    : /arm/.test(a) ? 'ARM'
    : /x64|amd64|x86_64/.test(a) ? (name === 'macOS' ? 'Intel' : '64 bits')
    : '';
  return chip ? `${name} · ${chip}` : name;
}
