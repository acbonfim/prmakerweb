import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { LIVE_BROWSER_BASE, localNetworkPermission } from '../components/work-items/live-browser';

/**
 * 0108 — canal seguro tela ↔ executor desta máquina (base do "Usar o GitHub desta máquina" e do "Meus acessos" da 0109,
 * propósito `credentials`).
 * O executor (prmake-agent) atende em 127.0.0.1 (a mesma porta da tela ao vivo) as rotas `/local/*`:
 * - `GET /local/hello` (sem token) diz se há executor aqui, de quem é (`worker`) e o que sabe fazer (`features`);
 * - `GET|POST /local/{propósito}/{ação}` exige o cabeçalho `X-PRMake-Local-Token`: token de 5 min que esta tela pede à API
 *   (`POST ExecutionWorker/local-token {purpose}`) e que o executor confere na API — só vale se for do DONO do executor.
 * O Chrome pede uma vez a permissão de rede local (Local Network Access), como na tela ao vivo.
 */
export const LOCAL_TOKEN_HEADER = 'X-PRMake-Local-Token';
const PROBE_TIMEOUT_MS = 1500;
const PROMPT_TIMEOUT_MS = 120_000;
const CALL_TIMEOUT_MS = 60_000;
/** Renova o token local um pouco antes de vencer (5 min na API). */
const TOKEN_MARGIN_MS = 30_000;

export interface LocalHello {
  worker: string | null;
  version: string | null;
  protocol: number;
  features: string[];
}

/** Por que o executor desta máquina não respondeu. */
export type LocalUnavailable = 'denied' | 'offline';

export class LocalExecutorError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface LocalToken {
  token: string;
  purpose: string;
  expiresAt: string;
}

@Injectable({ providedIn: 'root' })
export class LocalExecutorService {
  private http = inject(HttpClient);
  private tokens = new Map<string, { token: string; until: number }>();

  /** Executor desta máquina (null + motivo quando não há, ou a permissão de rede local foi negada). */
  async hello(): Promise<{ hello: LocalHello | null; reason: LocalUnavailable | null }> {
    if (typeof fetch === 'undefined') return { hello: null, reason: 'offline' };
    const permission = await localNetworkPermission();
    if (permission === 'denied') return { hello: null, reason: 'denied' };
    try {
      const res = await this.fetchWithTimeout(`${LIVE_BROWSER_BASE}/local/hello`, { cache: 'no-store' },
        permission === 'prompt' ? PROMPT_TIMEOUT_MS : PROBE_TIMEOUT_MS);
      // Executor de antes da 0108: responde, mas não conhece /local (tela pede para esperar a autoatualização).
      if (res.status === 404) return { hello: { worker: null, version: null, protocol: 0, features: [] }, reason: null };
      if (!res.ok) return { hello: null, reason: 'offline' };
      const body = (await res.json()) as LocalHello;
      return { hello: { worker: body.worker ?? null, version: body.version ?? null, protocol: body.protocol ?? 1, features: body.features ?? [] }, reason: null };
    } catch {
      return { hello: null, reason: 'offline' };
    }
  }

  /**
   * Chama uma ação do executor desta máquina com o token do propósito (pede/renova na API; recusado → tenta uma vez com
   * outro). `timeoutMs`: ações demoradas (0109: testar o login num ambiente) esperam mais que o padrão.
   */
  async call<T>(purpose: string, method: 'GET' | 'POST', action: string, body?: unknown, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const token = await this.token(purpose, attempt > 0);
      let res: Response;
      try {
        res = await this.fetchWithTimeout(`${LIVE_BROWSER_BASE}/local/${purpose}/${action}`, {
          method,
          cache: 'no-store',
          headers: { [LOCAL_TOKEN_HEADER]: token, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        }, timeoutMs);
      } catch {
        throw new LocalExecutorError(0, 'O executor desta máquina não respondeu.');
      }
      const json = await res.json().catch(() => ({}));
      if (res.status === 403 && attempt === 0) continue; // token pode ter vencido entre a emissão e o uso
      if (!res.ok) throw new LocalExecutorError(res.status, (json as { error?: string })?.error ?? `O executor respondeu ${res.status}.`);
      return json as T;
    }
  }

  private async token(purpose: string, renew: boolean): Promise<string> {
    const cached = this.tokens.get(purpose);
    if (!renew && cached && cached.until > Date.now()) return cached.token;
    const issued = await firstValueFrom(this.http.post<LocalToken>(`${environment.apiUrl}ExecutionWorker/local-token`, { purpose }));
    this.tokens.set(purpose, { token: issued.token, until: new Date(issued.expiresAt).getTime() - TOKEN_MARGIN_MS });
    return issued.token;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: abort.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}
