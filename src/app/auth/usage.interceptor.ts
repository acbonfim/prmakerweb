import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, finalize, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { UsageTrackerService } from '../services/usage/usage-tracker.service';
import { describeEndpoint } from '../services/usage/usage-helpers';

/** Em andamento há mais que isto = "executando" na presença. */
const BUSY_AFTER_MS = 1_500;
/** Leitura que passa disto vira evento `slow`. */
const SLOW_READ_MS = 3_000;
const IGNORE = /\/(Usage|RealTime)\/|oauth\/login|RefreshToken|refresh-token/i;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** POSTs que só leem (listagens/buscas): contam como leitura, não como ação. */
const READ_ONLY_POST = /user\/GetAll|PhotosByExternalIds|\/search\b|\/query\b|\/Translation$/i;
/**
 * 0135: requisição que começa até este tempo depois de uma interação real é da pessoa; depois disso é automática
 * (atualização periódica, aba parada) — não marca "executando", não vira ação nem leitura lenta (erros continuam).
 */
const USER_INITIATED_WITHIN_MS = 15_000;

/**
 * Dados de uso (0079): ações (chamadas que alteram dados), erros e leituras lentas para a API e para a auth viram
 * eventos do lote; requisição demorada marca a aba como "executando" (com a área: IA, Plano de execução...). Não lê
 * corpo de requisição nem de resposta.
 */
@Injectable({ providedIn: 'root' })
export class UsageInterceptor implements HttpInterceptor {
  private readonly tracker = inject(UsageTrackerService);
  private readonly bases = [environment.apiUrl, environment.urlApiAuth].filter(Boolean) as string[];

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    if (IGNORE.test(req.url) || !this.bases.some((b) => req.url.startsWith(b))) return next.handle(req);

    const started = performance.now();
    const method = req.method.toUpperCase();
    const { area, name } = describeEndpoint(method, req.url, this.bases);
    const byUser = this.tracker.interactedWithin(USER_INITIATED_WITHIN_MS);
    let release: (() => void) | null = null;
    const busyTimer = byUser
      ? setTimeout(() => {
          release = this.tracker.busy(`${area} (${method === 'GET' ? 'carregando' : 'processando'})`);
        }, BUSY_AFTER_MS)
      : undefined;
    let status: number | null = null;
    let failed = false;

    return next.handle(req).pipe(
      tap({
        next: (event) => {
          if (event instanceof HttpResponse) status = event.status;
        },
        error: (err) => {
          failed = true;
          status = err instanceof HttpErrorResponse ? err.status : 0;
        },
      }),
      finalize(() => {
        clearTimeout(busyTimer);
        const release2 = release as (() => void) | null;
        release2?.();
        const duration = performance.now() - started;
        try {
          if (failed || (status != null && status >= 400)) {
            this.tracker.record('error', name, area, status, duration);
          } else if (!byUser) {
            /* automática: não é ação nem espera da pessoa */
          } else if (MUTATING.has(method) && !READ_ONLY_POST.test(req.url)) {
            this.tracker.record('action', name, area, status, duration);
          } else if (duration >= SLOW_READ_MS) {
            this.tracker.record('slow', name, area, status, duration);
          }
        } catch {
          /* telemetria nunca quebra a tela */
        }
      })
    );
  }
}
