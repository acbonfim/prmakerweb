import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { VpnWorker } from '../components/vpn/vpn.logic';

/** 0121: VPN pela barra do topo — o servidor guarda o pedido e só o executor da própria pessoa pega. */
@Injectable({ providedIn: 'root' })
export class VpnService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}Vpn`;

  /** Máquinas da pessoa com a VPN de cada uma (lista vazia = sem executor). */
  list(): Observable<VpnWorker[]> {
    return this.http.get<VpnWorker[]>(this.url);
  }

  /** Conectar com o código do autenticador. */
  connect(workerId: string, code: string): Observable<VpnWorker> {
    return this.http.post<VpnWorker>(`${this.url}/${workerId}/connect`, { code });
  }

  disconnect(workerId: string): Observable<VpnWorker> {
    return this.http.post<VpnWorker>(`${this.url}/${workerId}/disconnect`, {});
  }
}
