import { Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { CaseIntent } from './case-chat.model';

/**
 * 0129: o "cartão do pedido" — o que a pessoa pediu por um botão (Importar memória, Vamos lá! do feed, conferir permissões…).
 * Fica em cima da fala curta dela ("Vamos lá!"), alinhado à direita, com o ícone num bloco em relevo, o título e o subtítulo em
 * até duas linhas cada. A animação (`case-intent-in`) fica no styles.scss global (keyframes de componente quebram no build).
 */
@Component({
  selector: 'app-case-intent',
  standalone: true,
  imports: [MatIconModule],
  template: `
    @let i = intent();
    <div class="ci" [class.ci--compact]="compact()" [attr.title]="i.subtitle ? i.title + ' — ' + i.subtitle : i.title">
      <span class="ci__icon" aria-hidden="true"><mat-icon>{{ i.icon || 'bolt' }}</mat-icon></span>
      <span class="ci__text">
        <b>{{ i.title }}</b>
        @if (i.subtitle) { <span>{{ i.subtitle }}</span> }
      </span>
    </div>
  `,
  styles: [`
    :host { display: flex; justify-content: flex-end; }
    .ci { display: flex; align-items: center; gap: 14px; max-width: min(440px, 100%); padding: 14px 18px 18px 14px; border-radius: 22px;
      background: var(--surface-3, #23272e); border: 1px solid rgba(255,255,255,.06); color: var(--mat-sys-on-surface);
      animation: case-intent-in .26s cubic-bezier(.2,0,0,1) both; }
    .ci__icon { flex: none; width: 52px; height: 52px; border-radius: 16px; display: grid; place-items: center; color: #6f9cff;
      background: radial-gradient(circle at 35% 25%, rgba(255,255,255,.16), transparent 60%), linear-gradient(160deg, #2d3748, #1b2230);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 6px 14px rgba(0,0,0,.35); }
    .ci__icon mat-icon { font-size: 30px; width: 30px; height: 30px; filter: drop-shadow(0 2px 2px rgba(0,0,0,.45)); }
    .ci__text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .ci__text b { font-size: 15px; font-weight: 600; line-height: 1.25; opacity: .82;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .ci__text span { font-size: 13px; line-height: 1.35; opacity: .6;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .ci--compact { gap: 11px; padding: 10px 14px 14px 10px; border-radius: 18px; }
    .ci--compact .ci__icon { width: 40px; height: 40px; border-radius: 13px; }
    .ci--compact .ci__icon mat-icon { font-size: 24px; width: 24px; height: 24px; }
    .ci--compact .ci__text b { font-size: 13.5px; }
    .ci--compact .ci__text span { font-size: 12px; }
    @media (prefers-reduced-motion: reduce) { .ci { animation: none; } }
  `]
})
export class CaseIntentComponent {
  readonly intent = input.required<CaseIntent>();
  readonly compact = input(false);
}
