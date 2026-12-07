import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { PmComboComponent } from '../pm-combo/pm-combo.component';
import { WORK_DIALOG_STYLES } from '../work-items/work-dialog.styles';
import { workDialogConfig } from '../work-items/work-dialog-config';
import { TeamsGroupsService } from '../../services/teams-groups.service';
import { TeamsStatus } from '../../services/teams.service';
import { defaultApprovalGroup, groupOptions, toId } from '../../services/teams-groups.logic';

export interface TeamsApprovalDialogData {
  prNumber: number | null;
  prTitle?: string | null;
  status: TeamsStatus | null;
}

/** Grupo escolhido (id + nome). */
export interface TeamsApprovalChoice {
  groupId: number;
  groupName: string;
}

/**
 * 0122: "Pedir aprovação no Teams" com grupos cadastrados — escolhe o grupo (vem o das Configurações) e envia. Fecha
 * com o grupo escolhido; quem chamou faz o pedido.
 */
@Component({
  selector: 'app-teams-approval-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule, PmComboComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg">
      <header class="wi-dlg__head">
        <mat-icon class="tad__ico">forum</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">Pedir aprovação no Teams</span>
          <span class="wi-dlg__sub">@if (data.prNumber) { PR #{{ data.prNumber }} }@if (data.prTitle) { · {{ data.prTitle }} }</span>
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>
      <div class="wi-dlg__body">
        <label class="wi-field"><span>Grupo que recebe o pedido</span>
          <app-pm-combo [options]="options()" [value]="group()" (valueChange)="group.set($event)" placeholder="Escolha o grupo"
                        ariaLabel="Grupo do Teams" icon="forum" [loading]="loading()" [clearable]="false"
                        noOptionsText="Nenhum grupo pronto — cadastre em Grupos do Teams" /></label>
        <small class="wi-muted">A mensagem segue o layout do pedido de aprovação (Configurações → Teams).</small>
      </div>
      <footer class="wi-dlg__foot">
        <span class="wi-dlg__spacer"></span>
        <button mat-button mat-dialog-close>Cancelar</button>
        <button mat-flat-button color="primary" type="button" [disabled]="!group()" (click)="confirm()"><mat-icon>send</mat-icon>Enviar</button>
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `.tad__ico { color: #7f85f5; }`]
})
export class TeamsApprovalDialogComponent {
  readonly data = inject<TeamsApprovalDialogData>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<TeamsApprovalDialogComponent, TeamsApprovalChoice>>(MatDialogRef);
  private api = inject(TeamsGroupsService);

  readonly group = signal<string | null>(null);
  readonly loading = computed(() => this.api.available() === null);
  readonly options = computed(() => groupOptions(this.api.available()));

  constructor() {
    const pre = this.data.status?.approvalGroupId;
    if (pre != null) this.group.set(`${pre}`);
    void this.api.loadAvailable(true).then((groups) => {
      // O grupo das Configurações, se ainda disponível; senão o primeiro pronto.
      if (!this.group() || !groups.some((g) => `${g.id}` === this.group())) this.group.set(defaultApprovalGroup(this.data.status, groups));
    });
  }

  confirm(): void {
    const id = toId(this.group());
    if (id == null) return;
    const name = this.options().find((o) => o.value === `${id}`)?.label ?? '';
    this.ref.close({ groupId: id, groupName: name });
  }
}

/** Abre a escolha do grupo; undefined = cancelou. */
export function openTeamsApprovalDialog(dialog: MatDialog, data: TeamsApprovalDialogData): Promise<TeamsApprovalChoice | undefined> {
  return firstValueFrom(dialog.open<TeamsApprovalDialogComponent, TeamsApprovalDialogData, TeamsApprovalChoice>(
    TeamsApprovalDialogComponent, workDialogConfig(data, '460px')
  ).afterClosed());
}
