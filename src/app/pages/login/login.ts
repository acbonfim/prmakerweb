import {Component, HostListener, inject, signal, type OnInit} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatCardModule } from '@angular/material/card';
import { ForgotPasswordDialogComponent } from './forgot-password-dialog.component';
import {MatFormFieldControl, MatFormFieldModule} from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { GlobalService } from '../../services/global.service';
import { AuthService } from '../../services/auth.service';
import { StorageService } from '../../services/storage.service';
import { WsService } from '../../services/ws.service';
import { UsageTrackerService } from '../../services/usage/usage-tracker.service';
import {JwtHelperService} from '@auth0/angular-jwt';
import { login } from '../../interfaces/login';
import {MatSliderModule} from '@angular/material/slider';
import {MatSlideToggleModule} from '@angular/material/slide-toggle';
import {MatButtonModule} from '@angular/material/button';
import {MatInputModule} from '@angular/material/input';
import { PasskeyService } from '../../services/passkey/passkey.service';
import { PasskeyOfferDialogComponent } from '../../components/passkey/passkey-offer-dialog.component';
import { IdleService } from '../../services/session/idle.service';
import { isPermitPage, loginReturnUrl, sanitizeRememberedLogin, sessionEndedMessage } from '../../services/session/session-key.logic';

@Component({
    selector: 'login-login',
    templateUrl: './login.html',
    styleUrl: './login.scss',
    standalone: true,
  imports: [
    MatCardModule,
    MatFormFieldModule,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSliderModule,
    MatSlideToggleModule,
    MatButtonModule,
    MatIconModule,
    MatInputModule,
    MatDialogModule,

  ],
})
export class Login implements OnInit {

    isDesktop = false;
    hide = true;
    load = signal(false);
    jwtHelper = new JwtHelperService();

    creds: login | undefined = {
      username: '',
      password: ''
    };

    salvarLogin = false;

    // 0125 — entrar com biometria (passkey) e volta depois da inatividade.
    private readonly passkeys = inject(PasskeyService);
    private readonly route = inject(ActivatedRoute);
    private readonly idle = inject(IdleService);
    /** 'passkey' = o aparelho tem a biometria ativa: a ação principal é ela; 'password' = formulário de sempre. */
    readonly mode = signal<'passkey' | 'password'>('password');
    readonly passkeyBusy = signal(false);
    /** O aparelho tem biometria (mostra "Entrar com <recurso>" também no modo senha — passkey de outro aparelho). */
    readonly passkeySupported = signal(false);
    readonly notice = signal<string | null>(null);
    readonly passkeyLabel = this.passkeys.label;
    private returnUrl: string | null = null;

    constructor(
        private _globalService: GlobalService
        , private _authService: AuthService
        , private _storageService: StorageService,
        private _wsService: WsService,
        public dialog: MatDialog
    ) {

    }

    openForgotPassword() {
        this.dialog.open(ForgotPasswordDialogComponent, {
            width: '420px',
            data: { userName: this.creds?.username || '' }
        });
    }

    ngOnInit(): void {
        this.getLoginCreds();
        this.getAccess();
        this.readReturn();
        void this.preparePasskey();

        const token = this._storageService.getAccess().accessToken;

      if (token && !this.jwtHelper.isTokenExpired(token)) {
        this._authService.scheduleTokenRefresh();
      }

        console.log("exp", this.jwtHelper.isTokenExpired(token))
    }

  @HostListener('window:resize')
  onResize() {
    this.isDesktop = this._globalService.isDesktop();
    }

    login() {
        if (this.creds) {

        this.load.set(true);

        this._authService.login(this.creds).subscribe(
            (_retorno: any) => {
            this.load.set(false);
            this._globalService.log(_retorno, "LOGUEI")
            if (_retorno.success) {
                const userName = _retorno.object?.user?.userName || this.creds?.username || '';
                this.completeLogin(_retorno, () => {
                    // 0130: "Lembrar login" guarda só o usuário — nunca a senha.
                    if (this.salvarLogin) {
                      this._storageService.setItem("loginAccess", { username: this.creds?.username ?? '' });
                    } else {
                      this.clearAccess()
                    }
                    void this.offerPasskey(userName);
                });
            }
            }, error => {
            this.load.set(false);
            this._globalService.sendAlertError(this.getLoginErrorMessage(error), 'OK');
            }
        );
        }

    }

  /**
   * Depois do login (senha ou biometria): guarda o acesso, gera a api-key, abre o tempo real e vai para a tela de
   * antes da inatividade (ou o painel). `after` roda já com a api-key gravada.
   */
  private completeLogin(retorno: any, after?: () => void): void {
    this._storageService.setAccess(retorno.object);
    this._authService.scheduleTokenRefresh();
    const proceed = () => {
      // 0079: sessão de uso nova nesta aba, com o evento de login.
      UsageTrackerService.markLogin();
      // 0125: entrar conta como uso (o login por biometria pode não ter clique nem tecla).
      this.idle.markActive();

      if (this.returnUrl) this._globalService.navigateToByUrl(this.returnUrl);
      else this._globalService.navigateTo('/auth/dashboard');
      this._wsService.startConnection();
      this._globalService.sendAlert(retorno.message, 'Ok');
      after?.();
    };
    // 0130: a chave da sessão já vem no login; sem ela (auth antiga), pede à parte como antes.
    if (this._authService.storeSessionKey(retorno.object)) {
      proceed();
      return;
    }
    this._authService.generateApiKey().subscribe(
      (retApiKey: any) => {
        this._storageService.setItem("apiKey", retApiKey.object.apiKey);
        proceed();
      }, () => {
        this.load.set(false);
        this.passkeyBusy.set(false);
        this._globalService.sendAlertError('Não foi possível concluir o login. Tente novamente.', 'OK');
      });
  }

  /** `?reason=idle&returnUrl=/auth/...` (sessão encerrada por inatividade). Só volta para telas internas. */
  private readReturn(): void {
    const q = this.route.snapshot.queryParamMap;
    const reason = q.get('reason');
    if (reason === 'idle') {
      this.notice.set('Sua sessão foi encerrada por inatividade. Entre de novo para continuar de onde parou.');
    } else if (reason) {
      // 0130: a chave da sessão venceu, foi revogada ou é antiga (ver AuthInterceptor).
      this.notice.set(sessionEndedMessage(reason));
    }
    // 0131: também a tela do "Permitir" do Claude Code (com o pedido na query).
    this.returnUrl = loginReturnUrl(q.get('returnUrl'));
  }

  /** Com a biometria ativa neste aparelho, a tela abre pedindo só ela (onde o navegador deixa, já dispara). */
  private async preparePasskey(): Promise<void> {
    const supported = await this.passkeys.isSupported();
    this.passkeySupported.set(supported);
    if (supported && this.passkeys.getMark()) {
      this.mode.set('passkey');
      void this.passkeyLogin();
    }
  }

  /** Entrar com a biometria (botão ou disparo ao abrir a tela). Cancelado/sem gesto não mostra erro. */
  async passkeyLogin(): Promise<void> {
    if (this.passkeyBusy()) return;
    this.passkeyBusy.set(true);
    const r = await this.passkeys.login();
    if (r.kind === 'ok') {
      this.completeLogin(r.retorno);
      return;
    }
    this.passkeyBusy.set(false);
    if (r.kind === 'unknown') {
      this.mode.set('password');
      this._globalService.sendAlertError('A biometria deste aparelho não vale mais. Entre com a senha e ative de novo.', 'OK');
    } else if (r.kind === 'error') {
      this._globalService.sendAlertError(this.getLoginErrorMessage({ error: { message: r.message } }), 'OK');
    }
    // cancelled: a pessoa fechou o pedido do sistema (ou o navegador exigiu um toque) — o botão continua ali.
  }

  usePassword(): void {
    this.mode.set('password');
  }

  /** Depois do login com senha: oferece a biometria se o aparelho tem, a pessoa não recusou e a configuração deixa. */
  private async offerPasskey(userName: string): Promise<void> {
    if (!this.idle.settings().passkeyOfferEnabled) return;
    // 0131/0132: indo para um "Permitir" (Claude Code, máquina), nada de janela por cima.
    if (isPermitPage(this.returnUrl)) return;
    if (!(await this.passkeys.shouldOffer(userName))) return;
    // Outra janela já aberta (ex.: "Primeiros passos"): a oferta espera ela fechar para não empilhar. O guia, por sua
    // vez, espera a oferta quando ela abre antes.
    if (this.dialog.openDialogs.length) await firstValueFrom(this.dialog.afterAllClosed);
    this.dialog.open(PasskeyOfferDialogComponent, {
      data: { userName },
      width: '420px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: false,
      closeOnNavigation: false,
    });
  }

  // Traduz o erro do backend para uma mensagem clara do motivo da falha de login.
  private getLoginErrorMessage(error: any): string {
    const backend = error?.error?.message || error?.error?.Message || '';
    const status = error?.status;

    const map: { [key: string]: string } = {
      'Usuario não encontrado': 'Usuário não encontrado. Verifique o nome de usuário/e-mail digitado.',
      'Senha incorreta': 'Senha incorreta. Verifique e tente novamente.',
      'Usuario desativado': 'Este usuário está desativado. Procure um administrador.',
      'E-mail não confirmado!': 'Você ainda não confirmou seu e-mail. Use o link de primeiro acesso enviado à sua caixa de entrada.'
    };

    if (backend && map[backend]) return map[backend];
    if (backend) return backend;

    if (status === 0) return 'Não foi possível conectar ao servidor de autenticação. Tente novamente.';
    if (status === 401) return 'Senha incorreta. Verifique e tente novamente.';
    if (status === 404) return 'Usuário não encontrado. Verifique o nome de usuário/e-mail digitado.';
    if (status === 403) return 'Acesso negado. Usuário desativado ou e-mail não confirmado.';

    return 'Não foi possível fazer login. Tente novamente.';
  }

  getLoginCreds() {
    // 0130: versões antigas guardavam a senha junto — regrava só com o usuário.
    const { value, rewrite } = sanitizeRememberedLogin(this._storageService.getItem("loginAccess"));
    if (rewrite) {
      if (value) this._storageService.setItem("loginAccess", value);
      else this._storageService.removeItem("loginAccess");
    }
    if (value) {
      this.creds = { username: value.username, password: '' };
      this.salvarLogin = true;
    } else {
      this.creds = {
        username: '',
        password: ''
      };
    }
  }

    getAccess() {
        this._globalService.log(this._storageService.getAccess(), "ACCESS_")
    }

    /** Sem "Lembrar login": apaga o usuário guardado (a chave real no localStorage é o hash do identificador). */
    clearAccess() {
        this._storageService.removeItem("loginAccess");
    }

    async refresh() {

        return await this._authService.tryRefreshingTokens();
    }

}
