import { FixSuggestionComponent } from '../fix-suggestion/fix-suggestion.component';
import { Component, OnDestroy, OnInit, inject, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LocalExecutorError, LocalExecutorService } from '../../services/local-executor.service';
import { InstallLineComponent } from './install-line.component';
import {
  MACHINE_SETUP_FROM,
  SetupLocalStatus,
  SetupLocalStep,
  canPrepareAll,
  normalizeSetupStatus,
  setupDone,
  setupPollMs,
  setupRunning,
  stepButton,
  stepChip,
  versionAtLeast,
} from './machine-setup.logic';

type PanelState = 'probing' | 'install' | 'old' | 'live';

/**
 * 0132: a máquina pela tela. Sem executor nesta máquina → a linha de instalação. Com o executor 1.22+ respondendo no
 * canal local → a preparação ao vivo (`/local/setup`): cada passo com o estado e, quando precisa da pessoa, o botão
 * (Entrar no Claude, Autorizar o Claude Code, ferramentas da Apple, Tentar de novo). Lê o andamento a cada 2 s enquanto
 * algo roda e a cada 10 s no resto do tempo — só enquanto aberto.
 */
@Component({
  selector: 'app-machine-setup-panel',
  standalone: true,
  imports: [MatIconModule, MatProgressSpinnerModule, InstallLineComponent, FixSuggestionComponent],
  template: `
    @switch (state()) {
      @case ('probing') {
        <div class="ms__probe"><mat-spinner diameter="18"></mat-spinner> Procurando o executor nesta máquina…</div>
      }
      @case ('live') {
        <div class="ms">
          <div class="ms__head">
            <span class="ms__title">Preparação desta máquina</span>
            @if (done()) { <span class="ds-chip ds-chip--sm" data-tone="green"><mat-icon>check_circle</mat-icon>Tudo pronto</span> }
            <span class="ms__spacer"></span>
            @if (prepareAll()) {
              <button class="ds-btn ds-btn--sm ds-btn--primary" (click)="run()" [disabled]="busy()"><mat-icon>play_arrow</mat-icon> Preparar tudo</button>
            }
          </div>
          <ul class="ms__list">
            @for (s of steps(); track s.id) {
              <li class="ms__step" [class.ms__step--user]="s.status === 'needs-user'" [class.ms__step--err]="s.status === 'error'">
                <span class="ms__state" [attr.data-tone]="tone(s)">
                  @if (s.status === 'running') { <mat-spinner diameter="16"></mat-spinner> } @else { <mat-icon>{{ chip(s).icon }}</mat-icon> }
                </span>
                <span class="ms__body">
                  <span class="ms__label">{{ s.label }}@if (s.optional) { <span class="ms__opt"> · opcional</span> }</span>
                  @if (s.message) { <span class="ms__msg">{{ s.message }}</span> }
                  @if (s.fix && !button(s) && s.status !== 'ok') {
                    <!-- 0134: problema conhecido sem botão próprio do passo → a correção sugerida. -->
                    <app-fix-suggestion [message]="'[fix:' + s.fix + ']'" [compact]="true"></app-fix-suggestion>
                  }
                </span>
                <span class="ds-chip ds-chip--sm ms__chip" [attr.data-tone]="tone(s)">{{ chip(s).label }}</span>
                @if (button(s); as b) {
                  <button class="ds-btn ds-btn--sm" [class.ds-btn--primary]="b.primary" (click)="run(b.step)" [disabled]="busy()">
                    <mat-icon>{{ b.icon }}</mat-icon> {{ b.label }}
                  </button>
                }
              </li>
            }
          </ul>
          @if (error()) { <p class="ms__err"><mat-icon>error_outline</mat-icon> {{ error() }}</p> }
          <button class="ms__other" (click)="showInstall.set(!showInstall())">
            <mat-icon>{{ showInstall() ? 'expand_less' : 'add' }}</mat-icon> Instalar em outra máquina
          </button>
          @if (showInstall()) { <app-install-line></app-install-line> }
        </div>
      }
      @default {
        <div class="ms">
          <span class="ms__title">Instalar nesta máquina</span>
          <app-install-line></app-install-line>
          @if (state() === 'old') {
            <p class="ms__note">O executor desta máquina ainda é de uma versão anterior: ele se atualiza sozinho em instantes e aí a
              preparação aparece aqui. Para instalar de novo do zero, rode a linha acima.</p>
          }
        </div>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .ms { display: flex; flex-direction: column; gap: 10px; }
    .ms__probe { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--ds-text-2); }
    .ms__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .ms__title { font-weight: 650; font-size: 13.5px; }
    .ms__spacer { flex: 1; }
    .ms__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .ms__step { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 8px 10px; border-radius: var(--ds-r-md);
      border: 1px solid var(--ds-border); background: var(--ds-surface-1); }
    .ms__step--user { border-color: color-mix(in srgb, var(--ds-accent) 45%, transparent); }
    .ms__step--err { border-color: color-mix(in srgb, var(--ds-red) 45%, transparent); }
    .ms__state { --tone: var(--ds-gray); flex: none; width: 22px; display: grid; place-items: center; color: var(--tone); }
    .ms__state mat-icon { font-size: 19px; width: 19px; height: 19px; }
    .ms__body { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .ms__label { font-weight: 600; font-size: 13px; }
    .ms__opt { color: var(--ds-text-3); font-weight: 400; }
    .ms__msg { font-size: 12px; color: var(--ds-text-2); line-height: 1.45; }
    .ms__chip { flex: none; }
    .ms__step mat-icon { vertical-align: -3px; }
    .ds-btn mat-icon { font-size: 16px; width: 16px; height: 16px; vertical-align: -3px; }
    .ms__err { display: flex; gap: 6px; align-items: center; margin: 0; font-size: 12.5px; color: var(--ds-red); }
    .ms__err mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .ms__other { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; background: none; border: 0; padding: 2px 0;
      color: var(--ds-text-2); font: inherit; font-size: 12.5px; cursor: pointer; }
    .ms__other:hover { color: var(--ds-text-1); }
    .ms__other mat-icon { font-size: 17px; width: 17px; height: 17px; }
    .ms__note { margin: 0; font-size: 12px; color: var(--ds-text-2); line-height: 1.5; }
  `],
})
export class MachineSetupPanelComponent implements OnInit, OnDestroy {
  private readonly local = inject(LocalExecutorService);

  /** Avisa quem contém o painel quando um passo termina (o guia relê o status da máquina). */
  readonly changed = output<void>();

  readonly state = signal<PanelState>('probing');
  readonly status = signal<SetupLocalStatus | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly showInstall = signal(false);

  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private wasRunning = false;

  async ngOnInit(): Promise<void> {
    const { hello } = await this.local.hello();
    if (this.destroyed) return;
    if (!hello) { this.state.set('install'); return; }
    if (!versionAtLeast(hello.version, MACHINE_SETUP_FROM)) { this.state.set('old'); return; }
    this.state.set('live');
    await this.poll();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.timer);
  }

  steps(): SetupLocalStep[] { return this.status()?.steps ?? []; }
  done(): boolean { return setupDone(this.status()); }
  prepareAll(): boolean { return canPrepareAll(this.status()); }
  chip(s: SetupLocalStep) { return stepChip(s.status); }
  button(s: SetupLocalStep) { return stepButton(s); }

  tone(s: SetupLocalStep): string {
    switch (stepChip(s.status).tone) {
      case 'ok': return 'green';
      case 'run': return 'blue';
      case 'user': return 'accent';
      case 'err': return 'red';
      default: return 'gray';
    }
  }

  /** Pede um passo (ou tudo o que dá sem a pessoa, sem `step`) e volta a ler o andamento logo em seguida. */
  async run(step?: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.local.call('setup', 'POST', 'run', step ? { step } : {});
    } catch (e) {
      this.error.set(e instanceof LocalExecutorError && e.message ? e.message : 'O executor desta máquina não respondeu.');
    } finally {
      this.busy.set(false);
    }
    clearTimeout(this.timer);
    await this.poll();
  }

  private async poll(): Promise<void> {
    if (this.destroyed) return;
    try {
      const raw = await this.local.call<unknown>('setup', 'GET', 'status');
      const status = normalizeSetupStatus(raw);
      this.status.set(status);
      const running = setupRunning(status);
      if (this.wasRunning && !running) this.changed.emit();
      this.wasRunning = running;
    } catch {
      // Executor parou de responder (reiniciando para se atualizar, por exemplo): tenta de novo no próximo ciclo.
    }
    if (this.destroyed) return;
    this.timer = setTimeout(() => void this.poll(), setupPollMs(this.status()));
  }
}
