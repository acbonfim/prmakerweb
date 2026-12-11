import { Component, ViewEncapsulation, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PR_ACTION_LOOK, PrAction, PrTarget, menuActions, primaryAction, ruleOf } from '../../services/pr-inbox.service';
import { openPrActionDialog } from './pr-action-dialog.component';

/**
 * Botão dividido das ações de um PR, como o do GitHub: a ação principal (Aprovar; no próprio PR ou já aprovado, a primeira que
 * o GitHub deixa — Mesclar, auto-merge…) e a setinha com o menu: Aprovar, Mesclar, Auto-merge, Pedir mudanças, Comentar e
 * Fechar. Cada uma abre a caixa de comentário em markdown; as que o GitHub não deixa agora ficam apagadas com o motivo
 * ("A branch development exige aprovação antes do merge").
 */
@Component({
  selector: 'app-pr-actions',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatMenuModule, MatTooltipModule],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="psb" role="group" [attr.aria-label]="'Ações do PR #' + pr().number">
      <button type="button" class="psb__main psb__main--{{ look(main()).tone }}" [disabled]="disabled()" (click)="run(main())"
              [matTooltip]="mainHint()" matTooltipClass="plan-tooltip">
        <mat-icon>{{ look(main()).icon }}</mat-icon>{{ look(main()).label }}
      </button>
      <button type="button" class="psb__caret psb__main--{{ look(main()).tone }}" [matMenuTriggerFor]="menu" [disabled]="disabled()"
              aria-label="Mais ações do PR" matTooltip="Mais ações">
        <mat-icon>arrow_drop_down</mat-icon>
      </button>
    </div>
    <mat-menu #menu="matMenu" xPosition="before" class="psb-menu">
      @for (a of actions(); track a) {
        @let r = rule(a);
        <button mat-menu-item type="button" [disabled]="!r.ok" (click)="run(a)" class="psb-item psb-item--{{ look(a).tone }}">
          <mat-icon>{{ look(a).icon }}</mat-icon>
          <span class="psb-item__txt">
            <span>{{ look(a).label }}</span>
            @if (!r.ok && r.why) { <small>{{ r.why }}</small> }
          </span>
        </button>
      }
    </mat-menu>
  `,
  styles: [`
    app-pr-actions { display: inline-flex; }
    .psb { display: inline-flex; align-items: stretch; height: 30px; border-radius: 8px; overflow: hidden; }
    .psb__main, .psb__caret { border: 0; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center;
      gap: 5px; color: #fff; background: var(--lt-238636, #238636); }
    .psb__main { padding: 0 12px 0 10px; }
    .psb__main mat-icon { font-size: 17px; width: 17px; height: 17px; }
    .psb__caret { padding: 0 2px; border-left: 1px solid rgb(0 0 0 / .25); }
    .psb__caret mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .psb__main:hover:not([disabled]), .psb__caret:hover:not([disabled]) { filter: brightness(1.1); }
    .psb__main:focus-visible, .psb__caret:focus-visible { outline: 2px solid var(--ds-accent, #58a6ff); outline-offset: -2px; }
    .psb__main[disabled], .psb__caret[disabled] { opacity: .55; cursor: default; }
    .psb__main--merge { background: var(--lt-8957e5, #8957e5); }
    .psb__main--neutral { background: rgb(var(--ink-rgb, 127 127 127) / .16); color: var(--ds-text-1, inherit); }
    .psb__main--danger { background: var(--lt-da3633, #da3633); }
    .psb-menu { min-width: 260px !important; max-width: 340px !important; }
    .psb-item.mat-mdc-menu-item { min-height: 40px; height: auto; padding-top: 6px; padding-bottom: 6px; }
    .psb-item__txt { display: flex; flex-direction: column; gap: 1px; line-height: 1.3; white-space: normal; }
    .psb-item__txt small { font-size: 11.5px; color: var(--cc-text-3, rgba(127,127,127,.9)); }
    .psb-item--ok mat-icon { color: var(--lt-3fb950, #3fb950) !important; }
    .psb-item--merge mat-icon { color: var(--lt-a371f7, #a371f7) !important; }
    .psb-item--danger mat-icon { color: var(--lt-ff7a6b, #ff7a6b) !important; }
    .psb-item[disabled] mat-icon { opacity: .5; }
    .psb-item.mat-mdc-menu-item[disabled] { opacity: 1; }
    .psb-item.mat-mdc-menu-item[disabled] .psb-item__txt > span { opacity: .55; }
  `]
})
export class PrActionsComponent {
  readonly pr = input.required<PrTarget>();
  readonly disabled = input(false);
  /** Ação feita no GitHub (quem usa atualiza a lista). */
  readonly done = output<PrAction>();

  private dialog = inject(MatDialog);
  private snack = inject(MatSnackBar);

  readonly main = computed(() => primaryAction(this.pr()));
  readonly actions = computed(() => menuActions(this.pr()));
  readonly mainHint = computed(() => {
    const a = this.main();
    return a === 'approve' ? '' : `Aprovar não está disponível: ${ruleOf(this.pr(), 'approve').why ?? ''}`;
  });

  look(a: PrAction) { return PR_ACTION_LOOK[a]; }
  rule(a: PrAction) { return ruleOf(this.pr(), a); }

  async run(action: PrAction): Promise<void> {
    if (!this.rule(action).ok) return;
    if (await openPrActionDialog(this.dialog, { action, pr: this.pr() })) {
      this.snack.open(PR_ACTION_LOOK[action].done, 'Ok', { duration: 4000 });
      this.done.emit(action);
    }
  }
}
