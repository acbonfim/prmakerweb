import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PmComboComponent } from '../../../components/pm-combo/pm-combo.component';
import { WORK_DIALOG_STYLES } from '../../../components/work-items/work-dialog.styles';
import { workDialogConfig } from '../../../components/work-items/work-dialog-config';
import { TeamsGroupsService } from '../../../services/teams-groups.service';
import {
  GroupDraft, TeamsGroup, TeamsTemplate, groupDraft, groupDraftError, groupRequest, teamsApiError, templateOptions
} from '../../../services/teams-groups.logic';
import { TeamsWebhookHelpComponent } from './teams-webhook-help.component';

export interface TeamsGroupDialogData {
  /** null = novo grupo. */
  group: TeamsGroup | null;
  templates: TeamsTemplate[];
}

/**
 * 0122: cadastro de um grupo do Teams — nome, descrição, URL do Workflow (mostrar/esconder, com o passo a passo), ativo
 * e o modelo padrão. Grava aqui mesmo (POST/PUT) e fecha com o grupo salvo.
 */
@Component({
  selector: 'app-teams-group-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatIconModule, MatSlideToggleModule, MatTooltipModule, PmComboComponent, TeamsWebhookHelpComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg">
      <header class="wi-dlg__head">
        <mat-icon class="tgd__ico">forum</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">{{ editing ? 'Editar grupo' : 'Novo grupo do Teams' }}</span>
          <span class="wi-dlg__sub">{{ editing ? data.group?.name : 'Um chat ou grupo do Teams que recebe mensagens do PRMake' }}</span>
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="wi-dlg__body">
        <label class="wi-field"><span>Nome *</span>
          <input class="wi-input" [(ngModel)]="draft.name" maxlength="120" placeholder="Ex.: Somente Dev - Sustain Team" (ngModelChange)="touch()"></label>
        <label class="wi-field"><span>Descrição</span>
          <textarea class="wi-textarea" rows="2" [(ngModel)]="draft.description" maxlength="500" (ngModelChange)="touch()"
                    placeholder="Para que serve o grupo e quem está nele (ajuda o especialista a sugerir o grupo certo)"></textarea></label>

        <div class="wi-field">
          <span>URL do Workflow do Teams</span>
          <div class="tgd__url">
            <input class="wi-input" [type]="showUrl() ? 'text' : 'password'" [(ngModel)]="draft.webhookUrl" (ngModelChange)="touch()"
                   autocomplete="off" spellcheck="false" [placeholder]="urlPlaceholder()" aria-label="URL do Workflow do Teams">
            <button mat-icon-button type="button" (click)="showUrl.set(!showUrl())" [matTooltip]="showUrl() ? 'Esconder' : 'Mostrar'"
                    [attr.aria-label]="showUrl() ? 'Esconder a URL' : 'Mostrar a URL'"><mat-icon>{{ showUrl() ? 'visibility_off' : 'visibility' }}</mat-icon></button>
          </div>
          <small class="wi-muted">Sem a URL o grupo fica cadastrado, mas não aparece nas escolhas até alguém colar a URL.</small>
        </div>
        <app-teams-webhook-help />

        <div class="tgd__row">
          <mat-slide-toggle [(ngModel)]="draft.active" (ngModelChange)="touch()">Ativo</mat-slide-toggle>
          <small class="wi-muted">Inativo não aparece nas escolhas (sub-tarefas, Configurações, especialista).</small>
        </div>

        <div class="wi-field">
          <span>Modelo padrão</span>
          <app-pm-combo [options]="templateOpts()" [value]="draft.defaultTemplateId" (valueChange)="draft.defaultTemplateId = $event; touch()"
                        [allowEmpty]="true" emptyLabel="Sem modelo" placeholder="Sem modelo" ariaLabel="Modelo padrão" icon="article" />
          <small class="wi-muted">Usado quando alguém manda mensagem para o grupo sem escolher modelo.</small>
        </div>

        @if (error()) { <div class="wi-note wi-note--warn"><mat-icon>error_outline</mat-icon><span>{{ error() }}</span></div> }
      </div>

      <footer class="wi-dlg__foot">
        <span class="wi-dlg__spacer"></span>
        <button mat-button mat-dialog-close>Cancelar</button>
        <button mat-flat-button color="primary" type="button" (click)="save()" [disabled]="saving()">
          <mat-icon>save</mat-icon>{{ saving() ? 'Salvando…' : 'Salvar' }}
        </button>
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .tgd__ico { color: #7f85f5; }
    .tgd__url { display: flex; align-items: center; gap: 4px; }
    .tgd__url .wi-input { flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .tgd__row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
  `]
})
export class TeamsGroupDialogComponent {
  readonly data = inject<TeamsGroupDialogData>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<TeamsGroupDialogComponent, TeamsGroup>>(MatDialogRef);
  private api = inject(TeamsGroupsService);

  readonly editing = !!this.data.group;
  draft: GroupDraft = groupDraft(this.data.group);
  readonly showUrl = signal(!this.data.group);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  private readonly version = signal(0);

  readonly templateOpts = computed(() => {
    this.version();
    return templateOptions(this.data.templates, { groupId: this.data.group?.id ?? null, current: this.draft.defaultTemplateId });
  });

  urlPlaceholder(): string {
    const masked = this.data.group?.webhookMasked;
    if (this.editing && masked && !this.draft.webhookUrl) return `${masked} (vazio = mantém a atual)`;
    return 'https://…/workflows/…';
  }

  touch(): void {
    this.error.set(null);
    this.version.update((v) => v + 1);
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    const problem = groupDraftError(this.draft);
    if (problem) { this.error.set(problem); return; }
    this.saving.set(true);
    this.error.set(null);
    try {
      const req = groupRequest(this.draft);
      const saved = this.data.group
        ? await firstValueFrom(this.api.update(this.data.group.id, req))
        : await firstValueFrom(this.api.create(req));
      this.ref.close(saved);
    } catch (e) {
      this.error.set(teamsApiError(e, 'Não foi possível salvar o grupo.'));
    } finally {
      this.saving.set(false);
    }
  }
}

/** Abre o cadastro; devolve o grupo salvo (undefined = cancelou). */
export function openTeamsGroupDialog(dialog: MatDialog, data: TeamsGroupDialogData): Promise<TeamsGroup | undefined> {
  return firstValueFrom(dialog.open<TeamsGroupDialogComponent, TeamsGroupDialogData, TeamsGroup>(
    TeamsGroupDialogComponent, workDialogConfig(data, '600px')
  ).afterClosed());
}
