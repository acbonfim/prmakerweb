import { Component, OnInit, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { StorageService } from '../../../services/storage.service';
import { SetupGuideService } from '../../../components/setup-guide/setup-guide.service';
import {
  PairPhase,
  PairingInfo,
  normalizePairingCode,
  pairErrorPhase,
  phaseFromStatus,
  readPairingCode,
  systemLabel,
} from './machine-pair.logic';

/**
 * 0132: "Conectar esta máquina ao seu PRMake?" — a linha de instalação abre esta tela com o código que aparece no
 * terminal. A pessoa (logada) confere o código e clica em **Permitir**: a máquina recebe a credencial do executor e a
 * preparação continua sozinha (Primeiros passos mostra o andamento). Tela cheia, fora do layout (como o Permitir do
 * Claude Code).
 */
@Component({
  selector: 'app-machine-pair',
  standalone: true,
  imports: [FormsModule, MatIconModule],
  template: `
    <main class="mp">
      <section class="mp__card ds-card">
        <div class="mp__marks">
          <span class="mp__mark"><mat-icon>computer</mat-icon></span>
          <mat-icon class="mp__arrow">sync_alt</mat-icon>
          <span class="mp__mark mp__mark--prmake">PR</span>
        </div>

        @switch (phase()) {
          @case ('input') {
            <h1 class="mp__title">Conectar uma máquina</h1>
            <p class="mp__text">Digite o código que apareceu no terminal da máquina.</p>
            <input class="mp__input" [(ngModel)]="typed" placeholder="ABCD-2345" autocomplete="off" (keydown.enter)="useTyped()" aria-label="Código da máquina">
            @if (typedError()) { <p class="mp__warn">Confira o código: são 8 letras e números, como ABCD-2345.</p> }
            <div class="mp__actions"><button class="ds-btn ds-btn--primary" (click)="useTyped()">Continuar</button></div>
          }
          @case ('loading') {
            <p class="mp__muted mp__center">Carregando o pedido…</p>
          }
          @case ('notfound') {
            <h1 class="mp__title">Código não encontrado</h1>
            <p class="mp__text">Confira o código que apareceu no terminal. Se a instalação foi fechada, rode a linha de instalação de novo.</p>
            <div class="mp__actions"><button class="ds-btn" (click)="askCode()">Digitar o código</button></div>
          }
          @case ('expired') {
            <h1 class="mp__title">Pedido expirado</h1>
            <p class="mp__text">Este pedido de conexão expirou. Rode a linha de instalação de novo na máquina — ela abre esta tela com um código novo.</p>
          }
          @case ('used') {
            <h1 class="mp__title">Pedido já usado</h1>
            <p class="mp__text">Esta máquina já foi conectada com este código. Para conectar de novo, rode a linha de instalação outra vez.</p>
          }
          @case ('error') {
            <h1 class="mp__title">Não deu certo</h1>
            <p class="mp__text">{{ error() || 'Não consegui falar com o PRMake agora. Tente de novo em instantes.' }}</p>
            <div class="mp__actions"><button class="ds-btn ds-btn--primary" (click)="load()">Tentar de novo</button></div>
          }
          @case ('approved') {
            <h1 class="mp__title">Pronto! A máquina está conectada.</h1>
            <p class="mp__text">A preparação continua sozinha — acompanhe em <strong>Primeiros passos</strong>.</p>
            <div class="mp__actions mp__actions--center">
              <button class="ds-btn ds-btn--primary" (click)="openSetup()"><mat-icon>rocket_launch</mat-icon> Abrir Primeiros passos</button>
            </div>
          }
          @case ('denied') {
            <h1 class="mp__title">Conexão negada.</h1>
            <p class="mp__text">A máquina não foi conectada à sua conta. Se foi engano, rode a linha de instalação de novo.</p>
          }
          @default {
            <h1 class="mp__title">Conectar esta máquina ao seu PRMake?</h1>
            @if (info(); as i) {
              <div class="mp__machine">
                <div class="mp__row"><span class="mp__k">Máquina</span><span class="mp__v">{{ i.name || i.host }}</span></div>
                @if (i.name && i.host && i.name !== i.host) {
                  <div class="mp__row"><span class="mp__k">Nome na rede</span><span class="mp__v">{{ i.host }}</span></div>
                }
                <div class="mp__row"><span class="mp__k">Sistema</span><span class="mp__v">{{ system() }}</span></div>
              </div>
              <div class="mp__code" aria-label="Código da máquina">{{ i.userCode || code() }}</div>
              <p class="mp__muted mp__center">Confira se é o mesmo código que apareceu no terminal.</p>
            }
            <p class="mp__alert"><mat-icon>shield</mat-icon>
              <span>Só permita se você acabou de instalar o PRMake nesta máquina. Ela vai rodar os seus pedidos do PRMake com a sua conta.</span></p>
            <div class="mp__actions">
              <button class="ds-btn" (click)="decide(false)" [disabled]="phase() === 'sending'">Negar</button>
              <button class="ds-btn ds-btn--primary" (click)="decide(true)" [disabled]="phase() === 'sending'">
                {{ phase() === 'sending' ? 'Conectando…' : 'Permitir' }}
              </button>
            </div>
          }
        }
      </section>
    </main>
  `,
  styles: [`
    :host { display: block; height: 100vh; overflow: auto; background: var(--ds-bg); color: var(--ds-text-1); font-family: var(--ds-font); }
    .mp { min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 24px 16px; box-sizing: border-box; }
    .mp__card { width: 100%; max-width: 520px; padding: 28px 24px; border-radius: var(--ds-r-xl); display: flex; flex-direction: column; gap: 14px; }
    .mp__marks { display: flex; align-items: center; justify-content: center; gap: 14px; }
    .mp__mark { width: 52px; height: 52px; border-radius: var(--ds-r-lg); display: grid; place-items: center;
      background: var(--ds-surface-2); border: 1px solid var(--ds-border); color: var(--ds-text-2); }
    .mp__mark--prmake { font-weight: 800; font-size: 18px; color: #fff; background: var(--ds-grad-accent); border: none; }
    .mp__arrow { color: var(--ds-text-3); }
    .mp__title { margin: 4px 0 0; font-size: var(--ds-fs-xl); font-weight: 750; text-align: center; line-height: 1.25; }
    .mp__text { margin: 0; color: var(--ds-text-2); text-align: center; line-height: 1.5; }
    .mp__muted { margin: 0; color: var(--ds-text-3); font-size: var(--ds-fs-sm); }
    .mp__center { text-align: center; }
    .mp__warn { margin: 0; color: var(--ds-amber); font-size: var(--ds-fs-sm); text-align: center; }
    .mp__machine { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: var(--ds-r-md);
      border: 1px solid var(--ds-border); background: var(--ds-surface-1); }
    .mp__row { display: flex; justify-content: space-between; gap: 12px; font-size: var(--ds-fs-sm); }
    .mp__k { color: var(--ds-text-3); }
    .mp__v { font-weight: 650; text-align: right; overflow-wrap: anywhere; }
    .mp__code { font-family: var(--ds-mono, 'JetBrains Mono', monospace); font-size: 30px; font-weight: 750; letter-spacing: .12em;
      text-align: center; padding: 10px; border-radius: var(--ds-r-md); background: var(--ds-surface-2); border: 1px dashed var(--ds-border); }
    .mp__alert { display: flex; gap: 8px; align-items: flex-start; margin: 0; padding: 8px 10px; border-radius: var(--ds-r-md); font-size: var(--ds-fs-sm);
      color: var(--ds-text-2); background: color-mix(in srgb, var(--ds-amber) 10%, var(--ds-surface-1));
      border: 1px solid color-mix(in srgb, var(--ds-amber) 35%, transparent); }
    .mp__alert mat-icon { flex: none; color: var(--ds-amber); width: 18px; height: 18px; font-size: 18px; }
    .mp__input { font: inherit; font-family: var(--ds-mono, monospace); font-size: 22px; letter-spacing: .1em; text-align: center; text-transform: uppercase;
      padding: 10px; border-radius: var(--ds-r-md); border: 1px solid var(--ds-border); background: var(--ds-surface-1); color: var(--ds-text-1); }
    .mp__actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
    .mp__actions--center { justify-content: center; }
    .mp__actions mat-icon { width: 18px; height: 18px; font-size: 18px; vertical-align: -4px; }
  `],
})
export class MachinePairComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly storage = inject(StorageService);
  private readonly router = inject(Router);
  private readonly setup = inject(SetupGuideService);

  readonly phase = signal<PairPhase>('loading');
  readonly info = signal<PairingInfo | null>(null);
  readonly error = signal<string | null>(null);
  readonly code = signal<string | null>(readPairingCode(typeof window !== 'undefined' ? window.location.search : ''));
  readonly typedError = signal(false);
  typed = '';

  ngOnInit(): void {
    if (this.code()) void this.load();
    else this.phase.set('input');
  }

  system(): string {
    const i = this.info();
    return systemLabel(i?.os, i?.arch);
  }

  askCode(): void {
    this.typed = '';
    this.typedError.set(false);
    this.phase.set('input');
  }

  useTyped(): void {
    const code = normalizePairingCode(this.typed);
    if (!code) { this.typedError.set(true); return; }
    this.typedError.set(false);
    this.code.set(code);
    void this.router.navigate([], { queryParams: { code }, replaceUrl: true });
    void this.load();
  }

  /** O pedido de conexão pelo código: a máquina, o sistema e o estado (pendente, já usado, expirado…). */
  async load(): Promise<void> {
    const code = this.code();
    if (!code) { this.phase.set('input'); return; }
    this.phase.set('loading');
    this.error.set(null);
    try {
      const info = await firstValueFrom(this.http.get<PairingInfo>(
        `${environment.apiUrl}ExecutionWorker/pairing/${encodeURIComponent(code)}`, { headers: this.headers() }));
      this.info.set(info);
      this.phase.set(phaseFromStatus(info?.status ?? 'pending'));
    } catch (e: any) {
      this.phase.set(pairErrorPhase(e?.status, e?.error));
      this.error.set(e?.error?.message ?? null);
    }
  }

  async decide(approve: boolean): Promise<void> {
    const code = this.code();
    if (!code) return;
    this.phase.set('sending');
    try {
      const res = await firstValueFrom(this.http.post<{ status?: string }>(
        `${environment.apiUrl}ExecutionWorker/pairing/${encodeURIComponent(code)}`, { approve }, { headers: this.headers() }));
      const next = res?.status ? phaseFromStatus(res.status) : (approve ? 'approved' : 'denied');
      this.phase.set(next === 'ask' || next === 'error' ? (approve ? 'approved' : 'denied') : next);
    } catch (e: any) {
      this.phase.set(pairErrorPhase(e?.status, e?.error));
      this.error.set(e?.error?.message ?? null);
    }
  }

  /** Vai para o início do PRMake com Primeiros passos aberto na etapa do executor (a lista ao vivo da preparação). */
  async openSetup(): Promise<void> {
    await this.router.navigate(['/auth/dashboard']);
    void this.setup.open('executor');
  }

  /** A chave da sessão do navegador (a página fica fora de /auth, onde o interceptador põe a chave sozinho). */
  private headers(): HttpHeaders {
    const apiKey = this.storage.getItem('apiKey');
    return new HttpHeaders(typeof apiKey === 'string' && apiKey ? { 'x-api-key': apiKey } : {});
  }
}
