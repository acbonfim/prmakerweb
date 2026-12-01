import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { EpicsService, epicApiError } from '../../services/epics.service';
import { WORK_DIALOG_STYLES } from '../work-items/work-dialog.styles';
import { workDialogConfig } from '../work-items/work-dialog-config';
import { epicKey } from './epic.logic';

export interface EpicDeleteData {
  number: number;
  title: string;
}

/** O texto digitado confirma a exclusão? (`E123`, sem diferença de caixa nem espaços nas pontas). */
export function epicDeleteConfirmed(typed: string | null | undefined, number: number): boolean {
  const key = epicKey(number);
  return !!key && (typed ?? '').trim().toUpperCase() === key;
}

/**
 * 0115: confirmação do "Excluir épico" — diz o que some (o épico, o vínculo dos cards, as histórias, a conversa do
 * especialista com os arquivos e as fotografias de código, os itens de trabalho com os arquivos e entregas) e só libera
 * com a chave `E<n>` digitada. Exclui aqui mesmo (`DELETE Epics/{n}`); recusa (item rodando, 409) fica na tela.
 * Fecha com `true` quando excluiu.
 */
@Component({
  selector: 'app-epic-delete-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatIconModule],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg">
      <header class="wi-dlg__head">
        <mat-icon class="ed__danger">delete_forever</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">Excluir o épico {{ key }}</span>
          <span class="wi-dlg__sub">#{{ data.number }} · {{ data.title }}</span>
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="wi-dlg__body">
        <div class="wi-note wi-note--warn">
          <mat-icon>warning</mat-icon>
          <span>Apaga {{ deleteText }}</span>
        </div>
        <label class="wi-field">
          <span>Para confirmar, digite <b>{{ key }}</b></span>
          <input class="wi-input" type="text" autocomplete="off" [ngModel]="typed()" (ngModelChange)="typed.set($event)"
                 (keydown.enter)="confirm()" [attr.aria-label]="'Digite ' + key + ' para confirmar'" [placeholder]="key" />
        </label>
        @if (error()) { <div class="wi-note wi-note--warn"><mat-icon>error_outline</mat-icon><span>{{ error() }}</span></div> }
      </div>

      <footer class="wi-dlg__foot">
        <span class="wi-dlg__spacer"></span>
        <button mat-button mat-dialog-close>Cancelar</button>
        <button mat-flat-button class="ed__btn" type="button" (click)="confirm()" [disabled]="!ready() || deleting()">
          <mat-icon>delete_forever</mat-icon>{{ deleting() ? 'Excluindo…' : 'Excluir épico' }}
        </button>
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .ed__danger { color: #f85149; }
    .ed__btn:not([disabled]) { background: #da3633 !important; color: #fff !important; }
  `]
})
export class EpicDeleteDialogComponent {
  readonly data = inject<EpicDeleteData>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<EpicDeleteDialogComponent, boolean>>(MatDialogRef);
  private api = inject(EpicsService);

  readonly key = epicKey(this.data.number) ?? '';
  readonly deleteText = EPIC_DELETE_TEXT;
  readonly typed = signal('');
  readonly deleting = signal(false);
  readonly error = signal<string | null>(null);
  readonly ready = computed(() => epicDeleteConfirmed(this.typed(), this.data.number));

  async confirm(): Promise<void> {
    if (!this.ready() || this.deleting()) return;
    this.deleting.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.delete(this.data.number));
      this.ref.close(true);
    } catch (e) {
      this.error.set(epicApiError(e, 'Não foi possível excluir o épico.'));
    } finally {
      this.deleting.set(false);
    }
  }
}

/** O que a exclusão apaga (texto do diálogo). */
export const EPIC_DELETE_TEXT =
  'o épico, os cards ligados a ele (só o vínculo — os cards do DevOps não mudam), as histórias, a conversa do especialista com ' +
  'os arquivos e fotografias de código, e os itens de trabalho do épico com os arquivos e entregas. Não dá para desfazer.';

/** Abre a confirmação; `true` = excluído. */
export function openEpicDeleteDialog(dialog: MatDialog, data: EpicDeleteData): Promise<boolean | undefined> {
  return firstValueFrom(dialog.open<EpicDeleteDialogComponent, EpicDeleteData, boolean>(
    EpicDeleteDialogComponent, workDialogConfig(data, '520px')
  ).afterClosed());
}
