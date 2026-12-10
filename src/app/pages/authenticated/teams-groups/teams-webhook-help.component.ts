import { Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { WEBHOOK_HELP_STEPS } from '../../../services/teams-groups.logic';

/** 0122: como pegar a URL do Workflow no Teams (recolhido; `open` = já aberto). */
@Component({
  selector: 'app-teams-webhook-help',
  standalone: true,
  imports: [MatIconModule],
  template: `
    <details class="twh" [open]="open()">
      <summary><mat-icon>help_outline</mat-icon>Como pegar a URL do Workflow no Teams</summary>
      <ol>
        @for (s of steps; track $index) { <li>{{ s }}</li> }
      </ol>
      <p>A URL é um segredo: quem tiver a URL consegue mandar mensagens no grupo. Ela só aparece inteira para quem criou o grupo e para os administradores.</p>
    </details>
  `,
  styles: [`
    :host { display: block; }
    .twh { font-size: 12.5px; border-radius: 10px; padding: 6px 10px; background: color-mix(in srgb, var(--lt-7f85f5, #7f85f5) 8%, transparent);
      border: 1px solid color-mix(in srgb, var(--lt-7f85f5, #7f85f5) 25%, transparent); }
    .twh summary { display: flex; align-items: center; gap: 6px; cursor: pointer; color: var(--cc-text-2); list-style: none; }
    .twh summary::-webkit-details-marker { display: none; }
    .twh summary mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--lt-7f85f5, #7f85f5); }
    .twh ol { margin: 8px 0 4px; padding-left: 20px; display: flex; flex-direction: column; gap: 3px; }
    .twh p { margin: 4px 0 2px; color: var(--cc-text-3); font-size: 11.5px; }
  `]
})
export class TeamsWebhookHelpComponent {
  readonly open = input(false);
  readonly steps = WEBHOOK_HELP_STEPS;
}
