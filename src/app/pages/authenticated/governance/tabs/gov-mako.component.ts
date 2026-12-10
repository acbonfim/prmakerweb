import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MakoService } from '../../../../services/mako.service';
import { LEVEL_LABEL, MakoUsage, tokens, usd } from '../../../../services/mako.logic';

/** 0124: Governança → Mako — quanto o assistente pessoal gastou no período, por pessoa, por nível e por modelo. */
@Component({
  selector: 'app-gov-mako',
  standalone: true,
  imports: [DatePipe, MatIconModule, MatTooltipModule],
  template: `
    <section class="gm">
      <header class="gm__head">
        <div><h2>Consumo do Mako</h2>
          <span class="gm__hint">Pedidos do Mako no executor de cada pessoa (conversa e tarefas agendadas). Os monitores do feed não usam IA.</span></div>
        <span class="gm__days">
          @for (d of [7, 30, 90]; track d) { <button type="button" [class.on]="days() === d" (click)="load(d)">{{ d }} dias</button> }
        </span>
      </header>
      @if (usage(); as u) {
        <div class="gm__kpis">
          <div><span>Total</span><b>{{ usd(u.totalUsd) }}</b></div>
          <div><span>Pedidos</span><b>{{ u.requests }}</b></div>
          <div><span>Pessoas</span><b>{{ u.people.length }}</b></div>
          <div><span>Tokens (entrada / saída)</span><b>{{ tokens(u.inputTokens) }} / {{ tokens(u.outputTokens) }}</b></div>
        </div>
        <table class="gm__table">
          <thead><tr><th>Pessoa</th><th class="num">US$</th><th class="num">Pedidos</th><th class="num">Tokens</th><th>Último uso</th></tr></thead>
          <tbody>
            @for (p of u.people; track p.userId) {
              <tr><td>{{ p.name }}</td><td class="num">{{ usd(p.usd) }}</td><td class="num">{{ p.requests }}</td>
                <td class="num">{{ tokens(p.inputTokens + p.outputTokens) }}</td><td>{{ p.lastAt | date:'dd/MM HH:mm' }}</td></tr>
            } @empty { <tr><td colspan="5" class="gm__empty">Ninguém usou o Mako nesse período.</td></tr> }
          </tbody>
        </table>
        <div class="gm__split">
          <div><h3>Por nível</h3>@for (b of u.byLevel; track b.key) { <p><span>{{ levels[b.key] || b.key }}</span><b>{{ usd(b.usd) }}</b><small>{{ b.requests }}</small></p> }</div>
          <div><h3>Por modelo</h3>@for (b of u.byModel; track b.key) { <p><span>{{ b.key }}</span><b>{{ usd(b.usd) }}</b><small>{{ b.requests }}</small></p> }</div>
        </div>
      } @else if (error()) { <p class="gm__empty">Não consegui carregar o consumo agora.</p> }
      @else { <p class="gm__empty">Carregando…</p> }
    </section>
  `,
  styles: [`
    .gm { padding: 8px 4px 24px; }
    .gm__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .gm__head h2 { margin: 0 0 2px; font-size: 20px; }
    .gm__hint { font-size: 13px; opacity: .7; }
    .gm__days { display: inline-flex; gap: 2px; padding: 3px; border-radius: 12px; background: rgb(var(--shade-rgb, 0 0 0) / calc(.2 * var(--shade-k, 1))); }
    .gm__days button { border: 0; background: none; color: inherit; font: inherit; font-size: 12.5px; padding: 4px 10px; border-radius: 9px; cursor: pointer; opacity: .75; }
    .gm__days button.on { background: color-mix(in srgb, var(--lt-bc8cff, #bc8cff) 30%, transparent); opacity: 1; font-weight: 600; }
    .gm__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin: 14px 0; }
    .gm__kpis > div { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 14px; border: 1px solid rgb(var(--ink-rgb) / .08); }
    .gm__kpis span { font-size: 12px; opacity: .7; } .gm__kpis b { font-size: 20px; font-variant-numeric: tabular-nums; }
    .gm__table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    .gm__table th, .gm__table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid rgb(var(--ink-rgb) / .07); }
    .gm__table th { font-size: 12px; font-weight: 600; opacity: .7; }
    .num { text-align: right !important; font-variant-numeric: tabular-nums; }
    .gm__split { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; margin-top: 16px; }
    .gm__split h3 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; opacity: .7; margin: 0 0 6px; }
    .gm__split p { display: grid; grid-template-columns: minmax(0,1fr) auto auto; gap: 10px; margin: 0; padding: 6px 0; border-bottom: 1px solid rgb(var(--ink-rgb) / .06); font-size: 13.5px; }
    .gm__split small { opacity: .6; min-width: 28px; text-align: right; }
    .gm__empty { padding: 18px; text-align: center; opacity: .7; }
  `]
})
export class GovMakoComponent {
  private mako = inject(MakoService);
  readonly usd = usd;
  readonly tokens = tokens;
  readonly levels = LEVEL_LABEL;
  readonly days = signal(30);
  readonly usage = signal<MakoUsage | null>(null);
  readonly error = signal(false);

  constructor() {
    this.load(30);
  }

  load(d: number): void {
    this.days.set(d);
    this.error.set(false);
    this.mako.usageAll(d).subscribe({ next: (u) => this.usage.set(u), error: () => this.error.set(true) });
  }
}
