import { Component, DestroyRef, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { PmComboComponent } from '../../../components/pm-combo/pm-combo.component';
import { WORK_DIALOG_STYLES } from '../../../components/work-items/work-dialog.styles';
import { workDialogConfig } from '../../../components/work-items/work-dialog-config';
import { TeamsGroupsService } from '../../../services/teams-groups.service';
import {
  NO_TEMPLATE_LABEL, TeamsGroup, TeamsPreview, TeamsPreviewRequest, TeamsSendResult, TeamsTemplate, previewKey, teamsApiError,
  templateOptions, toId
} from '../../../services/teams-groups.logic';
import { TeamsCardPreviewComponent } from './teams-card-preview.component';

export interface TeamsSendDialogData {
  group: TeamsGroup;
  templates: TeamsTemplate[];
  card?: string | null;
}

/**
 * 0122: "Enviar mensagem agora" num grupo — modelo opcional ("Sem modelo" = título e texto livres), título, mensagem,
 * card (opcional, preenche as variáveis do card) e a prévia. Envia por `POST TeamsGroups/send` e fecha com o resultado.
 */
@Component({
  selector: 'app-teams-send-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatIconModule, PmComboComponent, TeamsCardPreviewComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg">
      <header class="wi-dlg__head">
        <mat-icon class="tsd__ico">send</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">Enviar mensagem agora</span>
          <span class="wi-dlg__sub">para <b>{{ data.group.name }}</b></span>
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="wi-dlg__body">
        <div class="tsd__grid">
          <div class="tsd__form">
            <div class="wi-field">
              <span>Modelo</span>
              <app-pm-combo [options]="templateOpts()" [value]="templateId()" (valueChange)="templateId.set($event); touch()"
                            [allowEmpty]="true" [emptyLabel]="noTemplate" [placeholder]="noTemplate" ariaLabel="Modelo" icon="article" />
            </div>
            <label class="wi-field"><span>Título{{ templateId() ? ' (opcional — o modelo já tem)' : '' }}</span>
              <input class="wi-input" [(ngModel)]="title" maxlength="200" (ngModelChange)="touch()" placeholder="Ex.: Aviso do time"></label>
            <label class="wi-field"><span>Mensagem{{ templateId() ? ' (entra no lugar de {message})' : ' *' }}</span>
              <textarea class="wi-textarea" rows="5" [(ngModel)]="message" (ngModelChange)="touch()"
                        placeholder="Aceita **negrito**, _itálico_, [link](https://…) e listas com '- '."></textarea></label>
            <label class="wi-field"><span>Card (opcional)</span>
              <input class="wi-input" [(ngModel)]="card" inputmode="numeric" maxlength="12" (ngModelChange)="touch()" placeholder="Ex.: 78123"></label>
          </div>
          <div class="tsd__preview">
            <span class="wi-sec__title">Prévia</span>
            <app-teams-card-preview [preview]="preview()" [loading]="previewing()" [error]="previewError()" [groupName]="data.group.name" />
          </div>
        </div>
        @if (error()) { <div class="wi-note wi-note--warn"><mat-icon>error_outline</mat-icon><span>{{ error() }}</span></div> }
      </div>

      <footer class="wi-dlg__foot">
        <span class="wi-dlg__spacer"></span>
        <button mat-button mat-dialog-close>Cancelar</button>
        <button mat-flat-button color="primary" type="button" (click)="send()" [disabled]="sending() || !canSend()">
          <mat-icon>send</mat-icon>{{ sending() ? 'Enviando…' : 'Enviar' }}
        </button>
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .tsd__ico { color: #7f85f5; }
    .tsd__grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
    @media (max-width: 760px) { .tsd__grid { grid-template-columns: minmax(0, 1fr); } }
    .tsd__form { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .tsd__preview { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  `]
})
export class TeamsSendDialogComponent {
  readonly data = inject<TeamsSendDialogData>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<TeamsSendDialogComponent, TeamsSendResult>>(MatDialogRef);
  private api = inject(TeamsGroupsService);

  readonly noTemplate = NO_TEMPLATE_LABEL;
  readonly templateId = signal<string | null>(this.data.group.defaultTemplateId != null ? `${this.data.group.defaultTemplateId}` : null);
  readonly templateOpts = computed(() => templateOptions(this.data.templates, { groupId: this.data.group.id, current: this.templateId() }));
  title = '';
  message = '';
  card = this.data.card ?? '';
  private readonly version = signal(0);
  readonly canSend = computed(() => { this.version(); return !!this.templateId() || !!this.message.trim(); });

  readonly sending = signal(false);
  readonly error = signal<string | null>(null);
  readonly preview = signal<TeamsPreview | null>(null);
  readonly previewing = signal(false);
  readonly previewError = signal<string | null>(null);
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private lastKey = '';

  constructor() {
    this.schedulePreview(0);
    inject(DestroyRef).onDestroy(() => { if (this.previewTimer) clearTimeout(this.previewTimer); });
  }

  touch(): void {
    this.error.set(null);
    this.version.update((v) => v + 1);
    this.schedulePreview();
  }

  private request(): TeamsPreviewRequest {
    return {
      templateId: toId(this.templateId()),
      title: this.title.trim() || null,
      message: this.message.trim() || null,
      card: this.card.trim() || null
    };
  }

  private schedulePreview(delay = 450): void {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => this.runPreview(), delay);
  }

  private runPreview(): void {
    const req = this.request();
    const key = previewKey(req);
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (req.templateId == null && !req.title && !req.message) { this.preview.set(null); this.previewError.set(null); return; }
    this.previewing.set(true);
    this.api.preview(req).subscribe({
      next: (p) => { if (key === this.lastKey) { this.preview.set(p); this.previewError.set(null); this.previewing.set(false); } },
      error: (e) => {
        if (key !== this.lastKey) return;
        this.previewError.set(teamsApiError(e, 'Não foi possível montar a prévia.'));
        this.previewing.set(false);
        this.lastKey = '';
      }
    });
  }

  async send(): Promise<void> {
    if (this.sending() || !this.canSend()) return;
    this.sending.set(true);
    this.error.set(null);
    try {
      const req = this.request();
      const res = await firstValueFrom(this.api.send({ groupId: this.data.group.id, templateId: req.templateId, title: req.title, message: req.message, card: req.card }));
      if (res && res.sent === false) { this.error.set('O Teams não aceitou a mensagem. Confira a URL do Workflow do grupo.'); return; }
      this.ref.close(res);
    } catch (e) {
      this.error.set(teamsApiError(e, 'Não foi possível enviar a mensagem.'));
    } finally {
      this.sending.set(false);
    }
  }
}

/** Abre o envio; devolve o resultado (undefined = cancelou). */
export function openTeamsSendDialog(dialog: MatDialog, data: TeamsSendDialogData): Promise<TeamsSendResult | undefined> {
  return firstValueFrom(dialog.open<TeamsSendDialogComponent, TeamsSendDialogData, TeamsSendResult>(
    TeamsSendDialogComponent, workDialogConfig(data, '860px')
  ).afterClosed());
}
