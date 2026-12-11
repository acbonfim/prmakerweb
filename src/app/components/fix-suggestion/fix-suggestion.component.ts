import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { LocalExecutorError, LocalExecutorService } from '../../services/local-executor.service';
import { SetupGuideService } from '../setup-guide/setup-guide.service';
import {
  FixButton, FixPhase, FixProgress, elsewhereText, fixEntry, fixPhase, fixStartError, isOtherMachine, parseFix, visibleButtons,
} from './fix-suggestion.logic';

const POLL_MS = 2000;
/** A correção mais longa (instalar a CLI da AWS, esperar o login no navegador) cabe aqui; depois a tela para de acompanhar. */
const WAIT_LIMIT_MS = 8 * 60 * 1000;

/**
 * 0134: correção sugerida pelo PRMake. Recebe a mensagem crua do executor (pode começar com `[fix:<código>]`), mostra o
 * texto limpo e, para problema conhecido, os botões: o executor DESTA máquina corrige (`POST /local/setup/fix`) e a tela
 * acompanha até ficar pronto; "Tentar de novo" repete a ação que falhou (quem usa o componente decide qual é).
 * Erro de outra máquina (ou sem executor aqui): pede para abrir o PRMake nela.
 */
@Component({
  selector: 'app-fix-suggestion',
  standalone: true,
  imports: [MatIconModule],
  template: `
    @if (parsed().text || entry()) {
      <div class="fx" [attr.data-phase]="phase()" role="status" aria-live="polite">
        <div class="fx__body">
          @if (entry(); as e) {
            <strong class="fx__title">{{ e.title }}</strong>
            @if (showRawText()) { <span class="fx__text">{{ parsed().text }}</span> }
            @if (e.hint && phase() === 'idle') { <span class="fx__hint">{{ e.hint }}</span> }
          } @else if (!compact()) {
            <span class="fx__text">{{ parsed().text }}</span>
          }
          @switch (phase()) {
            @case ('running') { <span class="fx__state"><span class="fx__spin" aria-hidden="true"></span> Corrigindo nesta máquina…</span> }
            @case ('ok') { <span class="fx__state fx__state--ok"><mat-icon>check_circle</mat-icon> Pronto! {{ note() }}</span> }
            @case ('error') { <span class="fx__state fx__state--bad"><mat-icon>error</mat-icon> {{ note() || 'Não deu certo.' }}</span> }
            @case ('needs-user') { <span class="fx__state"><mat-icon>touch_app</mat-icon> {{ note() }}</span> }
            @case ('elsewhere') { <span class="fx__state"><mat-icon>computer</mat-icon> {{ note() }}</span> }
            @case ('old-executor') { <span class="fx__state"><mat-icon>update</mat-icon> {{ note() }}</span> }
            @case ('busy') { <span class="fx__state"><mat-icon>hourglass_top</mat-icon> {{ note() }}</span> }
          }
        </div>
        <div class="fx__actions">
          @if (phase() === 'ok' && retryLabel()) {
            <button type="button" class="ds-btn ds-btn--sm ds-btn--primary" (click)="retry.emit()">{{ retryLabel() }}</button>
          } @else if (phase() !== 'running') {
            @for (b of buttons(); track b.label) {
              <button type="button" class="ds-btn ds-btn--sm" [class.ds-btn--primary]="b.primary" [class.ds-btn--ghost]="!b.primary"
                      (click)="act(b)">{{ phase() === 'error' && b.kind === 'fix' ? 'Tentar de novo' : b.label }}</button>
            }
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .fx { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 6px; padding: 8px 12px;
      border-radius: var(--ds-r-md); font-size: var(--ds-fs-sm); color: var(--ds-text-1);
      background: color-mix(in srgb, var(--ds-amber) 10%, var(--ds-surface-1));
      border: 1px solid color-mix(in srgb, var(--ds-amber) 35%, transparent); }
    .fx[data-phase="ok"] { background: color-mix(in srgb, var(--ds-green) 10%, var(--ds-surface-1));
      border-color: color-mix(in srgb, var(--ds-green) 40%, transparent); }
    .fx__body { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 2px; }
    .fx__title { font-weight: 650; }
    .fx__text, .fx__hint { color: var(--ds-text-2); }
    .fx__hint { font-size: var(--ds-fs-xs, 12px); color: var(--ds-text-3); }
    .fx__state { display: inline-flex; align-items: center; gap: 6px; margin-top: 2px; }
    .fx__state mat-icon { width: 16px; height: 16px; font-size: 16px; }
    .fx__state--ok mat-icon { color: var(--ds-green); }
    .fx__state--bad mat-icon { color: var(--ds-red); }
    .fx__actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .fx__spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--ds-border);
      border-top-color: var(--ds-accent); animation: fx-spin .9s linear infinite; }
    @keyframes fx-spin { to { transform: rotate(360deg); } }
  `],
})
export class FixSuggestionComponent {
  private readonly local = inject(LocalExecutorService);
  private readonly guide = inject(SetupGuideService);

  /** Mensagem crua do executor (com ou sem `[fix:…]`). */
  readonly message = input<string | null | undefined>(null);
  /** Rótulo da ação que falhou (ex.: "Atualizar a aba AWS"); sem ele não há "Tentar de novo". */
  readonly retryLabel = input<string | null>(null);
  /** Máquina que deu o erro (para dizer "abra o PRMake na máquina X"). */
  readonly workerId = input<string | null | undefined>(null);
  readonly machineName = input<string | null | undefined>(null);
  /** Só os botões/título (o texto cru já aparece em outro lugar da tela). */
  readonly compact = input(false);
  readonly retry = output<void>();

  readonly parsed = computed(() => parseFix(this.message()));
  readonly entry = computed(() => fixEntry(this.parsed().code));
  readonly buttons = computed<FixButton[]>(() => visibleButtons(this.entry(), !!this.retryLabel()));
  /** Com título do catálogo, o texto do executor só aparece se acrescentar algo. */
  readonly showRawText = computed(() => !this.compact() && !!this.parsed().text && this.parsed().text !== this.entry()?.title);

  readonly phase = signal<FixPhase>('idle');
  readonly note = signal<string>('');
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  async act(b: FixButton): Promise<void> {
    if (b.kind === 'retry') { this.retry.emit(); return; }
    if (b.kind === 'open-setup') { void this.guide.open('executor'); return; }
    const code = this.parsed().code;
    if (!code) return;
    const { hello } = await this.local.hello();
    if (!hello?.version || isOtherMachine(this.workerId(), hello.worker)) {
      this.set('elsewhere', elsewhereText(this.machineName()));
      return;
    }
    this.set('running', '');
    try {
      await this.local.call('setup', 'POST', 'fix', { code });
    } catch (e) {
      const status = e instanceof LocalExecutorError ? e.status : 0;
      const err = fixStartError(status);
      this.set(err.phase, err.text);
      return;
    }
    const started = Date.now();
    const poll = async () => {
      let p: FixProgress | null = null;
      try {
        p = await this.local.call<FixProgress>('setup', 'GET', 'fix/' + encodeURIComponent(code));
      } catch { /* tenta de novo no próximo ciclo */ }
      const phase = fixPhase(p);
      const text = parseFix(p?.message).text;
      if (phase !== 'running') { this.set(phase, text); return; }
      if (Date.now() - started > WAIT_LIMIT_MS) { this.set('error', 'A correção demorou demais. Tente de novo.'); return; }
      this.timer = setTimeout(poll, POLL_MS);
    };
    this.timer = setTimeout(poll, POLL_MS);
  }

  private set(phase: FixPhase, note: string): void {
    this.stop();
    this.phase.set(phase);
    this.note.set(note);
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
