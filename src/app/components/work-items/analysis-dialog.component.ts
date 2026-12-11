import { ChangeDetectionStrategy, Component, Signal, ViewEncapsulation, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CodeRefHostDirective } from '../code-ref/code-ref-host.directive';
import { PlanMarkdownPipe } from '../execution-plan/plan-markdown.pipe';

export interface AnalysisDialogData {
  /** "#1703 Análise inicial do bug #80291". */
  title: string;
  /** Card dos textos (links de código, da Base Solvace e anexos). */
  card: string;
  fileName: string;
  text: Signal<string | null>;
  error: Signal<string | null>;
  /** O Claude espera a decisão da pessoa (as opções estão na sessão, ao lado). */
  deciding: Signal<boolean>;
}

/**
 * A análise de um item de análise numa janela grande — abre sozinha quando o Claude para esperando a decisão (a pessoa lê
 * antes de escolher a solução) e pelo botão "Análise" da sessão de execução. Os links de código, diff e itens da Base
 * Solvace abrem o popover (appCodeRefHost).
 */
@Component({
  selector: 'app-analysis-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, MatIconModule, MatTooltipModule, PlanMarkdownPipe, CodeRefHostDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: `
    <section class="anx" aria-label="Análise">
      <header class="anx__head">
        <span class="anx__ico"><mat-icon>description</mat-icon></span>
        <div class="anx__head-main">
          <b class="anx__kicker">Análise</b>
          <span class="anx__title" [title]="data.title">{{ data.title }}</span>
        </div>
        <button mat-icon-button (click)="ref.close()" aria-label="Fechar" matTooltip="Fechar"><mat-icon>close</mat-icon></button>
      </header>
      <div class="anx__body" [appCodeRefHost]="data.card">
        @if (data.text(); as text) {
          <article class="anx__md" [innerHTML]="text | planMarkdown:'card'"></article>
        } @else if (data.error()) {
          <p class="anx__muted"><mat-icon>error_outline</mat-icon>{{ data.error() }}</p>
        } @else {
          <p class="anx__muted"><mat-icon class="anx__spin">autorenew</mat-icon>Carregando a análise…</p>
        }
      </div>
      <footer class="anx__foot">
        @if (data.deciding()) {
          <span class="anx__hint"><mat-icon>front_hand</mat-icon>O Claude espera a sua escolha — as opções estão na sessão, ao lado.</span>
          <button mat-flat-button color="primary" (click)="ref.close()">Escolher a solução</button>
        } @else {
          <span class="anx__file">{{ data.fileName }}</span>
          <button mat-stroked-button (click)="ref.close()">Fechar</button>
        }
      </footer>
    </section>
  `,
  styles: [`
    .anx { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--mat-sys-on-surface); background: var(--surface-1, var(--lt-262b33, #262b33)); }
    .anx__head { flex: none; display: flex; align-items: center; gap: 10px; padding: 10px 8px 10px 16px; background: var(--surface-2, var(--lt-2e343f, #2e343f));
      border-bottom: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); }
    .anx__ico { flex: none; width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; color: var(--mat-sys-primary);
      background: color-mix(in srgb, var(--mat-sys-primary) 14%, transparent); }
    .anx__head-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .anx__kicker { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--cc-text-3); }
    .anx__title { font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .anx__body { flex: 1; min-height: 0; overflow: auto; padding: 18px 24px 24px; }
    .anx__md { max-width: 860px; margin: 0 auto; font-size: 14px; line-height: 1.6; overflow-wrap: anywhere; }
    .anx__md :is(p, ul, ol, table, pre, blockquote) { margin: 0 0 12px; }
    .anx__md :is(h1, h2, h3, h4) { margin: 20px 0 8px; line-height: 1.3; }
    .anx__md h1 { font-size: 20px; } .anx__md h2 { font-size: 17px; } .anx__md :is(h3, h4) { font-size: 15px; }
    .anx__md > :first-child { margin-top: 0; }
    .anx__md a { color: var(--mat-sys-primary); }
    .anx__md img { max-width: 100%; }
    .anx__md pre { overflow: auto; padding: 10px 12px; border-radius: 8px; background: var(--surface-input, var(--lt-1a1f28, #1a1f28)); }
    .anx__md table { border-collapse: collapse; display: block; overflow-x: auto; }
    .anx__md :is(th, td) { border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); padding: 6px 10px; vertical-align: top; }
    .anx__muted { display: flex; align-items: center; gap: 6px; color: var(--cc-text-3); }
    .anx__spin { animation: anx-spin 1s linear infinite; }
    @keyframes anx-spin { to { transform: rotate(360deg); } }
    .anx__foot { flex: none; display: flex; align-items: center; gap: 12px; padding: 10px 16px; border-top: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); }
    .anx__hint { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--lt-d29922, #d29922); }
    .anx__hint mat-icon { flex: none; font-size: 18px; width: 18px; height: 18px; }
    .anx__file { flex: 1; min-width: 0; font-size: 12px; color: var(--cc-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @media (max-width: 640px) { .anx__body { padding: 12px 14px 18px; } .anx__hint { font-size: 12px; } }
  `]
})
export class AnalysisDialogComponent {
  readonly data = inject<AnalysisDialogData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<AnalysisDialogComponent>);
}
