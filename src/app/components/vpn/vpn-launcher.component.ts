import { Component, DestroyRef, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CdkOverlayOrigin } from '@angular/cdk/overlay';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Subscription } from 'rxjs';
import { CcPopoverComponent } from '../popover/cc-popover.component';
import { VpnService } from '../../services/vpn.service';
import { WsService } from '../../services/ws.service';
import { StorageService } from '../../services/storage.service';
import { EXECUTION_PENDING_GROUP } from '../execution-plan/execution-plan.model';
import {
  SETUP_COMMAND, VPN_CHANGED_EVENT, VpnWorker, canConnect, canDisconnect, cleanCode, headline, needsSetup, pickWorker,
  sinceLabel, tone,
} from './vpn.logic';

const CHOSEN_KEY = 'prmake.vpn.worker';
/** Sem novidade pelo tempo real: confere de vez em quando (executor que desligou não avisa). */
const IDLE_POLL_MS = 120_000;
/** Pedido em andamento: confere rápido (o tempo real costuma chegar antes). */
const BUSY_POLL_MS = 4_000;

/**
 * 0121: VPN na barra do topo (ao lado do tradutor). Círculo verde = conectada, vermelho = desconectada, âmbar pulsando =
 * conectando ou pedindo o código, cinza = executor desligado/sem a VPN preparada. O painel manda o código do
 * autenticador para o executor DA PRÓPRIA PESSOA (de qualquer lugar, inclusive do celular). Some para quem não tem executor.
 */
@Component({
  selector: 'app-vpn-launcher',
  standalone: true,
  imports: [CdkOverlayOrigin, CcPopoverComponent, MatIconModule, MatButtonModule, MatTooltipModule, MatProgressSpinnerModule],
  template: `
    @if (workers().length > 0) {
      <button type="button" class="vl" [class]="'vl vl--' + tone()" [class.vl--open]="open()"
              cdkOverlayOrigin #origin="cdkOverlayOrigin" (click)="toggle(origin)"
              [matTooltip]="open() ? '' : title()" [attr.aria-label]="title()" aria-haspopup="dialog"
              [attr.aria-expanded]="open()" data-tour="vpn">
        <span class="vl__glow"></span>
        <mat-icon class="vl__icon">vpn_lock</mat-icon>
      </button>
    }
    <cc-popover #pop maxWidth="min(380px, calc(100vw - 24px))" (opened)="onOpened()" (closed)="open.set(false)">
      @if (worker(); as w) {
        <div class="vp">
          <div class="vp__head">
            <span class="vp__dot" [class]="'vp__dot vp__dot--' + tone()"></span>
            <strong class="vp__title">{{ title() }}</strong>
          </div>

          @if (workers().length > 1) {
            <select class="vp__select" aria-label="Máquina" [value]="w.workerId" (change)="choose($any($event.target).value)">
              @for (m of workers(); track m.workerId) {
                <option [value]="m.workerId">{{ m.name }}{{ m.online ? '' : ' (desligado)' }}</option>
              }
            </select>
          } @else {
            <div class="vp__meta"><mat-icon>computer</mat-icon><span>{{ w.name }}</span></div>
          }
          @if (w.vpn.state === 'connected' && since()) {
            <div class="vp__meta"><mat-icon>schedule</mat-icon><span>Conectada {{ since() }}</span></div>
          }
          @if (w.vpn.profile) {
            <div class="vp__meta"><mat-icon>badge</mat-icon><span class="vp__profile">{{ w.vpn.profile }}</span></div>
          }

          @if (!w.online) {
            <div class="vp__note"><mat-icon>power_off</mat-icon>
              <span>O executor de {{ w.name }} está desligado. Ligue o computador (ou o executor) para usar a VPN por aqui.</span></div>
          } @else if (!w.supported) {
            <div class="vp__note"><mat-icon>update</mat-icon>
              <span>O executor desta máquina vai se atualizar sozinho em alguns minutos para cuidar da VPN.</span></div>
          } @else if (setup()) {
            <div class="vp__setup">
              <span>Prepare uma vez no computador <strong>{{ w.name }}</strong>: abra o terminal e rode</span>
              <div class="vp__cmd">
                <code>{{ setupCommand }}</code>
                <button mat-icon-button type="button" class="vp__copy" (click)="copySetup()"
                        [matTooltip]="copied() ? 'Copiado' : 'Copiar'" aria-label="Copiar o comando">
                  <mat-icon>{{ copied() ? 'check' : 'content_copy' }}</mat-icon>
                </button>
              </div>
              <span class="vp__hint">Ele usa o perfil do OpenVPN Connect e guarda a senha da VPN só no computador.</span>
            </div>
          }

          @if (w.online && w.vpn.message) {
            <div class="vp__note vp__note--warn"><mat-icon>warning</mat-icon><span>{{ w.vpn.message }}</span></div>
          }

          @if (w.pending) {
            <div class="vp__busy" role="status">
              <mat-progress-spinner mode="indeterminate" diameter="16" />
              <span>{{ w.pending.claimed ? (w.pending.action === 'connect' ? 'O executor está conectando…' : 'O executor está desligando…')
                                         : 'Esperando o executor pegar o pedido…' }}</span>
            </div>
          }

          @if (connectable()) {
            <form class="vp__form" (submit)="$event.preventDefault(); connect()">
              <label class="vp__label" for="vpn-code">Código do autenticador</label>
              <div class="vp__row">
                <input #codeInput id="vpn-code" class="vp__code" type="text" inputmode="numeric" autocomplete="one-time-code"
                       maxlength="9" placeholder="000000" [value]="code()" (input)="code.set($any($event.target).value)"
                       (keydown.enter)="$event.preventDefault(); code.set($any($event.target).value); connect()"
                       aria-label="Código do autenticador" />
                <button mat-flat-button type="submit" class="vp__go" [disabled]="!validCode() || sending()">Conectar</button>
              </div>
            </form>
          }

          @if (disconnectable()) {
            <button mat-stroked-button type="button" class="vp__off" [disabled]="sending()" (click)="disconnect()">
              <mat-icon>link_off</mat-icon> Desligar a VPN
            </button>
          } @else if (w.vpn.state === 'connected' && w.vpn.via !== 'prmake' && w.online) {
            <div class="vp__hint">Ligada fora do PRMake: para desligar, use o próprio aplicativo da VPN.</div>
          }

          @if (error(); as e) {
            <div class="vp__note vp__note--warn" role="alert"><mat-icon>error</mat-icon><span>{{ e }}</span></div>
          }
        </div>
      }
    </cc-popover>
  `,
  styles: [`
    :host { display: inline-flex; align-items: center; }
    .vl { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px;
      margin: 0 4px; padding: 0; border: 1px solid transparent; border-radius: 50%; background: none; cursor: pointer;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 62%, transparent); opacity: .8;
      transition: background-color .15s ease, opacity .15s ease, box-shadow .2s ease; }
    .vl:hover, .vl--open { opacity: 1; background: color-mix(in srgb, var(--mat-sys-on-surface) 10%, transparent); }
    .vl:focus-visible { outline: 2px solid #58a6ff; outline-offset: 2px; }
    .vl__icon { position: relative; font-size: 18px; width: 18px; height: 18px; }
    .vl__glow { position: absolute; inset: 0; border-radius: 50%; pointer-events: none; }

    .vl--on { opacity: 1; color: #fff;
      background: linear-gradient(135deg, color-mix(in srgb, #3fb950 75%, transparent), color-mix(in srgb, #2ea043 75%, transparent));
      box-shadow: 0 0 10px 2px color-mix(in srgb, #56d364 40%, transparent); }
    .vl--on:hover, .vl--on.vl--open { background: linear-gradient(135deg, #3fb950, #2ea043); }

    .vl--off { opacity: 1; color: #fff;
      background: linear-gradient(135deg, color-mix(in srgb, #f85149 75%, transparent), color-mix(in srgb, #da3633 75%, transparent));
      box-shadow: 0 0 10px 2px color-mix(in srgb, #ff7b72 38%, transparent); }
    .vl--off:hover, .vl--off.vl--open { background: linear-gradient(135deg, #f85149, #da3633); }

    .vl--busy { opacity: 1; color: #fff;
      background: linear-gradient(135deg, color-mix(in srgb, #f0883e 75%, transparent), color-mix(in srgb, #d29922 75%, transparent)); }
    .vl--busy:hover, .vl--busy.vl--open { background: linear-gradient(135deg, #f0883e, #d29922); }
    .vl--busy .vl__glow { animation: vl-glow 1.4s ease-in-out infinite; }
    .vl--busy .vl__glow::after { content: ''; position: absolute; inset: 0; border-radius: 50%; border: 2px solid #ffa657;
      animation: vl-ping 1.4s cubic-bezier(0, 0, .2, 1) infinite; }
    .vl--busy .vl__icon { animation: vl-bob 1.4s ease-in-out infinite; }
    .vl--open .vl__glow, .vl--open .vl__glow::after, .vl--open .vl__icon { animation: none; }
    @keyframes vl-glow { 0%, 100% { box-shadow: 0 0 0 0 transparent; } 50% { box-shadow: 0 0 12px 3px color-mix(in srgb, #ffa657 55%, transparent); } }
    @keyframes vl-ping { 0% { transform: scale(.6); opacity: .9; } 80%, 100% { transform: scale(1.8); opacity: 0; } }
    @keyframes vl-bob { 0%, 100% { transform: translateY(0) rotate(0); } 25% { transform: translateY(-2px) rotate(-6deg); } 75% { transform: translateY(1px) rotate(6deg); } }
    @media (prefers-reduced-motion: reduce) { .vl__glow, .vl__glow::after, .vl__icon { animation: none !important; } }

    .vp { display: flex; flex-direction: column; gap: 10px; padding: 14px; min-width: 260px; }
    .vp__head { display: flex; align-items: center; gap: 8px; }
    .vp__title { font-size: 14px; }
    .vp__dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: #8b949e; }
    .vp__dot--on { background: #3fb950; box-shadow: 0 0 6px #56d364; }
    .vp__dot--off { background: #f85149; box-shadow: 0 0 6px #ff7b72; }
    .vp__dot--busy { background: #f0883e; box-shadow: 0 0 6px #ffa657; }
    .vp__meta { display: flex; align-items: center; gap: 6px; font-size: 12.5px;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 72%, transparent); min-width: 0; }
    .vp__meta mat-icon { flex: none; font-size: 16px; width: 16px; height: 16px; }
    .vp__profile { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .vp__select { font: inherit; font-size: 13px; padding: 6px 8px; border-radius: 8px; color: inherit;
      background: color-mix(in srgb, var(--mat-sys-on-surface) 6%, transparent); border: 1px solid rgba(255,255,255,.12); }
    .vp__note { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; line-height: 1.5;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 78%, transparent); }
    .vp__note mat-icon { flex: none; font-size: 18px; width: 18px; height: 18px; }
    .vp__note--warn { padding: 8px 10px; border-radius: 8px; color: #d29922; background: rgba(210, 153, 34, .10); }
    .vp__setup { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; line-height: 1.5; padding: 10px;
      border-radius: 8px; background: color-mix(in srgb, var(--mat-sys-on-surface) 6%, transparent); }
    .vp__cmd { display: flex; align-items: center; gap: 4px; }
    .vp__cmd code { flex: 1; font-size: 12.5px; padding: 6px 8px; border-radius: 6px; background: rgba(0,0,0,.25); overflow-x: auto; white-space: nowrap; }
    .vp__copy { flex: none; }
    .vp__hint { font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); line-height: 1.45; }
    .vp__busy { display: flex; align-items: center; gap: 8px; font-size: 13px; }
    .vp__form { display: flex; flex-direction: column; gap: 6px; }
    .vp__label { font-size: 12px; font-weight: 600; color: color-mix(in srgb, var(--mat-sys-on-surface) 72%, transparent); }
    .vp__row { display: flex; gap: 8px; }
    .vp__code { flex: 1; min-width: 0; font: inherit; font-size: 20px; letter-spacing: .25em; text-align: center; padding: 6px 8px;
      border-radius: 8px; color: inherit; background: color-mix(in srgb, var(--mat-sys-on-surface) 6%, transparent);
      border: 1px solid rgba(255,255,255,.16); }
    .vp__code:focus { outline: 2px solid #58a6ff; outline-offset: 1px; }
    .vp__go { flex: none; }
    .vp__off { align-self: flex-start; }
  `],
})
export class VpnLauncherComponent implements OnInit {
  private readonly api = inject(VpnService);
  private readonly ws = inject(WsService);
  private readonly storage = inject(StorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pop = viewChild<CcPopoverComponent>('pop');
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput');

  readonly workers = signal<VpnWorker[]>([]);
  readonly chosen = signal<string | null>(readChosen());
  readonly open = signal(false);
  readonly code = signal('');
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);
  readonly copied = signal(false);
  protected readonly setupCommand = SETUP_COMMAND;

  readonly worker = computed(() => pickWorker(this.workers(), this.chosen()));
  readonly tone = computed(() => tone(this.worker()));
  readonly title = computed(() => headline(this.worker()));
  readonly since = computed(() => sinceLabel(this.worker()?.vpn.connectedSince));
  readonly connectable = computed(() => canConnect(this.worker()));
  readonly disconnectable = computed(() => canDisconnect(this.worker()));
  readonly setup = computed(() => needsSetup(this.worker()));
  readonly validCode = computed(() => cleanCode(this.code()) !== null);

  private userId: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loading: Subscription | null = null;
  private resync: Subscription | null = null;

  ngOnInit(): void {
    this.userId = this.storage.getAccess()?.user?.externalId ?? null;
    this.ws.startConnection();
    this.ws.addToGroup(EXECUTION_PENDING_GROUP);
    this.ws.on(VPN_CHANGED_EVENT, this.onChanged);
    this.resync = this.ws._resynced.subscribe(() => this.load());
    this.destroyRef.onDestroy(() => {
      this.ws.off(VPN_CHANGED_EVENT, this.onChanged);
      this.ws.removeFromGroup(EXECUTION_PENDING_GROUP);
      this.resync?.unsubscribe();
      this.loading?.unsubscribe();
      if (this.timer) clearTimeout(this.timer);
    });
    this.load();
  }

  toggle(origin: CdkOverlayOrigin): void {
    this.open.set(!this.open());
    this.pop()?.toggle(origin);
  }

  onOpened(): void {
    this.error.set(null);
    this.load();
    setTimeout(() => this.codeInput()?.nativeElement.focus(), 50);
  }

  choose(workerId: string): void {
    this.chosen.set(workerId);
    try { localStorage.setItem(CHOSEN_KEY, workerId); } catch { /* sem armazenamento */ }
  }

  connect(): void {
    const w = this.worker();
    const code = cleanCode(this.code());
    if (!w || !code || this.sending()) return;
    this.send(this.api.connect(w.workerId, code), () => this.code.set(''));
  }

  disconnect(): void {
    const w = this.worker();
    if (!w || this.sending()) return;
    this.send(this.api.disconnect(w.workerId));
  }

  copySetup(): void {
    void navigator.clipboard?.writeText(SETUP_COMMAND).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    });
  }

  /** Recarrega a lista; com pedido em andamento, confere de novo em poucos segundos. */
  load(): void {
    this.loading?.unsubscribe();
    this.loading = this.api.list().subscribe({
      next: (list) => { this.workers.set(list ?? []); this.schedule(); },
      error: () => this.schedule(),
    });
  }

  private send(request: ReturnType<VpnService['connect']>, done?: () => void): void {
    this.sending.set(true);
    this.error.set(null);
    request.subscribe({
      next: (updated) => {
        this.sending.set(false);
        this.workers.update((list) => list.map((w) => (w.workerId === updated.workerId ? updated : w)));
        done?.();
        this.schedule();
      },
      error: (e: HttpErrorResponse) => {
        this.sending.set(false);
        this.error.set(e?.error?.error ?? 'Não consegui mandar o pedido agora. Tente de novo.');
        this.load();
      },
    });
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    const w = this.worker();
    const busy = !!w?.pending || w?.vpn.state === 'connecting';
    this.timer = setTimeout(() => this.load(), busy ? BUSY_POLL_MS : IDLE_POLL_MS);
  }

  /** Aviso do tempo real: só recarrega se for desta pessoa (o grupo é de todos). */
  private onChanged = (payload?: { userId?: string | null }): void => {
    if (payload?.userId && this.userId && payload.userId.toLowerCase() !== this.userId.toLowerCase()) return;
    this.load();
  };
}

function readChosen(): string | null {
  try { return localStorage.getItem(CHOSEN_KEY); } catch { return null; }
}
