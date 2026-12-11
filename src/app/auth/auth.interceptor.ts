import { StorageService } from '../services/storage.service';
import {inject, Injectable} from "@angular/core";
import { Observable } from "rxjs";
import { HttpClient, HttpHeaders, HttpRequest, HttpInterceptor, HttpHandler, HttpEvent } from '@angular/common/http';
import { Router } from "@angular/router";
import { tap } from "rxjs/internal/operators/tap";
import {MatSnackBar} from '@angular/material/snack-bar';
import {GlobalService} from '../services/global.service';
import {environment} from '../../environments/environment';
import {apiKeyRejectionOf, loginReturnUrl, rejectionEndsSession} from '../services/session/session-key.logic';

@Injectable({ providedIn: 'root' })

export class AuthInterceptor implements HttpInterceptor {
  constructor(
    private router: Router
    , private storageService: StorageService,
    private _globalService: GlobalService
  ) {

  }


  /** Vários 401 ao mesmo tempo (a tela dispara muitas chamadas): encerra a sessão uma vez só. */
  private static ending = false;
  private static lastUnavailableAlert = 0;

  /**
   * 0130: 401 da API principal com motivo (`{error}`) — chave vencida, revogada, antiga desativada ou inválida encerra a
   * sessão e volta ao login com o motivo; `unavailable` (o PRMake não conseguiu conferir a chave agora) só avisa.
   * true = tratado aqui.
   */
  private handleApiKeyRejection(req: HttpRequest<any>, err: any): boolean {
    if (!req.url.startsWith(environment.apiUrl)) return false;
    const rejection = apiKeyRejectionOf(err?.status, err?.error);
    if (!rejection) return false;
    if (!rejectionEndsSession(rejection)) {
      const now = Date.now();
      if (now - AuthInterceptor.lastUnavailableAlert > 30_000) {
        AuthInterceptor.lastUnavailableAlert = now;
        this._globalService.sendAlertError('O PRMake não conseguiu conferir seu acesso agora. Tente de novo em instantes.', 'OK');
      }
      return true;
    }
    if (AuthInterceptor.ending) return true;
    AuthInterceptor.ending = true;
    setTimeout(() => AuthInterceptor.ending = false, 3000);
    this.storageService.cleanAccess();
    this.storageService.removeItem('apiKey');
    const current = this.router.url || '';
    const returnUrl = loginReturnUrl(current) ?? undefined;
    void this.router.navigate(['/login'], { queryParams: { reason: rejection, returnUrl } });
    return true;
  }

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    if(this.router.url.includes('auth/')){
      let apiKey = this.storageService.getItem("apiKey");

      if (apiKey !== null) {
        const cloneReq = req.clone({
          headers: req.headers.set('x-api-key', `${apiKey}`)
        });
        return next.handle(cloneReq).pipe(
          tap(
            succ => { },
            err => {
              if (this.handleApiKeyRejection(cloneReq, err)) return;
              if (err.status === 401) {
                this._globalService.sendAlertError("Você não tem acesso ao serviço requisitado!", 'OK');
              }
            }
          )
        );

      }
    }
    var uriReq = req.url.split('//')[1].split('/')[0];
    if (
      uriReq === 'viacep.com.br'
      || uriReq === 'xtalk.ftc.br'
    ) {
      return next.handle(req.clone());
    } else {

      let token = this.storageService.getAccess().accessToken;

      // Endpoints de autenticação (login/refresh) NÃO devem disparar o fluxo de
      // "sessão expirada": um 401 aqui significa credencial inválida, tratado na
      // própria tela de login. Sem isso, a senha errada mostrava "Sessão encerrada".
      // 0125: o login por biometria (passkeys/login*) também — passkey desconhecida volta 401.
      const isAuthEndpoint = /oauth\/login|user\/refreshtoken|passkeys\/login/i.test(req.url);

      if (token && !isAuthEndpoint) {
        const cloneReq = req.clone({
          headers: req.headers.set('Authorization', `Bearer ${token}`)
        });
        return next.handle(cloneReq).pipe(
          tap(
            succ => { },
            err => {
              if (this.handleApiKeyRejection(cloneReq, err)) return;
              if (err.status === 401) {
                this.storageService.cleanAccess();
                this.router.navigateByUrl('user/lockScreen');
              }
            }
          )
        );

      }
      else {
        return next.handle(req.clone());
      }
    }


  }
}
