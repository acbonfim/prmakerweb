import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LocalExecutorError, LocalExecutorService } from '../../services/local-executor.service';
import { VPN_LOCAL_PURPOSE, VpnLocalInfo, VpnSetupJob, VpnWorker } from './vpn.logic';

type Phase = 'idle' | 'checking' | 'elsewhere' | 'form' | 'running' | 'done' | 'error';
const POLL_MS = 1500;

/**
 * 0121: "Preparar esta máquina" no painel da VPN. Só funciona com o PRMake aberto NO computador do executor: a tela fala
 * com o executor de lá (canal local, token da própria pessoa) e manda a senha da VPN direto para ele — nunca ao servidor.
 * O executor instala o programa da VPN se faltar e o computador pede a senha de administrador na janela do sistema.
 */
@Component({
  selector: 'app-vpn-setup',
  standalone: true,
  imports: [MatIconModule, MatButtonModule, MatProgressSpinnerModule],
  template: `
    @switch (phase()) {
      @case ('idle') {
        @if (prominent()) {
          <div class="vs vs--box">
            <span>Para conectar pelo PRMake, prepare uma vez o computador <strong>{{ worker().name }}</strong>.</span>
            <button mat-flat-button type="button" (click)="check()"><mat-icon>build</mat-icon> Preparar esta máquina</button>
            <span class="vs__hint">Abra o PRMake nesse computador e clique aqui. Ele instala o que falta e pede a senha de administrador uma vez.</span>
          </div>
        } @else {
          <button type="button" class="vs__link" (click)="check()">{{ worker().vpn.configured ? 'Preparar de novo (trocar a senha da VPN)' : 'Preparar para conectar pelo PRMake' }}</button>
        }
      }
      @case ('checking') {
        <div class="vs__row"><mat-progress-spinner mode="indeterminate" diameter="16" /><span>Procurando o executor deste computador…</span></div>
      }
      @case ('elsewhere') {
        <div class="vs vs--box"><span>{{ message() }}</span>
          <button type="button" class="vs__link" (click)="phase.set('idle')">Entendi</button></div>
      }
      @case ('form') {
        <form class="vs vs--box" (submit)="$event.preventDefault(); start()">
          @if ((info()?.profiles?.length ?? 0) > 1) {
            <label class="vs__label" for="vpn-profile">Perfil</label>
            <select id="vpn-profile" class="vs__input" [value]="profileId()" (change)="pickProfile($any($event.target).value)">
              @for (p of info()!.profiles; track p.id) { <option [value]="p.id">{{ p.name }}</option> }
            </select>
          } @else {
            <div class="vs__meta"><mat-icon>badge</mat-icon><span>{{ info()?.profiles?.[0]?.name }}</span></div>
          }
          <label class="vs__label" for="vpn-user">Usuário da VPN</label>
          <input id="vpn-user" class="vs__input" type="text" autocomplete="username" [value]="username()"
                 (input)="username.set($any($event.target).value)" />
          <label class="vs__label" for="vpn-pass">Senha da VPN</label>
          <input id="vpn-pass" class="vs__input" type="password" autocomplete="current-password" [value]="password()"
                 [placeholder]="info()?.configured ? 'deixe em branco para manter a atual' : ''"
                 (input)="password.set($any($event.target).value)"
                 (keydown.enter)="$event.preventDefault(); password.set($any($event.target).value); start()" />
          <span class="vs__hint">A senha fica só neste computador. O computador vai pedir a senha de administrador uma vez.</span>
          <div class="vs__actions">
            <button mat-flat-button type="submit">Preparar</button>
            <button mat-button type="button" (click)="phase.set('idle')">Cancelar</button>
          </div>
        </form>
      }
      @case ('running') {
        <div class="vs vs--box" role="status">
          <div class="vs__row"><mat-progress-spinner mode="indeterminate" diameter="16" /><strong>Preparando este computador…</strong></div>
          <span>{{ step() }}</span>
        </div>
      }
      @case ('done') {
        <div class="vs vs--ok" role="status"><mat-icon>check_circle</mat-icon><span>Pronto! Agora é só digitar o código do autenticador e conectar.</span></div>
      }
      @case ('error') {
        <div class="vs vs--warn" role="alert"><mat-icon>error</mat-icon><span>{{ message() }}</span></div>
        <button type="button" class="vs__link" (click)="retry()">Tentar de novo</button>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .vs { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; line-height: 1.5; }
    .vs--box { padding: 10px; border-radius: 8px; background: color-mix(in srgb, var(--mat-sys-on-surface) 6%, transparent); }
    .vs--box button[mat-flat-button] { align-self: flex-start; }
    .vs--ok { flex-direction: row; align-items: flex-start; gap: 8px; padding: 8px 10px; border-radius: 8px; color: var(--lt-3fb950, #3fb950); background: rgba(63, 185, 80, .10); }
    .vs--warn { flex-direction: row; align-items: flex-start; gap: 8px; padding: 8px 10px; border-radius: 8px; color: var(--lt-d29922, #d29922); background: rgba(210, 153, 34, .10); }
    .vs--ok mat-icon, .vs--warn mat-icon { flex: none; font-size: 18px; width: 18px; height: 18px; }
    .vs__row { display: flex; align-items: center; gap: 8px; }
    .vs__hint { font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .vs__label { font-size: 12px; font-weight: 600; color: color-mix(in srgb, var(--mat-sys-on-surface) 72%, transparent); }
    .vs__input { font: inherit; font-size: 13.5px; padding: 6px 8px; border-radius: 8px; color: inherit;
      background: color-mix(in srgb, var(--mat-sys-on-surface) 6%, transparent); border: 1px solid rgb(var(--ink-rgb) / .16); }
    .vs__input:focus { outline: 2px solid var(--lt-58a6ff, #58a6ff); outline-offset: 1px; }
    .vs__meta { display: flex; align-items: center; gap: 6px; }
    .vs__meta mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .vs__actions { display: flex; gap: 8px; margin-top: 4px; }
    .vs__link { align-self: flex-start; padding: 0; border: 0; background: none; cursor: pointer; font: inherit; font-size: 12.5px;
      color: var(--lt-58a6ff, #58a6ff); text-decoration: underline; text-underline-offset: 2px; }
  `],
})
export class VpnSetupComponent {
  private readonly local = inject(LocalExecutorService);
  private readonly destroyRef = inject(DestroyRef);

  readonly worker = input.required<VpnWorker>();
  /** Caixa em destaque (máquina sem preparo) ou só um link (preparar de novo). */
  readonly prominent = input(true);
  /** Preparo terminou bem (o painel recarrega o estado). */
  readonly prepared = output<void>();

  readonly phase = signal<Phase>('idle');
  readonly message = signal('');
  readonly info = signal<VpnLocalInfo | null>(null);
  readonly profileId = signal<string | null>(null);
  readonly username = signal('');
  readonly password = signal('');
  readonly step = signal('');
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => { if (this.timer) clearTimeout(this.timer); });
  }

  /** Este aparelho é o computador do executor? (o executor local diz de qual máquina é). */
  async check(): Promise<void> {
    const w = this.worker();
    this.phase.set('checking');
    const { hello, reason } = await this.local.hello();
    if (!hello) {
      this.elsewhere(reason === 'denied'
        ? 'O navegador bloqueou o acesso ao executor deste computador. Libere o acesso à rede local para este site e tente de novo.'
        : `O preparo é feito no próprio computador ${w.name}: abra o PRMake nele e clique em "Preparar esta máquina".`);
      return;
    }
    if (!hello.features.includes(VPN_LOCAL_PURPOSE)) {
      this.elsewhere('O executor deste computador ainda está se atualizando. Tente de novo em alguns minutos.');
      return;
    }
    try {
      const info = await this.local.call<VpnLocalInfo>(VPN_LOCAL_PURPOSE, 'GET', 'info');
      if (info.workerId && info.workerId.toLowerCase() !== w.workerId.toLowerCase()) {
        this.elsewhere(`Este computador é outro executor (${hello.worker ?? 'outra máquina'}). Abra o PRMake no computador ${w.name} para prepará-lo.`);
        return;
      }
      this.info.set(info);
      if (info.job?.running) { this.phase.set('running'); this.poll(); return; }
      if (!info.profiles.length) {
        this.fail('Não achei o perfil do OpenVPN Connect neste computador. Importe o perfil no OpenVPN Connect e tente de novo.');
        return;
      }
      const first = info.profiles[0];
      this.profileId.set(first.id);
      this.username.set(info.username ?? first.username ?? '');
      this.password.set('');
      this.phase.set('form');
      setTimeout(() => (document.getElementById(this.username() ? 'vpn-pass' : 'vpn-user') as HTMLInputElement | null)?.focus(), 50);
    } catch (e) {
      this.fail(e instanceof LocalExecutorError ? e.message : 'O executor deste computador não respondeu.');
    }
  }

  pickProfile(id: string): void {
    this.profileId.set(id);
    const p = this.info()?.profiles.find((x) => x.id === id);
    if (p?.username) this.username.set(p.username);
  }

  async start(): Promise<void> {
    if (this.phase() !== 'form') return;
    const info = this.info();
    if (!this.username().trim()) { this.fail('Informe o usuário da VPN.', true); return; }
    if (!this.password() && !info?.configured) { this.fail('Informe a senha da VPN.', true); return; }
    try {
      await this.local.call(VPN_LOCAL_PURPOSE, 'POST', 'setup',
        { profileId: this.profileId(), username: this.username().trim(), password: this.password() });
      this.password.set('');
      this.step.set('Começando…');
      this.phase.set('running');
      this.poll();
    } catch (e) {
      this.fail(e instanceof LocalExecutorError ? e.message : 'O executor deste computador não respondeu.', true);
    }
  }

  retry(): void {
    this.phase.set(this.info() ? 'form' : 'idle');
  }

  private poll(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      try {
        const job = await this.local.call<VpnSetupJob>(VPN_LOCAL_PURPOSE, 'GET', 'setup');
        if (job.step) this.step.set(job.step);
        if (job.running) { this.poll(); return; }
        if (job.ok) { this.phase.set('done'); this.prepared.emit(); }
        else this.fail(job.error ?? 'O preparo não terminou.', true);
      } catch {
        this.poll(); // o executor pode ter reiniciado o serviço da rede; tenta de novo
      }
    }, POLL_MS);
  }

  private elsewhere(text: string): void {
    this.message.set(text);
    this.phase.set('elsewhere');
  }

  private fail(text: string, keepForm = false): void {
    this.message.set(text);
    this.phase.set('error');
    if (!keepForm) this.info.set(null);
  }
}
