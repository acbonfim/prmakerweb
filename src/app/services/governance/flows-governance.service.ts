import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { FlowDetail, FlowSaveBody, FlowView } from './flows-governance.model';

/**
 * 0113: fluxos conhecidos (Bug, US, RCA). Ler vale para qualquer pessoa autenticada; gravar, voltar ao padrão e voltar a
 * uma revisão é de admin (a API confere).
 */
@Injectable({ providedIn: 'root' })
export class FlowsGovernanceService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}Governance/flows`;

  list(): Observable<{ flows: FlowView[] }> {
    return this.http.get<{ flows: FlowView[] }>(this.base);
  }

  get(key: string): Observable<FlowDetail> {
    return this.http.get<FlowDetail>(`${this.base}/${encodeURIComponent(key)}`);
  }

  save(key: string, body: FlowSaveBody): Observable<FlowView> {
    return this.http.put<FlowView>(`${this.base}/${encodeURIComponent(key)}`, body);
  }

  reset(key: string, reason: string | null): Observable<FlowView> {
    return this.http.post<FlowView>(`${this.base}/${encodeURIComponent(key)}/reset`, { reason });
  }

  restore(key: string, revision: number, reason: string | null): Observable<FlowView> {
    return this.http.post<FlowView>(`${this.base}/${encodeURIComponent(key)}/restore`, { revision, reason });
  }
}
