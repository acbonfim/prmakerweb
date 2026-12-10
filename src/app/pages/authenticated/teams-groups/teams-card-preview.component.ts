import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TeamsPreview, teamsMarkdownHtml, titleColorCss } from '../../../services/teams-groups.logic';

/**
 * 0122: prévia da mensagem como um cartão do Teams — título colorido, texto (markdown simples) e o botão. Só desenha o
 * que a API devolveu em `POST TeamsGroups/preview` (as variáveis já vêm trocadas pelos exemplos).
 */
@Component({
  selector: 'app-teams-card-preview',
  standalone: true,
  imports: [MatIconModule],
  template: `
    <div class="tcp" [class.tcp--busy]="loading()">
      <div class="tcp__bar"><mat-icon>forum</mat-icon><span>{{ groupName() || 'Grupo do Teams' }}</span>
        @if (loading()) { <span class="tcp__spin" aria-hidden="true"></span> }</div>
      @if (error()) {
        <div class="tcp__err"><mat-icon>error_outline</mat-icon>{{ error() }}</div>
      } @else if (preview(); as p) {
        <div class="tcp__card">
          @if (p.title) { <div class="tcp__title" [style.color]="color()">{{ p.title }}</div> }
          @if (p.body) { <div class="tcp__body" [innerHTML]="bodyHtml()"></div> }
          @if (!p.title && !p.body) { <div class="tcp__empty">Mensagem vazia.</div> }
          @if (p.buttonText) {
            <div class="tcp__actions"><span class="tcp__btn" [attr.title]="p.buttonUrl || null">{{ p.buttonText }}</span></div>
          }
        </div>
      } @else {
        <div class="tcp__empty">{{ loading() ? 'Montando a prévia…' : 'Escreva a mensagem para ver a prévia.' }}</div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .tcp { border-radius: 10px; border: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); background: var(--lt-1f1f1f, #1f1f1f); overflow: hidden; }
    .tcp--busy { opacity: .85; }
    .tcp__bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; font-size: 11.5px; color: var(--lt-c8c6c4, #c8c6c4); background: var(--lt-292929, #292929); }
    .tcp__bar mat-icon { font-size: 15px; width: 15px; height: 15px; color: var(--lt-7f85f5, #7f85f5); }
    .tcp__spin { margin-left: auto; width: 10px; height: 10px; border-radius: 50%; border: 2px solid rgb(var(--ink-rgb) / .2); border-top-color: var(--lt-7f85f5, #7f85f5);
      animation: tcp-spin .8s linear infinite; }
    @keyframes tcp-spin { to { transform: rotate(360deg); } }
    .tcp__card { margin: 10px; padding: 12px 14px; border-radius: 8px; background: var(--lt-2d2c2c, #2d2c2c); border-left: 3px solid var(--lt-7f85f5, #7f85f5);
      display: flex; flex-direction: column; gap: 8px; color: var(--lt-e6e6e6, #e6e6e6); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
    .tcp__title { font-weight: 700; font-size: 15px; }
    .tcp__body ul { margin: 2px 0; padding-left: 18px; }
    .tcp__body a { color: var(--lt-8b8cf3, #8b8cf3); }
    .tcp__actions { display: flex; }
    .tcp__btn { display: inline-flex; align-items: center; padding: 5px 14px; border-radius: 4px; border: 1px solid var(--lt-5b5fc7, #5b5fc7); color: #fff;
      background: var(--lt-5b5fc7, #5b5fc7); font-size: 12.5px; font-weight: 600; }
    .tcp__empty { padding: 14px; font-size: 12.5px; color: var(--lt-a19f9d, #a19f9d); }
    .tcp__err { display: flex; align-items: center; gap: 6px; padding: 12px; font-size: 12.5px; color: var(--lt-f85149, #f85149); }
    .tcp__err mat-icon { font-size: 16px; width: 16px; height: 16px; }
  `]
})
export class TeamsCardPreviewComponent {
  readonly preview = input<TeamsPreview | null>(null);
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly groupName = input<string | null>(null);

  readonly color = computed(() => titleColorCss(this.preview()?.titleColor));
  readonly bodyHtml = computed(() => teamsMarkdownHtml(this.preview()?.body));
}
