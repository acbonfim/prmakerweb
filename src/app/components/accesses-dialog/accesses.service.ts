import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LocalExecutorService } from '../../services/local-executor.service';
import {
  AccessTest,
  AccessesList,
  CREDENTIALS_PURPOSE,
  DatabaseDraft,
  EnvironmentDraft,
  KnownAccesses,
  databasePayload,
  environmentPayload,
} from './accesses.logic';

/** Login no ambiente pode instalar o navegador da validação na 1ª vez (o executor espera até 4 min). */
const ENV_TEST_TIMEOUT_MS = 270_000;
const DB_TEST_TIMEOUT_MS = 90_000;

/**
 * 0109 — "Meus acessos": as senhas de banco e de ambiente ficam SÓ na máquina de cada pessoa. A lista, o salvar, o
 * remover e o testar vão para o executor desta máquina pelo canal local da 0108 (`/local/credentials/*`, token curto
 * pedido à API); a API só entrega a lista de ambientes/servidores conhecidos (sem segredo).
 */
@Injectable({ providedIn: 'root' })
export class AccessesService {
  private http = inject(HttpClient);
  private local = inject(LocalExecutorService);

  known(): Promise<KnownAccesses> {
    return firstValueFrom(this.http.get<KnownAccesses>(`${environment.apiUrl}Skills/accesses`));
  }

  list(): Promise<AccessesList> {
    return this.local.call<AccessesList>(CREDENTIALS_PURPOSE, 'GET', 'list');
  }

  saveDatabase(draft: DatabaseDraft): Promise<{ ok: boolean }> {
    return this.local.call(CREDENTIALS_PURPOSE, 'POST', 'databases/save', databasePayload(draft));
  }

  removeDatabase(alias: string): Promise<{ ok: boolean }> {
    return this.local.call(CREDENTIALS_PURPOSE, 'POST', 'databases/remove', { alias });
  }

  testDatabase(alias: string): Promise<AccessTest> {
    return this.local.call<AccessTest>(CREDENTIALS_PURPOSE, 'POST', 'databases/test', { alias }, DB_TEST_TIMEOUT_MS);
  }

  saveEnvironment(draft: EnvironmentDraft): Promise<{ ok: boolean }> {
    return this.local.call(CREDENTIALS_PURPOSE, 'POST', 'environments/save', environmentPayload(draft));
  }

  removeEnvironment(env: string, user: string): Promise<{ ok: boolean }> {
    return this.local.call(CREDENTIALS_PURPOSE, 'POST', 'environments/remove', { env, user });
  }

  testEnvironment(env: string, user: string): Promise<AccessTest> {
    return this.local.call<AccessTest>(CREDENTIALS_PURPOSE, 'POST', 'environments/test', { env, user }, ENV_TEST_TIMEOUT_MS);
  }
}
