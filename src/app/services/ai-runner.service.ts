import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

/** 0111: para onde vão as ações de IA da tela desta pessoa (GET AI/runner) — sem segredo. */
export interface AiRunnerInfo {
  /** auto (padrão) | provider | executor — escolha em Minhas integrações → AI Configurations → "IA da tela". */
  mode: 'auto' | 'provider' | 'executor' | string;
  route: 'provider' | 'executor';
  provider: string | null;
  hasProviderKey: boolean;
  hasExecutor: boolean;
  executorOnline: boolean;
  executorName: string | null;
  executorReason: string | null;
}

/**
 * 0111: IA da tela pelo executor — quem tem a chave de um provedor continua nele; sem chave e com o executor, as ações de IA
 * rodam pelo Claude Code da máquina da pessoa. A tela (Primeiros passos, Minhas integrações) mostra o caminho de hoje.
 */
@Injectable({ providedIn: 'root' })
export class AiRunnerService {
  private http = inject(HttpClient);
  readonly info = signal<AiRunnerInfo | null>(null);

  async load(): Promise<AiRunnerInfo | null> {
    try {
      const info = await firstValueFrom(this.http.get<AiRunnerInfo>(`${environment.apiUrl}AI/runner`));
      this.info.set(info);
      return info;
    } catch {
      // API antiga ou sem login: a tela segue sem a linha do caminho da IA.
      return this.info();
    }
  }
}

/** Texto curto do caminho da IA (null = ainda não sabe). */
export function aiRunnerSummary(info: AiRunnerInfo | null): { ready: boolean; text: string } | null {
  if (!info) return null;
  if (info.route === 'executor') {
    return info.executorOnline
      ? { ready: true, text: `Pelo executor${info.executorName ? ` (${info.executorName})` : ''} — o Claude Code da sua máquina, sem chave de API` }
      : { ready: false, text: `Pelo executor — ${info.executorReason ?? 'nenhuma máquina online agora'}` };
  }
  if (info.hasProviderKey) return { ready: true, text: `Pela sua chave de API${info.provider ? ` (${info.provider})` : ''}` };
  return { ready: false, text: 'Sem chave de API e sem executor — instale o executor (a IA passa a rodar na sua máquina) ou configure uma chave' };
}
