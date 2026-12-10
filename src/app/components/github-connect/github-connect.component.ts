import { Component, OnDestroy, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { UserIntegration } from '../../services/user-integration.service';
import { LocalExecutorError, LocalExecutorService } from '../../services/local-executor.service';
import { localNetworkPermission } from '../work-items/live-browser';
import { GitHubConnectService, GitHubConnectionResult, GitHubOAuthStatus } from './github-connect.service';
import { connectionLabel, methodLabel } from './github-connect.logic';

/** Passo do caminho B ("Usar o GitHub desta máquina"). */
type MachineStep =
  | { step: 'idle' }
  | { step: 'searching' }
  | { step: 'missing'; text: string }
  | { step: 'install' }
  | { step: 'confirm'; login: string | null }
  | { step: 'code'; code: string | null; url: string | null }
  | { step: 'sending' };

/**
 * 0108: "Minhas integrações → GitHub" em três caminhos: (A) Conectar com GitHub (app OAuth — só aparece com o servidor
 * configurado), (B) Usar o GitHub desta máquina (o executor local lê o gh e entrega o token direto à API) e (C) colar um
 * token (o formulário de sempre, logo abaixo, no diálogo). Mostra como está conectado e os alertas de organização sem
 * acesso e de conexão vencida.
 */
@Component({
  selector: 'app-github-connect',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  template: `
    <div class="gh">
      <div class="gh__status" [class.gh__status--ok]="integration().configured && connection()?.status !== 'reconnect'">
        <mat-icon>{{ integration().configured && connection()?.status !== 'reconnect' ? 'link' : 'link_off' }}</mat-icon>
        <span>{{ label() }}</span>
        @if (connection()?.renewable && connection()?.expiresAt) {
          <span class="gh__muted" matTooltip="O PRMake renova sozinho antes de vencer">· renova sozinho</span>
        }
      </div>

      @if (connection()?.status === 'reconnect') {
        <div class="gh__alert gh__alert--warn"><mat-icon>warning</mat-icon>
          <span>A autorização do GitHub venceu ou foi revogada. Conecte de novo por um dos caminhos abaixo.</span></div>
      }
      @if (accessAlert(); as alert) {
        <div class="gh__alert" [class.gh__alert--warn]="alert.warn"><mat-icon>{{ alert.warn ? 'warning' : 'info' }}</mat-icon>
          <span>{{ alert.text }}
            @if (alert.approvalUrl) { <a [href]="alert.approvalUrl" target="_blank" rel="noopener">Pedir a aprovação da organização</a> }
          </span></div>
      }
      @if (message(); as m) {
        <div class="gh__alert" [class.gh__alert--error]="m.error"><mat-icon>{{ m.error ? 'error_outline' : 'check_circle' }}</mat-icon><span>{{ m.text }}</span></div>
      }

      <div class="gh__paths">
        @if (oauth()?.enabled) {
          <button mat-flat-button color="primary" type="button" (click)="connectWeb()" [disabled]="busy()">
            <mat-icon>open_in_new</mat-icon> Conectar com GitHub
          </button>
        }
        <button mat-stroked-button type="button" (click)="useMachine()" [disabled]="busy() || machine().step === 'searching' || machine().step === 'sending'"
                [matTooltip]="machineHint()">
          @if (machine().step === 'searching' || machine().step === 'sending') { <mat-spinner diameter="16"></mat-spinner> } @else { <mat-icon>computer</mat-icon> }
          Usar o GitHub desta máquina
        </button>
        @if (integration().configured) {
          <button mat-button type="button" (click)="check()" [disabled]="busy()" matTooltip="Confere o token salvo: conta e acesso à organização">
            <mat-icon>fact_check</mat-icon> Conferir
          </button>
          <button mat-button type="button" class="gh__danger" (click)="disconnect()" [disabled]="busy()">
            <mat-icon>link_off</mat-icon> Desconectar
          </button>
        }
      </div>

      @switch (machine().step) {
        @case ('missing') {
          <div class="gh__alert gh__alert--warn"><mat-icon>computer</mat-icon><span>{{ $any(machine()).text }}</span></div>
        }
        @case ('install') {
          <div class="gh__box">
            <strong>O GitHub CLI (gh) não está instalado nesta máquina.</strong>
            <ol>
              <li>Instale: macOS <code>brew install gh</code> · Windows <code>winget install GitHub.cli</code> · Linux: veja
                <a href="https://cli.github.com" target="_blank" rel="noopener">cli.github.com</a>.</li>
              <li>Volte aqui e clique em <b>Usar o GitHub desta máquina</b> de novo.</li>
            </ol>
          </div>
        }
        @case ('confirm') {
          <div class="gh__box">
            <span>{{ $any(machine()).login ? '@' + $any(machine()).login : 'A conta do gh' }} <span class="gh__muted">(desta máquina)</span> — usar no PRMake?</span>
            <span class="gh__muted">O executor entrega o token do gh direto ao PRMake (não passa pelo navegador). O login do gh nesta máquina não muda.</span>
            <div class="gh__row">
              <button mat-flat-button color="primary" type="button" (click)="confirmUse()">Usar esta conta</button>
              <button mat-button type="button" (click)="resetMachine()">Cancelar</button>
            </div>
          </div>
        }
        @case ('code') {
          <div class="gh__box">
            @if ($any(machine()).code) {
              <span>Abra <a [href]="$any(machine()).url || 'https://github.com/login/device'" target="_blank" rel="noopener">github.com/login/device</a>
                e digite o código:</span>
              <span class="gh__code">{{ $any(machine()).code }}</span>
              <span class="gh__muted"><mat-spinner diameter="12"></mat-spinner> Esperando você autorizar no GitHub…</span>
            } @else {
              <span class="gh__muted"><mat-spinner diameter="12"></mat-spinner> Pedindo o código ao GitHub…</span>
            }
            <div class="gh__row"><button mat-button type="button" (click)="resetMachine()">Cancelar</button></div>
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .gh { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px 4px; }
    .gh__status { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; flex-wrap: wrap; }
    .gh__status mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--lt-d29922, #d29922); }
    .gh__status--ok mat-icon { color: var(--lt-3fb950, #3fb950); }
    .gh__muted { font-weight: 400; font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); display: inline-flex; align-items: center; gap: 6px; }
    .gh__paths { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .gh__paths mat-spinner { display: inline-block; margin-right: 6px; }
    .gh__alert { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; padding: 8px 10px; border-radius: 8px;
      background: rgba(56, 139, 253, 0.12); }
    .gh__alert mat-icon { font-size: 18px; width: 18px; height: 18px; flex: none; }
    .gh__alert--warn { background: rgba(210, 153, 34, 0.15); }
    .gh__alert--error { background: rgba(248, 81, 73, 0.15); }
    .gh__alert a { margin-left: 4px; }
    .gh__box { display: flex; flex-direction: column; gap: 6px; font-size: 13px; padding: 10px 12px; border-radius: 8px;
      border: 1px dashed rgb(var(--ink-rgb) / 0.15); }
    .gh__box ol { margin: 4px 0 0 18px; padding: 0; }
    .gh__row { display: flex; gap: 8px; }
    .gh__code { font-family: monospace; font-size: 22px; letter-spacing: 3px; font-weight: 700; }
    .gh__danger { color: var(--lt-ff8a8e, #ff8a8e); }
  `],
})
export class GitHubConnectComponent implements OnInit, OnDestroy {
  readonly integration = input.required<UserIntegration>();
  /** A conexão mudou (o diálogo recarrega a integração). */
  readonly changed = output<void>();

  private service = inject(GitHubConnectService);
  private local = inject(LocalExecutorService);

  readonly oauth = signal<GitHubOAuthStatus | null>(null);
  readonly machine = signal<MachineStep>({ step: 'idle' });
  readonly busy = signal(false);
  readonly message = signal<{ text: string; error: boolean } | null>(null);
  readonly lastResult = signal<GitHubConnectionResult | null>(null);
  private permission = signal<PermissionState | null>(null);
  private polling: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  readonly connection = computed(() => this.integration().connection ?? null);
  readonly label = computed(() => connectionLabel(this.integration().configured, this.connection()));

  /** Alerta de acesso à organização (o último resultado vale mais que o salvo). */
  readonly accessAlert = computed(() => {
    const r = this.lastResult();
    const c = this.connection();
    const access = r?.access ?? c?.access;
    const text = r?.accessMessage ?? c?.accessMessage;
    if (!access || access === 'ok' || access === 'unknown' || !text) return null;
    const method = r?.method ?? c?.method;
    return { text, warn: true, approvalUrl: access === 'restricted' && method === 'oauth' ? (r?.approvalUrl ?? this.oauth()?.approvalUrl ?? null) : null };
  });

  readonly machineHint = computed(() => this.permission() === 'denied'
    ? 'O Chrome está bloqueando o acesso a esta máquina: libere "apps e serviços neste dispositivo" nas permissões do site.'
    : 'Usa o gh (GitHub CLI) logado nesta máquina, pelo executor do PRMake — sem copiar token.');

  async ngOnInit(): Promise<void> {
    this.permission.set(await localNetworkPermission());
    try {
      this.oauth.set(await this.service.oauthStatus());
    } catch {
      this.oauth.set(null); // servidor sem a 0108: só os outros caminhos
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopPolling();
  }

  async connectWeb(): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      await this.service.startOAuth(); // sai da tela; volta pelo callback
    } catch (e: any) {
      this.busy.set(false);
      this.message.set({ text: e?.error?.error ?? 'Não foi possível iniciar a conexão com o GitHub.', error: true });
    }
  }

  async useMachine(): Promise<void> {
    this.message.set(null);
    this.machine.set({ step: 'searching' });
    const { hello, reason } = await this.local.hello();
    this.permission.set(await localNetworkPermission());
    if (!hello) {
      this.machine.set({ step: 'missing', text: reason === 'denied'
        ? 'O Chrome bloqueou o acesso a esta máquina. Nas permissões do site (cadeado na barra de endereço), libere "Apps e serviços neste dispositivo" e tente de novo.'
        : 'Executor desta máquina não encontrado. Instale e ligue o executor do PRMake (Meus executores) nesta máquina, ou use outro caminho.' });
      return;
    }
    if (!hello.features.includes('github')) {
      this.machine.set({ step: 'missing', text: `O executor desta máquina (${hello.version ?? 'versão antiga'}) ainda não sabe usar o GitHub — ele se atualiza sozinho em instantes; tente de novo depois.` });
      return;
    }
    try {
      const status = await this.service.localStatus();
      if (!status.installed) this.machine.set({ step: 'install' });
      else if (status.loggedIn) this.machine.set({ step: 'confirm', login: status.login ?? null });
      else await this.loginMachine();
    } catch (e) {
      this.machine.set({ step: 'missing', text: this.localError(e) });
    }
  }

  async confirmUse(): Promise<void> {
    this.machine.set({ step: 'sending' });
    try {
      const result = await this.service.useLocal();
      this.done(result, `GitHub desta máquina conectado como @${result.login}.`);
    } catch (e) {
      this.machine.set({ step: 'idle' });
      this.message.set({ text: this.localError(e), error: true });
    }
  }

  /** gh não logado: o executor roda o login do gh pela web e a tela mostra o código de uso único. */
  private async loginMachine(): Promise<void> {
    this.machine.set({ step: 'code', code: null, url: null });
    const flow = await this.service.startLocalLogin();
    this.machine.set({ step: 'code', code: flow.code ?? null, url: flow.url ?? null });
    this.poll();
  }

  private poll(): void {
    this.stopPolling();
    this.polling = setTimeout(async () => {
      if (this.destroyed || this.machine().step !== 'code') return;
      try {
        const flow = await this.service.localLoginState();
        if (flow.state === 'done') return void (await this.confirmUse());
        if (flow.state === 'failed') {
          this.machine.set({ step: 'idle' });
          this.message.set({ text: `O login do gh não terminou: ${flow.error ?? 'tente de novo'}.`, error: true });
          return;
        }
        this.machine.set({ step: 'code', code: flow.code ?? null, url: flow.url ?? null });
      } catch {
        // executor ocupado/reiniciando: tenta de novo
      }
      this.poll();
    }, 2000);
  }

  private stopPolling(): void {
    if (this.polling) clearTimeout(this.polling);
    this.polling = null;
  }

  resetMachine(): void {
    this.stopPolling();
    this.machine.set({ step: 'idle' });
  }

  async check(): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      const result = await this.service.check();
      this.done(result, result.connected
        ? `Token conferido: @${result.login} · via ${methodLabel(result.method)}.`
        : 'O GitHub não aceita mais o token salvo — conecte de novo.', !result.connected);
    } catch (e: any) {
      this.message.set({ text: e?.error?.error ?? 'Não foi possível conferir agora.', error: true });
    } finally {
      this.busy.set(false);
    }
  }

  async disconnect(): Promise<void> {
    const method = this.connection()?.method;
    const text = method === 'oauth'
      ? 'Desconectar o GitHub? A autorização do app PRMake é revogada no GitHub e o token sai do PRMake.'
      : 'Desconectar o GitHub? O token sai do PRMake (o gh desta máquina e os seus tokens no GitHub continuam como estão).';
    if (!confirm(text)) return;
    this.busy.set(true);
    try {
      await this.service.disconnect();
      this.lastResult.set(null);
      this.message.set({ text: 'GitHub desconectado.', error: false });
      this.changed.emit();
    } catch (e: any) {
      this.message.set({ text: e?.error?.error ?? 'Não foi possível desconectar.', error: true });
    } finally {
      this.busy.set(false);
    }
  }

  private done(result: GitHubConnectionResult, text: string, error = false): void {
    this.machine.set({ step: 'idle' });
    this.lastResult.set(result);
    this.message.set({ text, error });
    this.changed.emit();
  }

  private localError(e: unknown): string {
    if (e instanceof LocalExecutorError) return e.status === 0 ? 'O executor desta máquina não respondeu.' : e.message;
    return (e as any)?.error?.error ?? 'Não foi possível falar com o executor desta máquina.';
  }
}
