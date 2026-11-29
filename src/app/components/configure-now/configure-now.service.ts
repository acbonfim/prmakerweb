import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { ConfigureNeed, DISMISS_MS, actionText, isAiPlugin, needKey, recentlyDismissed } from './configure-now.logic';

/** Integrações de IA que o passo a passo mostra juntas (escolha do provedor/"IA da tela" e as chaves). */
const AI_PLUGINS = ['AI Configurations', 'Claude Plugin', 'Gemini Plugin', 'OpenAI Plugin'];

/**
 * 0111: "configurar agora" — na hora em que uma ação precisa de uma integração que falta, abre direto o passo a passo dela
 * (Minhas integrações só com ela, o guia aberto) e diz `true` quando ficou configurada, para a ação continuar sozinha. Uma
 * rajada da mesma falta usa um diálogo só; recusou, não oferece de novo por um minuto.
 */
@Injectable({ providedIn: 'root' })
export class ConfigureNowService {
  private readonly dialog = inject(MatDialog);
  private readonly inflight = new Map<string, Promise<boolean>>();
  private readonly dismissed = new Map<string, number>();

  /** Oferece para a falta vinda de uma ação (`url` diz o que a pessoa fazia). null = não oferece agora (recusou há pouco). */
  offer(need: ConfigureNeed, url: string): Promise<boolean> | null {
    const key = needKey(need);
    if (recentlyDismissed(this.dismissed.get(key), Date.now())) return null;
    const running = this.inflight.get(key);
    if (running) return running;
    const action = need.kind === 'integration' ? actionText(url, need.plugins) : 'gerar o texto com IA';
    const promise = (need.kind === 'integration'
      ? this.integration(need.plugins, action)
      : this.aiExecutor(need.code, need.message)
    ).then((ok) => {
      if (!ok) this.dismissed.set(key, Date.now());
      return ok;
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }

  /** Abre o passo a passo da(s) integração(ões) e resolve `true` quando ficou configurada. */
  async integration(plugins: readonly string[], action: string): Promise<boolean> {
    const { MyIntegrationsDialogComponent } = await import('../my-integrations-dialog/my-integrations-dialog.component');
    const ai = plugins.some(isAiPlugin);
    const ref = this.dialog.open(MyIntegrationsDialogComponent, {
      width: '640px', maxWidth: '94vw', maxHeight: '90vh', panelClass: 'custom-dialog-container',
      // IA: a configuração da IA e as chaves dos provedores juntas (as que não existem são ignoradas).
      data: { focus: plugins[0], only: plugins.length ? (ai ? [...new Set([...plugins, ...AI_PLUGINS])] : [...plugins]) : undefined,
              reason: action, closeWhenConfigured: true, executorAlternative: ai }
    });
    return (await firstValueFrom(ref.afterClosed())) === 'configured';
  }

  /** IA pelo executor indisponível/sem resposta: ligar o executor, configurar uma chave ou tentar de novo. */
  async aiExecutor(code: string, message: string): Promise<boolean> {
    const { AiExecutorNeededDialogComponent } = await import('./ai-executor-needed-dialog.component');
    const ref = this.dialog.open(AiExecutorNeededDialogComponent, {
      width: '520px', maxWidth: '94vw', panelClass: 'custom-dialog-container', autoFocus: false, data: { code, message }
    });
    return (await firstValueFrom(ref.afterClosed())) === 'retry';
  }

  /** Para os testes e para quem quer reabrir logo: esquece as recusas. */
  reset(): void {
    this.dismissed.clear();
  }
}

export { DISMISS_MS };
