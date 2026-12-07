import { Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { WORK_DIALOG_STYLES } from '../../../components/work-items/work-dialog.styles';
import { workDialogConfig } from '../../../components/work-items/work-dialog-config';
import { TeamsGroupsService } from '../../../services/teams-groups.service';
import {
  TeamsGroup, TeamsGroupDeleteConflict, blockerState, blockerWhere, parseDeleteConflict, teamsApiError
} from '../../../services/teams-groups.logic';

/**
 * 0122: confirmação do "Remover grupo". Remove aqui mesmo (`DELETE TeamsGroups/{id}`); se o grupo estiver em uso (409),
 * mostra o motivo e a lista do que usa o grupo (card, item, sub-tarefa, situação, agendamento) — é preciso trocar o
 * grupo dessas sub-tarefas (ou cancelá-las) antes. Fecha com `true` quando removeu.
 */
@Component({
  selector: 'app-teams-group-delete-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg">
      <header class="wi-dlg__head">
        <mat-icon class="tgdel__danger">{{ conflict() ? 'block' : 'delete' }}</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">{{ conflict() ? 'O grupo está em uso' : 'Remover o grupo' }}</span>
          <span class="wi-dlg__sub">{{ data.name }}</span>
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="wi-dlg__body">
        @if (conflict(); as c) {
          <div class="wi-note wi-note--warn"><mat-icon>warning</mat-icon><span>{{ c.error }}</span></div>
          @if (c.blockers.length) {
            <p class="tgdel__lead">Troque o grupo destas sub-tarefas (ou cancele-as) e tente de novo:</p>
            <ul class="tgdel__list">
              @for (b of c.blockers; track $index) {
                <li>
                  <span class="tgdel__where">{{ where(b) }}</span>
                  @if (b.title) { <span class="tgdel__title">{{ b.title }}</span> }
                  @if (state(b); as s) { <span class="wi-chip">{{ s }}</span> }
                </li>
              }
            </ul>
          }
          @if (data.approvalDefault) {
            <p class="wi-muted tgdel__small">Este é o grupo da aprovação automática: escolha outro em Configurações → Teams antes de remover.</p>
          }
        } @else {
          <p>O grupo <b>{{ data.name }}</b> e a URL dele serão removidos. Os modelos de mensagem continuam (só deixam de estar ligados a ele) e o histórico de envios fica.</p>
          @if (error()) { <div class="wi-note wi-note--warn"><mat-icon>error_outline</mat-icon><span>{{ error() }}</span></div> }
        }
      </div>

      <footer class="wi-dlg__foot">
        <span class="wi-dlg__spacer"></span>
        @if (conflict()) {
          <button mat-flat-button color="primary" mat-dialog-close>Entendi</button>
        } @else {
          <button mat-button mat-dialog-close>Cancelar</button>
          <button mat-flat-button class="tgdel__btn" type="button" (click)="confirm()" [disabled]="deleting()">
            <mat-icon>delete</mat-icon>{{ deleting() ? 'Removendo…' : 'Remover' }}
          </button>
        }
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .tgdel__danger { color: #f85149; }
    .tgdel__btn:not([disabled]) { background: #da3633 !important; color: #fff !important; }
    .tgdel__lead { margin: 0; }
    .tgdel__small { margin: 0; font-size: 12px; }
    .tgdel__list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; max-height: 50vh; overflow: auto; }
    .tgdel__list li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 6px 8px; border-radius: 8px;
      background: color-mix(in srgb, var(--mat-sys-on-surface) 5%, transparent); }
    .tgdel__where { font-weight: 600; font-variant-numeric: tabular-nums; }
    .tgdel__title { flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; }
  `]
})
export class TeamsGroupDeleteDialogComponent {
  readonly data = inject<TeamsGroup>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<TeamsGroupDeleteDialogComponent, boolean>>(MatDialogRef);
  private api = inject(TeamsGroupsService);

  readonly deleting = signal(false);
  readonly error = signal<string | null>(null);
  readonly conflict = signal<TeamsGroupDeleteConflict | null>(null);
  readonly where = blockerWhere;
  readonly state = blockerState;

  async confirm(): Promise<void> {
    if (this.deleting()) return;
    this.deleting.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.remove(this.data.id));
      this.ref.close(true);
    } catch (e) {
      const c = parseDeleteConflict(e);
      if (c) this.conflict.set(c);
      else this.error.set(teamsApiError(e, 'Não foi possível remover o grupo.'));
    } finally {
      this.deleting.set(false);
    }
  }
}

/** Abre a confirmação; `true` = removido. */
export function openTeamsGroupDeleteDialog(dialog: MatDialog, group: TeamsGroup): Promise<boolean | undefined> {
  return firstValueFrom(dialog.open<TeamsGroupDeleteDialogComponent, TeamsGroup, boolean>(
    TeamsGroupDeleteDialogComponent, workDialogConfig(group, '560px')
  ).afterClosed());
}
