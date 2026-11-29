import { Injectable, Injector } from '@angular/core';
import { HttpContextToken, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';
import { UserIntegrationService } from '../services/user-integration.service';
import { MyIntegrationsDialogComponent } from '../components/my-integrations-dialog/my-integrations-dialog.component';
import { ConfigureNowService } from '../components/configure-now/configure-now.service';
import { PERSONAL_INTEGRATION_REQUIRED, configureNeed, offersDialog } from '../components/configure-now/configure-now.logic';

export { PERSONAL_INTEGRATION_REQUIRED };

/** 0111: requisição repetida depois do "configurar agora" (não oferece de novo) ou que não quer a oferta. */
export const SKIP_CONFIGURE_NOW = new HttpContextToken<boolean>(() => false);

/**
 * 403 PERSONAL_INTEGRATION_REQUIRED em qualquer chamada → avisa (uma vez por rajada) com ação "Configurar" que abre
 * "Minhas integrações", e atualiza o status (bloqueio da tela de PR).
 * 0111 ("configurar agora"): numa AÇÃO (POST/PUT/PATCH/DELETE), abre direto o passo a passo da integração que falta — ou,
 * com a IA pelo executor indisponível (409 AI_EXECUTOR_*), ligar o executor/configurar uma chave — e, depois de salvar,
 * repete a requisição uma vez: a ação continua sozinha. Leituras e recusas seguem com o aviso de antes.
 */
@Injectable({ providedIn: 'root' })
export class PersonalIntegrationInterceptor implements HttpInterceptor {
  private noticeOpen = false;

  // Injector (e não o service direto): o service usa HttpClient, que depende deste interceptor.
  constructor(private injector: Injector) {}

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    return next.handle(req).pipe(
      catchError((err: unknown) => {
        const need = configureNeed(err);
        if (!need) return throwError(() => err);
        if (need.kind === 'integration') this.injector.get(UserIntegrationService).loadStatus();
        const offer = offersDialog(req.method) && !req.context.get(SKIP_CONFIGURE_NOW)
          ? this.injector.get(ConfigureNowService).offer(need, req.urlWithParams)
          : null;
        if (!offer) {
          if (need.kind === 'integration') this.notify(need.plugins);
          return throwError(() => err);
        }
        return from(offer).pipe(switchMap((configured) => configured
          ? next.handle(req.clone({ context: req.context.set(SKIP_CONFIGURE_NOW, true) }))
          : throwError(() => err)));
      })
    );
  }

  private notify(plugins: string[]): void {
    if (this.noticeOpen) return;
    this.noticeOpen = true;

    const names = plugins.length ? `: ${plugins.join(', ')}` : '';
    const ref = this.injector.get(MatSnackBar).open(
      `Configure suas integrações pessoais para usar esta função${names}`, 'Configurar',
      { horizontalPosition: 'right', verticalPosition: 'top', duration: 10000 });
    ref.onAction().subscribe(() => this.injector.get(MatDialog).open(MyIntegrationsDialogComponent, {
      width: '640px', maxWidth: '94vw', maxHeight: '90vh', panelClass: 'custom-dialog-container',
      data: { focus: plugins[0], only: plugins.length ? plugins : undefined }
    }));
    ref.afterDismissed().subscribe(() => (this.noticeOpen = false));
  }
}
