import { HttpBackend, HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, map, Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { StorageService } from './storage.service';
import {
  AccessKeyDto,
  AccessKeyOptions,
  CreatedAccessKey,
  LegacyUsage,
  SecuritySettings,
} from '../components/access-keys-dialog/access-keys.logic';

/** A auth responde no envelope `{object, success, message}` em boa parte das rotas; aceita os dois formatos. */
function unwrap<T>(res: any): T {
  return (res && typeof res === 'object' && 'object' in res ? res.object : res) as T;
}

/**
 * 0130 — chaves de acesso (Cime.Auth `v2/keys`): as minhas, criar/revogar, aviso de chave antiga e, para admin, todas
 * as chaves, o painel de chaves antigas em uso e as configurações de segurança.
 */
@Injectable({ providedIn: 'root' })
export class AccessKeysService {
  private readonly http = inject(HttpClient);
  /** Sem interceptadores: o "Sair" revoga a chave mesmo com a sessão já desmontada. */
  private readonly raw = new HttpClient(inject(HttpBackend));
  private readonly storage = inject(StorageService);
  private readonly base = `${environment.urlApiAuth}v2/keys`;

  private headers(): HttpHeaders {
    const access: any = this.storage.getAccess();
    return new HttpHeaders({ Authorization: `Bearer ${access?.accessToken ?? ''}` });
  }

  mine(): Observable<AccessKeyDto[]> {
    return this.http.get<any>(this.base, { headers: this.headers() })
      .pipe(map((r) => unwrap<{ items: AccessKeyDto[] }>(r)?.items ?? []));
  }

  options(): Observable<AccessKeyOptions> {
    return this.http.get<any>(`${this.base}/options`, { headers: this.headers() }).pipe(map((r) => unwrap<AccessKeyOptions>(r)));
  }

  create(body: { name: string; scopes: string[]; days: number }): Observable<CreatedAccessKey> {
    return this.http.post<any>(this.base, body, { headers: this.headers() }).pipe(map((r) => unwrap<CreatedAccessKey>(r)));
  }

  revoke(id: string, reason?: string): Observable<AccessKeyDto> {
    return this.http.post<any>(`${this.base}/${encodeURIComponent(id)}/revoke`, { reason: reason ?? null }, { headers: this.headers() })
      .pipe(map((r) => unwrap<AccessKeyDto>(r)));
  }

  revokeOthers(keepId: string | null): Observable<number> {
    return this.http.post<any>(`${this.base}/revoke-others`, { keepId }, { headers: this.headers() })
      .pipe(map((r) => unwrap<{ revoked: number }>(r)?.revoked ?? 0));
  }

  legacyMine(): Observable<LegacyUsage[]> {
    return this.http.get<any>(`${this.base}/legacy/mine`, { headers: this.headers() })
      .pipe(map((r) => unwrap<{ items: LegacyUsage[] }>(r)?.items ?? []));
  }

  // ------------------------------------------------------------ admin

  all(q: { search?: string; kind?: string; status?: string; page: number; pageSize: number }):
    Observable<{ items: AccessKeyDto[]; total: number }> {
    let params = new HttpParams().set('page', q.page).set('pageSize', q.pageSize);
    if (q.search?.trim()) params = params.set('search', q.search.trim());
    if (q.kind) params = params.set('kind', q.kind);
    if (q.status && q.status !== 'all') params = params.set('status', q.status);
    return this.http.get<any>(`${this.base}/all`, { headers: this.headers(), params })
      .pipe(map((r) => {
        const v = unwrap<{ items: AccessKeyDto[]; total: number }>(r);
        return { items: v?.items ?? [], total: v?.total ?? 0 };
      }));
  }

  legacyAll(days = 14): Observable<LegacyUsage[]> {
    return this.http.get<any>(`${this.base}/legacy`, { headers: this.headers(), params: new HttpParams().set('days', days) })
      .pipe(map((r) => unwrap<{ items: LegacyUsage[] }>(r)?.items ?? []));
  }

  settings(): Observable<SecuritySettings> {
    return this.http.get<any>(`${this.base}/settings`, { headers: this.headers() }).pipe(map((r) => unwrap<SecuritySettings>(r)));
  }

  saveSettings(s: SecuritySettings): Observable<SecuritySettings> {
    return this.http.put<any>(`${this.base}/settings`, s, { headers: this.headers() }).pipe(map((r) => unwrap<SecuritySettings>(r)));
  }

  // ------------------------------------------------------------ sessão

  /** "Sair"/fim por inatividade: revoga a chave da sessão (a própria chave é a prova). Nunca falha para quem chama. */
  revokeSession(apiKey: string | null | undefined): Promise<void> {
    if (!apiKey) return Promise.resolve();
    return firstValueFrom(this.raw.post(`${this.base}/session/revoke`, { apiKey }))
      .then(() => undefined, () => undefined);
  }
}
