import { Component, DestroyRef, ElementRef, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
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
  TITLE_COLORS, TeamsGroup, TeamsPreview, TeamsPreviewRequest, TeamsTemplate, TeamsVariable, TemplateDraft, groupOptions, insertAtCursor,
  previewKey, teamsApiError, templateDraft, templateDraftError, templateRequest, variableToken
} from '../../../services/teams-groups.logic';
import { TeamsCardPreviewComponent } from './teams-card-preview.component';

export interface TeamsTemplateDialogData {
  /** null = modelo novo. */
  template: TeamsTemplate | null;
  groups: TeamsGroup[];
  /** Só leitura (sem permissão). */
  readOnly?: boolean;
}

/** Campo que recebe a variável clicada. */
type VarTarget = 'title' | 'body' | 'buttonUrl';

/**
 * 0122: modelo de mensagem do Teams — nome, descrição, título (com a cor), texto com as variáveis (clique para inserir
 * onde está o cursor), botão (texto + link), ativo e os grupos ligados. A prévia ao lado é montada pela API
 * (`POST TeamsGroups/preview`, com as variáveis trocadas por exemplos) um instante depois de parar de digitar.
 */
@Component({
  selector: 'app-teams-template-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatIconModule, MatSlideToggleModule, MatTooltipModule, PmComboComponent, TeamsCardPreviewComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg">
      <header class="wi-dlg__head">
        <mat-icon class="ttd__ico">article</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">{{ readOnly ? 'Modelo de mensagem' : editing ? 'Editar modelo' : 'Novo modelo de mensagem' }}</span>
          <span class="wi-dlg__sub">{{ editing ? data.template?.name : 'Mensagem pronta para mandar num grupo do Teams' }}</span>
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="wi-dlg__body">
        @if (readOnly) {
          <div class="wi-note"><mat-icon>lock</mat-icon><span>Só quem criou o modelo (ou um administrador) pode mudá-lo.</span></div>
        }
        <div class="ttd__grid">
          <fieldset class="ttd__form" [disabled]="readOnly">
            <label class="wi-field"><span>Nome *</span>
              <input class="wi-input" [(ngModel)]="draft.name" maxlength="120" placeholder="Ex.: Card pronto para QA" (ngModelChange)="touch(false)"></label>
            <label class="wi-field"><span>Descrição</span>
              <input class="wi-input" [(ngModel)]="draft.description" maxlength="300" placeholder="Quando usar este modelo" (ngModelChange)="touch(false)"></label>

            <div class="ttd__two">
              <label class="wi-field ttd__grow"><span>Título</span>
                <input #titleBox class="wi-input" [(ngModel)]="draft.title" maxlength="200" (focus)="target = 'title'" (ngModelChange)="touch()"
                       placeholder="Ex.: Card {card} pronto para QA"></label>
              <label class="wi-field"><span>Cor do título</span>
                <select class="wi-select" [(ngModel)]="draft.titleColor" (ngModelChange)="touch()" aria-label="Cor do título">
                  @for (c of colors; track c.value) { <option [value]="c.value">{{ c.label }}</option> }
                </select></label>
            </div>

            <label class="wi-field"><span>Texto da mensagem</span>
              <textarea #bodyBox class="wi-textarea ttd__body" rows="6" [(ngModel)]="draft.body" (focus)="target = 'body'" (ngModelChange)="touch()"
                        placeholder="Aceita **negrito**, _itálico_, [link](https://…) e listas com '- '."></textarea></label>

            @if (variables().length) {
              <div class="ttd__vars">
                <span class="ttd__vars-head">Variáveis <small class="wi-muted">— clique para inserir {{ target === 'title' ? 'no título' : target === 'buttonUrl' ? 'no link do botão' : 'no texto' }}</small></span>
                <div class="ttd__vars-list">
                  @for (v of variables(); track v.key) {
                    <button type="button" class="ttd__var" [disabled]="readOnly" (mousedown)="$event.preventDefault()" (click)="insert(v)"
                            [matTooltip]="v.description || ''">{{ token(v.key) }}</button>
                  }
                </div>
              </div>
            }

            <div class="ttd__two">
              <label class="wi-field"><span>Texto do botão</span>
                <input class="wi-input" [(ngModel)]="draft.buttonText" maxlength="60" placeholder="Ex.: Abrir o card" (ngModelChange)="touch()"></label>
              <label class="wi-field ttd__grow"><span>Link do botão</span>
                <input #urlBox class="wi-input" [(ngModel)]="draft.buttonUrl" maxlength="500" (focus)="target = 'buttonUrl'" (ngModelChange)="touch()"
                       placeholder="https://… ou {cardUrl}"></label>
            </div>

            <div class="wi-field">
              <span>Grupos que usam este modelo</span>
              <app-pm-combo [multiple]="true" [options]="groupOpts()" [values]="draft.groupIds" (valuesChange)="draft.groupIds = $event; touch(false)"
                            [disabled]="readOnly" placeholder="Nenhum (vale para todos os grupos)" ariaLabel="Grupos ligados" />
              <small class="wi-muted">Sem grupo, o modelo aparece para qualquer grupo.</small>
            </div>

            <mat-slide-toggle [(ngModel)]="draft.active" (ngModelChange)="touch(false)" [disabled]="readOnly">Ativo</mat-slide-toggle>
          </fieldset>

          <div class="ttd__preview">
            <span class="wi-sec__title">Prévia</span>
            <app-teams-card-preview [preview]="preview()" [loading]="previewing()" [error]="previewError()" />
            <small class="wi-muted">As variáveis aparecem com valores de exemplo.</small>
          </div>
        </div>

        @if (error()) { <div class="wi-note wi-note--warn"><mat-icon>error_outline</mat-icon><span>{{ error() }}</span></div> }
      </div>

      <footer class="wi-dlg__foot">
        <span class="wi-dlg__spacer"></span>
        @if (readOnly) {
          <button mat-flat-button color="primary" mat-dialog-close>Fechar</button>
        } @else {
          <button mat-button mat-dialog-close>Cancelar</button>
          <button mat-flat-button color="primary" type="button" (click)="save()" [disabled]="saving()">
            <mat-icon>save</mat-icon>{{ saving() ? 'Salvando…' : 'Salvar' }}
          </button>
        }
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .ttd__ico { color: #7f85f5; }
    .ttd__grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 16px; align-items: start; }
    @media (max-width: 860px) { .ttd__grid { grid-template-columns: minmax(0, 1fr); } }
    .ttd__form { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
    .ttd__two { display: flex; flex-wrap: wrap; gap: 10px; }
    .ttd__two > .wi-field { flex: 1 1 140px; }
    .ttd__two > .ttd__grow { flex: 3 1 220px; }
    .ttd__body { min-height: 120px; }
    .ttd__vars { display: flex; flex-direction: column; gap: 4px; }
    .ttd__vars-head { font-size: 11.5px; color: var(--cc-text-2); }
    .ttd__vars-list { display: flex; flex-wrap: wrap; gap: 4px; }
    .ttd__var { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; padding: 2px 8px; border-radius: 999px; cursor: pointer;
      border: 1px solid color-mix(in srgb, #7f85f5 40%, transparent); background: color-mix(in srgb, #7f85f5 10%, transparent); color: var(--cc-text-1); }
    .ttd__var:hover:not(:disabled) { background: color-mix(in srgb, #7f85f5 22%, transparent); }
    .ttd__var:disabled { opacity: .5; cursor: default; }
    .ttd__preview { position: sticky; top: 0; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  `]
})
export class TeamsTemplateDialogComponent {
  readonly data = inject<TeamsTemplateDialogData>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<TeamsTemplateDialogComponent, TeamsTemplate>>(MatDialogRef);
  private api = inject(TeamsGroupsService);

  private readonly titleBox = viewChild<ElementRef<HTMLInputElement>>('titleBox');
  private readonly bodyBox = viewChild<ElementRef<HTMLTextAreaElement>>('bodyBox');
  private readonly urlBox = viewChild<ElementRef<HTMLInputElement>>('urlBox');

  readonly editing = !!this.data.template;
  readonly readOnly = !!this.data.readOnly || (!!this.data.template && !this.data.template.canEdit);
  readonly colors = TITLE_COLORS;
  readonly token = variableToken;
  draft: TemplateDraft = templateDraft(this.data.template);
  target: VarTarget = 'body';

  readonly variables = signal<TeamsVariable[]>([]);
  readonly groupOpts = computed(() => groupOptions(this.data.groups, { includeUnavailable: true }));
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  readonly preview = signal<TeamsPreview | null>(null);
  readonly previewing = signal(false);
  readonly previewError = signal<string | null>(null);
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private lastKey = '';

  constructor() {
    this.api.variables().subscribe({ next: (v) => this.variables.set(v ?? []), error: () => this.variables.set([]) });
    this.schedulePreview(0);
    inject(DestroyRef).onDestroy(() => { if (this.previewTimer) clearTimeout(this.previewTimer); });
  }

  /** Mudou algo: limpa o erro e (se mexe no cartão) refaz a prévia. */
  touch(affectsPreview = true): void {
    this.error.set(null);
    if (affectsPreview) this.schedulePreview();
  }

  /** Insere a variável onde está o cursor do campo em foco (título, texto ou link do botão). */
  insert(v: TeamsVariable): void {
    if (this.readOnly) return;
    const box = (this.target === 'title' ? this.titleBox() : this.target === 'buttonUrl' ? this.urlBox() : this.bodyBox())?.nativeElement;
    const current = this.draft[this.target];
    const r = insertAtCursor(current, variableToken(v.key), box?.selectionStart, box?.selectionEnd);
    this.draft[this.target] = r.text;
    this.touch();
    if (box) {
      box.value = r.text;
      box.focus();
      box.setSelectionRange(r.caret, r.caret);
    }
  }

  private previewRequest(): TeamsPreviewRequest {
    return {
      title: this.draft.title || null,
      body: this.draft.body || null,
      buttonText: this.draft.buttonText || null,
      buttonUrl: this.draft.buttonUrl || null,
      titleColor: this.draft.titleColor || null
    };
  }

  private schedulePreview(delay = 450): void {
    if (this.previewTimer) clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => this.runPreview(), delay);
  }

  private runPreview(): void {
    const req = this.previewRequest();
    const key = previewKey(req);
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (!req.title && !req.body && !req.buttonText) { this.preview.set(null); this.previewError.set(null); return; }
    this.previewing.set(true);
    this.api.preview(req).subscribe({
      next: (p) => {
        if (key !== this.lastKey) return;
        this.preview.set(p);
        this.previewError.set(null);
        this.previewing.set(false);
      },
      error: (e) => {
        if (key !== this.lastKey) return;
        this.previewError.set(teamsApiError(e, 'Não foi possível montar a prévia.'));
        this.previewing.set(false);
        this.lastKey = '';
      }
    });
  }

  async save(): Promise<void> {
    if (this.saving() || this.readOnly) return;
    const problem = templateDraftError(this.draft);
    if (problem) { this.error.set(problem); return; }
    this.saving.set(true);
    this.error.set(null);
    try {
      const req = templateRequest(this.draft);
      const id = this.data.template?.id;
      const saved = id != null
        ? await firstValueFrom(this.api.updateTemplate(id, req))
        : await firstValueFrom(this.api.createTemplate(req));
      this.ref.close(saved);
    } catch (e) {
      this.error.set(teamsApiError(e, 'Não foi possível salvar o modelo.'));
    } finally {
      this.saving.set(false);
    }
  }
}

/** Abre o modelo; devolve o modelo salvo (undefined = cancelou/só leitura). */
export function openTeamsTemplateDialog(dialog: MatDialog, data: TeamsTemplateDialogData): Promise<TeamsTemplate | undefined> {
  return firstValueFrom(dialog.open<TeamsTemplateDialogComponent, TeamsTemplateDialogData, TeamsTemplate>(
    TeamsTemplateDialogComponent, workDialogConfig(data, '980px')
  ).afterClosed());
}
