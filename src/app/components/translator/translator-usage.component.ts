import { Component, computed, inject, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatorService } from '../../services/translator.service';
import {
  FREE_CHARACTERS, TranslationUsage, formatNumber, formatUsd, maxMonthlyCostUsd, monthTitle, usagePercent
} from './translator-usage.logic';

/**
 * 0120: gasto do mês do tradutor (Configurações → Tradutor). O limite vem da tela (o valor que está no campo, mesmo antes
 * de salvar); o gasto vem do servidor.
 */
@Component({
  selector: 'app-translator-usage',
  standalone: true,
  imports: [MatIconModule, MatButtonModule, MatTooltipModule],
  template: `
    <div class="tu">
      <div class="tu__head">
        <mat-icon class="tu__icon">translate</mat-icon>
        <span class="tu__title">Gasto de {{ month() }}</span>
        <button mat-icon-button type="button" class="tu__refresh" matTooltip="Atualizar" aria-label="Atualizar o gasto"
                [disabled]="loading()" (click)="load()">
          <mat-icon>refresh</mat-icon>
        </button>
      </div>

      @if (usage(); as u) {
        <div class="tu__bar" role="progressbar" aria-label="Gasto do mês" [attr.aria-valuenow]="percent()" aria-valuemin="0" aria-valuemax="100">
          <span class="tu__fill" [class.tu__fill--warn]="percent() >= 80" [class.tu__fill--full]="reached()"
                [style.width.%]="percent() > 100 ? 100 : percent()"></span>
        </div>
        <div class="tu__nums">
          @if (limit() > 0) {
            <span><strong>{{ fmt(u.characters) }}</strong> de {{ fmt(limit()) }} caracteres ({{ percent() }}%)</span>
          } @else {
            <span><strong>{{ fmt(u.characters) }}</strong> caracteres neste mês</span>
          }
          <span class="tu__dot">·</span>
          <span>{{ fmt(u.requests) }} {{ u.requests === 1 ? 'tradução' : 'traduções' }}</span>
        </div>
        @if (limit() <= 0) {
          <div class="tu__note tu__note--warn"><mat-icon>block</mat-icon><span>Tradutor desligado: ninguém consegue traduzir até o limite ser maior que 0.</span></div>
        } @else if (reached()) {
          <div class="tu__note tu__note--warn"><mat-icon>warning</mat-icon><span>O limite do mês acabou: o tradutor volta no dia 1º ou quando o limite aumentar.</span></div>
        }
        @if (cost() > 0) {
          <div class="tu__note"><mat-icon>payments</mat-icon>
            <span>Acima de {{ fmt(free) }} caracteres o Google cobra US$ 20 por milhão: com este limite, o mês pode custar até <strong>US$ {{ usd(cost()) }}</strong>.</span>
          </div>
        } @else if (limit() > 0) {
          <div class="tu__note"><mat-icon>check_circle</mat-icon><span>Dentro da cota grátis do Google: sem custo.</span></div>
        }
      } @else if (error()) {
        <div class="tu__note tu__note--warn"><mat-icon>cloud_off</mat-icon><span>{{ error() }}</span></div>
      } @else {
        <div class="tu__loading">Carregando…</div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .tu { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 10px;
      background: var(--surface-1, var(--lt-262b33, #262b33)); border: 1px solid rgb(var(--ink-rgb) / .06); }
    .tu__head { display: flex; align-items: center; gap: 8px; min-height: 32px; }
    .tu__icon { color: color-mix(in srgb, var(--mat-sys-on-surface) 70%, transparent); }
    .tu__title { flex: 1; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 70%, transparent); }
    .tu__refresh { margin: -6px -6px -6px 0; }
    .tu__bar { height: 8px; border-radius: 4px; overflow: hidden; background: rgb(var(--ink-rgb) / .08); }
    .tu__fill { display: block; height: 100%; border-radius: 4px; background: var(--lt-3fb950, #3fb950); transition: width .3s ease; }
    .tu__fill--warn { background: var(--lt-d29922, #d29922); }
    .tu__fill--full { background: var(--lt-f85149, #f85149); }
    .tu__nums { display: flex; flex-wrap: wrap; gap: 4px 8px; font-size: 13.5px; }
    .tu__dot { opacity: .5; }
    .tu__note { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; line-height: 1.5;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 70%, transparent); }
    .tu__note mat-icon { flex: none; font-size: 18px; width: 18px; height: 18px; }
    .tu__note--warn { padding: 8px 10px; border-radius: 8px; color: var(--lt-d29922, #d29922); background: rgba(210, 153, 34, .10); }
    .tu__loading { font-size: 13px; opacity: .7; }
  `],
})
export class TranslatorUsageComponent {
  private readonly api = inject(TranslatorService);

  /** Limite que está no campo (pode ainda não estar salvo). */
  readonly limit = input<number>(FREE_CHARACTERS);

  readonly usage = signal<TranslationUsage | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  protected readonly free = FREE_CHARACTERS;
  protected readonly month = computed(() => monthTitle(this.usage()?.month ?? ''));
  protected readonly percent = computed(() => usagePercent(this.usage()?.characters ?? 0, this.limit()));
  protected readonly reached = computed(() => this.limit() > 0 && (this.usage()?.characters ?? 0) >= this.limit());
  protected readonly cost = computed(() => maxMonthlyCostUsd(this.limit(), this.usage()?.freeCharacters ?? FREE_CHARACTERS));
  protected readonly fmt = formatNumber;
  protected readonly usd = formatUsd;

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.usage().subscribe({
      next: (u) => { this.usage.set(u); this.error.set(null); this.loading.set(false); },
      error: () => { this.error.set('Não consegui ler o gasto do mês agora.'); this.loading.set(false); },
    });
  }
}
