import { Injectable, inject } from '@angular/core';
import { LocalExecutorService } from '../../services/local-executor.service';
import { CloneResult, LocalReposList, REPOS_PURPOSE } from './repos.logic';

/**
 * 0110 — tela "Repositórios": lista, clonar agora, atualizar o gerenciado e escolher entre dois clones vão para o executor
 * desta máquina pelo canal local (`/local/repos/*`, token curto pedido à API). Nada passa pela API além do token.
 */
@Injectable({ providedIn: 'root' })
export class ReposLocalService {
  private local = inject(LocalExecutorService);

  list(): Promise<LocalReposList> {
    return this.local.call<LocalReposList>(REPOS_PURPOSE, 'GET', 'list');
  }

  clone(repo: string): Promise<CloneResult> {
    return this.local.call<CloneResult>(REPOS_PURPOSE, 'POST', 'clone', { repo });
  }

  fetch(repo: string): Promise<{ ok: boolean; message: string; fetchedAt?: string }> {
    return this.local.call(REPOS_PURPOSE, 'POST', 'fetch', { repo }, 200_000);
  }

  choose(repo: string, path: string): Promise<{ ok: boolean }> {
    return this.local.call(REPOS_PURPOSE, 'POST', 'choose', { repo, path });
  }
}
