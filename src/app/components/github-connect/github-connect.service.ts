import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LocalExecutorService } from '../../services/local-executor.service';
import { OAuthReturn, oauthErrorText, parseOAuthReturn, withoutOAuthParams } from './github-connect.logic';

export interface GitHubOAuthStatus {
  enabled: boolean;
  reason: string | null;
  organization: string | null;
  approvalUrl: string | null;
}

/** Resultado de conectar/conferir (nunca traz o token). */
export interface GitHubConnectionResult {
  connected: boolean;
  method: string | null;
  login: string | null;
  organization: string | null;
  access: 'ok' | 'restricted' | 'sso' | 'none' | 'unknown' | null;
  accessMessage: string | null;
  expiresAt: string | null;
  approvalUrl: string | null;
}

/** `GET /local/github/status` do executor desta máquina. */
export interface GhLocalStatus {
  installed: boolean;
  version?: string | null;
  loggedIn: boolean;
  login?: string | null;
  loginFlow?: GhLoginFlow | null;
}

export interface GhLoginFlow {
  state: 'idle' | 'waiting' | 'done' | 'failed';
  code?: string | null;
  url?: string | null;
  error?: string | null;
}

/**
 * 0108: conectar o GitHub em três caminhos — (A) "Conectar com GitHub" (app OAuth, pela web), (B) "Usar o GitHub desta
 * máquina" (o executor lê o gh e entrega o token direto à API) e (C) colar um token (o formulário de sempre).
 */
@Injectable({ providedIn: 'root' })
export class GitHubConnectService {
  private http = inject(HttpClient);
  private local = inject(LocalExecutorService);
  private base = `${environment.apiUrl}GitHub`;

  oauthStatus(): Promise<GitHubOAuthStatus> {
    return firstValueFrom(this.http.get<GitHubOAuthStatus>(`${this.base}/oauth/status`));
  }

  /** Vai para o GitHub autorizar; volta para esta mesma tela (o callback devolve o código e a tela conclui). */
  async startOAuth(): Promise<void> {
    const returnPath = withoutOAuthParams(location.pathname, location.search);
    const { url } = await firstValueFrom(this.http.get<{ url: string }>(`${this.base}/oauth/start`, { params: { returnPath } }));
    location.assign(url);
  }

  completeOAuth(code: string, state: string): Promise<GitHubConnectionResult> {
    return firstValueFrom(this.http.post<GitHubConnectionResult>(`${this.base}/oauth/complete`, { code, state }));
  }

  check(): Promise<GitHubConnectionResult> {
    return firstValueFrom(this.http.post<GitHubConnectionResult>(`${this.base}/connection/check`, {}));
  }

  disconnect(): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.base}/connection`));
  }

  // Caminho B — executor desta máquina (o token do gh nunca passa por aqui)
  localStatus(): Promise<GhLocalStatus> {
    return this.local.call<GhLocalStatus>('github', 'GET', 'status');
  }

  useLocal(): Promise<GitHubConnectionResult> {
    return this.local.call<GitHubConnectionResult>('github', 'POST', 'use');
  }

  startLocalLogin(): Promise<GhLoginFlow> {
    return this.local.call<GhLoginFlow>('github', 'POST', 'login');
  }

  localLoginState(): Promise<GhLoginFlow> {
    return this.local.call<GhLoginFlow>('github', 'GET', 'login');
  }

  /**
   * Voltou do GitHub (callback do OAuth)? Conclui com a api-key de quem está logado e limpa a URL. null = não é um retorno.
   */
  async handleOAuthReturn(): Promise<{ ok: boolean; text: string; result?: GitHubConnectionResult } | null> {
    const ret: OAuthReturn | null = parseOAuthReturn(location.search);
    if (!ret) return null;
    history.replaceState(history.state, '', withoutOAuthParams(location.pathname, location.search, location.hash));
    if (ret.error || !ret.code || !ret.state) return { ok: false, text: oauthErrorText(ret.error ?? 'code') };
    try {
      const result = await this.completeOAuth(ret.code, ret.state);
      return { ok: true, text: result.login ? `GitHub conectado como @${result.login}.` : 'GitHub conectado.', result };
    } catch (e: any) {
      return { ok: false, text: e?.error?.error ?? 'Não foi possível concluir a conexão com o GitHub.' };
    }
  }
}
