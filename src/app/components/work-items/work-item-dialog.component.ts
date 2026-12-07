import { Component, DestroyRef, ViewEncapsulation, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PlanMarkdownPipe } from '../execution-plan/plan-markdown.pipe';
import { CodeRefHostDirective } from '../code-ref/code-ref-host.directive';
import { WorkItemsService } from '../../services/work-items.service';
import { WsService } from '../../services/ws.service';
import { WiTypeIconComponent } from './wi-type-icon.component';
import {
  TASK_ACTION_LABELS,
  WorkItem,
  WorkItemCatalog,
  WorkItemType,
  WorkTask,
  WorkTaskAction,
  canCancel,
  canExecute,
  canUndo,
  DeliverableGroupKey,
  deliverablesOf,
  deliverableUrls,
  executorLabel,
  groupDeliverables,
  prStatusLabel,
  pullRequestLinks,
  formatWorkNumber,
  isItemBusy,
  itemProgress,
  itemLook,
  kindInfo,
  linkIcon,
  originIcon,
  originLabel,
  taskStatusLook,
  userTaskActions,
  workTaskLook,
  SCHEDULE_COLOR,
  RECURRING_COLOR,
  awaitsSchedule,
  formatSchedule
} from './work-item.model';
import { WorkItemActionsService } from './work-item-actions.service';
import { WorkTaskControlsComponent } from './work-task-controls.component';
import { listenWorkItems } from './work-items-live';
import { WORK_DIALOG_STYLES } from './work-dialog.styles';
import { WorkItemFilesComponent } from './work-item-files.component';
import { WorkItemFilesStore } from './work-item-files.store';
import { WorkDeliverablesComponent } from './work-deliverables.component';
import { analysisBrief, analysisDeliverables, isAnalysisItem, pickAnalysisFile } from './analysis-overview';
import { hasRichOverview, itemDocuments, parseItemBrief, titleSeverity } from './item-overview';
import { WorkItemOverviewComponent } from './work-item-overview.component';

/** Resumo da Visão geral: as entregas que não são PR, por grupo. */
const SUMMARY_WORDS: Record<DeliverableGroupKey, [string, string]> = {
  prs: ['texto de PR', 'textos de PR'],
  code: ['branch/código', 'branches/código'],
  tickets: ['chamado', 'chamados'],
  card: ['registro no card', 'registros no card'],
  other: ['outra entrega', 'outras entregas']
};

/** 0091: `deliverables` = aba Entregas (o que o item e as sub-tarefas geraram). */
export type WorkItemDialogTab = 'overview' | 'tasks' | 'deliverables' | 'files' | 'history';

export interface WorkItemDialogData {
  card: string;
  number: number;
  /** Tipo do card (padrão dos itens criados a partir deste). */
  cardType?: WorkItemType;
  /** Item já carregado (mostra na hora; o modal busca o detalhe com o histórico e acompanha ao vivo). */
  item?: WorkItem | null;
  catalog?: WorkItemCatalog | null;
  tab?: WorkItemDialogTab;
  /** 0094: aberto pela aba "Relatado" — somente leitura (sem ações do item). */
  readOnly?: boolean;
}

/**
 * 0085: modal do item de trabalho — cabeçalho (tipo/#/título/status/origem/quem criou), abas Visão geral · Sub-tarefas ·
 * Entregas (0091: o que o item gerou, agrupado, com o `#n` da sub-tarefa) · Arquivos (rodada 5: só os do item, ao vivo) · Histórico e as ações (Executar, Editar ou "Criar novo a partir deste", Cancelar, Desfazer). Atualiza ao vivo pelo
 * evento `workItemsUpdated`. Abrir com `workDialogConfig(data, '860px')`.
 */
@Component({
  selector: 'app-work-item-dialog',
  standalone: true,
  imports: [DatePipe, MatDialogModule, MatButtonModule, MatIconModule, MatTooltipModule, PlanMarkdownPipe, CodeRefHostDirective, WiTypeIconComponent, WorkItemFilesComponent, WorkDeliverablesComponent, WorkItemOverviewComponent,
    WorkTaskControlsComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <!-- 0087: links de código (ref:) e de itens da engenharia reversa/Base Solvace abrem o popover aqui também -->
    <div class="wi-dlg" [appCodeRefHost]="data.card">
      <header class="wi-dlg__head">
        <app-wi-type-icon class="wi-type wid__type" [type]="item()?.type" [catalog]="data.catalog" [size]="20" />
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title"><span class="wi-num">{{ num(data.number) }}</span> {{ titled().title || 'Item de trabalho' }}</span>
          @if (item(); as it) {
            <span class="wi-dlg__sub">
              @if (titled().severity; as sev) {
                <!-- Card 78161: gravidade marcada no título ([Crítica], [Alta]...) vira selo colorido -->
                <span class="wid__sev wid__sev--{{ sev.severity }}" matTooltip="Gravidade"><mat-icon>{{ sev.severity === 'low' ? 'info' : 'priority_high' }}</mat-icon>{{ sev.label }}</span>
              }
              <span class="wi-status" [style.color]="look().color"><mat-icon [class.wi-spin]="look().spin" [class.cime-bob]="look().bob">{{ look().icon }}</mat-icon>{{ look().label }}</span>
              <span class="wi-chip"><mat-icon>{{ originIco(it.origin) }}</mat-icon>{{ origin(it.origin) }}</span>
              <span>por {{ it.createdByName || 'PRMake' }} em {{ it.createdAt | date:'dd/MM/yy HH:mm' }}</span>
              @if (progress().total) { <span>{{ progress().done }}/{{ progress().total }} sub-tarefas</span> }
            </span>
          }
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>
      <nav class="wi-tabs" role="tablist">
        <button class="wi-tab" role="tab" [class.wi-tab--on]="tab() === 'overview'" (click)="tab.set('overview')">Visão geral</button>
        <button class="wi-tab" role="tab" [class.wi-tab--on]="tab() === 'tasks'" (click)="tab.set('tasks')">Sub-tarefas<small>{{ item()?.tasks?.length ?? '' }}</small></button>
        <button class="wi-tab" role="tab" [class.wi-tab--on]="tab() === 'deliverables'" (click)="tab.set('deliverables')">Entregas<small>{{ deliverablesCount() || '' }}</small></button>
        <button class="wi-tab" role="tab" [class.wi-tab--on]="tab() === 'files'" (click)="tab.set('files')">Arquivos<small>{{ files.count() || '' }}</small></button>
        <button class="wi-tab" role="tab" [class.wi-tab--on]="tab() === 'history'" (click)="tab.set('history')">Histórico<small>{{ item()?.logs?.length || '' }}</small></button>
      </nav>
      <div class="wi-dlg__body">
        @if (error()) { <p class="wi-err">{{ error() }}</p> }
        @if (item(); as it) {
          @switch (tab()) {
            @case ('overview') {
              @if (busyItem()) {
                <div class="wi-note"><mat-icon class="wi-spin">autorenew</mat-icon><span>{{ it.activity || (it.status === 'queued' ? 'Na fila do executor…' : it.status === 'reverting' ? 'Desfazendo…' : 'Executando…') }}</span></div>
              }
              @if (it.cancelReason) {
                <div class="wi-note wi-note--warn"><mat-icon>info</mat-icon><span>Cancelado: {{ it.cancelReason }}</span></div>
              }
              @if (analysis()) {
                <!-- Card 78262: item de análise — o que vai ser feito, o entregável e a própria análise na tela -->
                <section class="wi-sec">
                  <h4 class="wi-sec__title">O que vai ser feito</h4>
                  @if (it.description) { <div class="wi-md" [innerHTML]="it.description | planMarkdown:'card'"></div> }
                  @else { <p class="wid__brief">{{ brief() }}</p> }
                </section>
                <section class="wi-sec">
                  <h4 class="wi-sec__title">Entregável</h4>
                  <ul class="wid__dlv">
                    @for (d of analysisDeliverables(); track d.title) {
                      <li class="wid__dlv-item" [class.wid__dlv-item--done]="d.done">
                        <mat-icon class="wid__dlv-ico">{{ d.done ? 'check_circle' : d.icon }}</mat-icon>
                        <span class="wid__dlv-main"><b>{{ d.title }}</b><span class="wi-muted">{{ d.detail }}</span></span>
                        <span class="wid__dlv-st">{{ d.done ? 'Entregue' : 'A fazer' }}</span>
                      </li>
                    }
                  </ul>
                </section>
                @if (analysisFile()) {
                  <section class="wi-sec wid__analysis" aria-label="Análise">
                    <h4 class="wi-sec__title">Análise
                      <small class="wi-muted">{{ analysisFile()!.name }}</small>
                    </h4>
                    @if (analysisText(); as text) {
                      <div class="wi-md wid__analysis-body" [innerHTML]="text | planMarkdown:'card'"></div>
                    } @else if (analysisError()) {
                      <p class="wi-muted wid__p"><mat-icon>error_outline</mat-icon>{{ analysisError() }}</p>
                    } @else {
                      <p class="wi-muted wid__p"><mat-icon class="wi-spin">autorenew</mat-icon>Carregando a análise…</p>
                    }
                  </section>
                } @else if (it.status === 'completed') {
                  <p class="wi-muted wid__p"><mat-icon>info</mat-icon>A análise está na Timeline do card.</p>
                }
              } @else if (rich()) {
                <!-- Card 78161: para que serve, etapas com o resultado, o documento do item na tela e a ficha do pedido -->
                <app-work-item-overview [item]="it" [files]="files.files()" [brief]="itemBrief()" (openTask)="openTaskNumber($event)" (saved)="files.load()" />
              } @else {
                <section class="wi-sec">
                  <h4 class="wi-sec__title">Descrição</h4>
                  @if (it.description) { <div class="wi-md" [innerHTML]="it.description | planMarkdown:'card'"></div> }
                  @else { <p class="wi-muted wid__p">Sem descrição.</p> }
                </section>
              }
              @if (files.count() && rich() && !analysis()) {
                <!-- Card 78161: os documentos já estão na tela acima — a lista completa fica recolhida -->
                <details class="wi-sec wid__files">
                  <summary class="wi-sec__title">Arquivos do item <small class="wi-muted">{{ files.count() }}</small></summary>
                  <app-work-item-files [store]="files" [card]="data.card" [compact]="true" [allowUpload]="false" />
                </details>
              } @else if (files.count()) {
                <!-- 0087: o que ajuda a entender o item (análise, mocks, scripts, chamado, imagens) à vista na visão geral -->
                <section class="wi-sec">
                  <h4 class="wi-sec__title">Arquivos do item <small class="wi-muted">{{ files.count() }}</small></h4>
                  <app-work-item-files [store]="files" [card]="data.card" [compact]="true" [allowUpload]="false" />
                </section>
              }
              @if (deliverables().length) {
                <!-- 0091: resumo do que o item gerou (PRs com o estado) — o detalhe fica na aba Entregas -->
                <section class="wi-sec">
                  <h4 class="wi-sec__title">Entregas <small class="wi-muted">{{ deliverables().length }}</small></h4>
                  <div class="wid__gen">
                    @for (p of prs(); track p.url) {
                      <a class="wid__pr" [class.wid__pr--reverted]="p.reverted" [href]="p.url" target="_blank" rel="noopener" [matTooltip]="p.deliverable?.title || p.url">
                        <mat-icon>merge</mat-icon><span class="wid__pr-title">{{ p.title }}</span>
                        @if (p.status) { <span class="wid__pr-st wid__pr-st--{{ p.status }}">{{ prLabel(p.status) }}</span> }
                      </a>
                    }
                    @if (otherSummary(); as o) { <span class="wi-muted wid__gen-more">{{ o }}</span> }
                    <button class="wid__linkbtn" (click)="tab.set('deliverables')">Ver todas as entregas<mat-icon>chevron_right</mat-icon></button>
                  </div>
                </section>
              }
              @if (otherLinks().length) {
                <section class="wi-sec">
                  <h4 class="wi-sec__title">Links</h4>
                  <div class="wi-links">
                    @for (l of otherLinks(); track $index) {
                      @if (l.url) { <a class="wi-link" [href]="l.url" target="_blank" rel="noopener"><mat-icon>{{ linkIco(l.kind) }}</mat-icon>{{ l.title || l.url }}</a> }
                      @else { <span class="wi-link wi-muted"><mat-icon>{{ linkIco(l.kind) }}</mat-icon>{{ l.title }}</span> }
                    }
                  </div>
                </section>
              }
              <section class="wi-sec">
                <h4 class="wi-sec__title">Ligações</h4>
                <div class="wid__facts">
                  <span class="wi-chip"><mat-icon>style</mat-icon>Card {{ it.cardNumber }}</span>
                  @if (it.planId) {
                    <button class="wi-chip wid__btnchip" (click)="openPlan()" matTooltip="Abrir a aba Plano da Bancada"><mat-icon>account_tree</mat-icon>Plano {{ it.planPhase === 'analysis' ? 'de análise' : 'de correção' }}</button>
                  }
                  @if (it.templateKey) { <span class="wi-chip"><mat-icon>content_copy</mat-icon>Modelo {{ it.templateKey }}</span> }
                  @if (it.scheduledAt && !it.recurrence?.active) {
                    <span class="wi-chip wid__sched" [matTooltip]="'Agendado por ' + (it.scheduledBy || 'uma pessoa') + ' — começa sozinho no horário'"><mat-icon>alarm</mat-icon>Agendado · {{ fmtSchedule(it.scheduledAt) }}</span>
                  } @else if (it.parked) {
                    <span class="wi-chip wid__sched" [matTooltip]="'Em espera por ' + (it.scheduledBy || 'uma pessoa') + ' — só roda quando alguém executar'"><mat-icon>alarm</mat-icon>Em espera · sem data</span>
                  } @else if (it.nextScheduledAt) {
                    <span class="wi-chip wid__sched"><mat-icon>alarm</mat-icon>Sub-tarefa agendada · {{ fmtSchedule(it.nextScheduledAt) }}</span>
                  }
                  @if (it.recurrence; as rec) {
                    <button class="wi-chip wid__btnchip wid__rec" (click)="openRuns()" matTooltip="Ver o histórico de execuções">
                      <mat-icon>repeat</mat-icon>{{ rec.active ? rec.label : 'Recorrência encerrada' }} · {{ rec.runs }} {{ rec.runs === 1 ? 'execução' : 'execuções' }}
                    </button>
                  }
                  @if (it.startedAt) { <span class="wi-muted">Início {{ it.startedAt | date:'dd/MM/yy HH:mm' }}</span> }
                  @if (it.completedAt) { <span class="wi-muted">Fim {{ it.completedAt | date:'dd/MM/yy HH:mm' }}</span> }
                </div>
              </section>
              @if (!it.editable && it.status !== 'cancelled' && it.status !== 'reverted') {
                <p class="wi-muted wid__p"><mat-icon class="wid__lock">lock</mat-icon>Já iniciado — para mudar, crie um novo a partir deste.</p>
              }
            }
            @case ('tasks') {
              @if (!it.tasks.length) { <p class="wi-muted wid__p">Sem sub-tarefas.</p> }
              <ol class="wid__tasks">
                @for (t of it.tasks; track t.id) {
                  <li class="wid__task">
                    <mat-icon class="wid__st" [style.color]="taskLook(t).color" [class.wi-spin]="taskLook(t).spin" [matTooltip]="taskLook(t).label">{{ taskLook(t).icon }}</mat-icon>
                    <button class="wid__task-main" (click)="openTask(t)">
                      <span class="wi-num">{{ num(t.number) }}</span>
                      <mat-icon class="wid__kind" [matTooltip]="kind(t).label">{{ kind(t).icon }}</mat-icon>
                      <span class="wid__task-title">{{ t.title }}</span>
                    </button>
                    <span class="wi-chip">{{ executor(t.executor, t.kind) }}</span>
                    @for (a of quick(t); track a) {
                      <button mat-icon-button class="wid__qa" [disabled]="busyTask() === t.number" (click)="taskAct(t, a)" [matTooltip]="actionLook(a).label" [attr.aria-label]="actionLook(a).label"><mat-icon>{{ actionLook(a).icon }}</mat-icon></button>
                    }
                    <!-- Card 78680: mover / pausar / cancelar só esta -->
                    <app-work-task-controls [item]="it" [task]="t" [readOnly]="!!data.readOnly" (changed)="item.set($event)" />
                    @if (t.description) {
                      <!-- 0087: o que será feito, com o código (caminho:linhas → popover) e as regras da Base Solvace -->
                      <details class="wid__task-desc">
                        <summary>O que será feito</summary>
                        <div class="wi-md" [innerHTML]="t.description | planMarkdown:'card'"></div>
                      </details>
                    }
                  </li>
                }
              </ol>
            }
            @case ('deliverables') {
              @if (!deliverables().length && !files.count()) {
                <p class="wi-muted wid__p">Este item ainda não gerou nada.</p>
              } @else {
                <app-work-deliverables [deliverables]="deliverables()" [card]="data.card" [itemNumber]="data.number" [showTask]="true" [grouped]="true" (openTask)="openTaskNumber($event)" (saved)="files.load()" />
                @if (files.count()) {
                  <section class="wi-sec">
                    <h5 class="wid__group-title"><mat-icon>folder_open</mat-icon>Arquivos<small>{{ files.count() }}</small></h5>
                    <app-work-item-files [store]="files" [card]="data.card" [compact]="true" [allowUpload]="false" />
                  </section>
                }
              }
            }
            @case ('files') {
              <app-work-item-files [store]="files" [card]="data.card" />
            }
            @case ('history') {
              @if (!(it.logs?.length)) { <p class="wi-muted wid__p">Sem registros ainda.</p> }
              <ul class="wid__logs">
                @for (l of logs(); track l.id) {
                  <li>
                    <span class="wid__log-at">{{ l.at | date:'dd/MM HH:mm' }}</span>
                    <span class="wid__log-body">
                      @if (l.taskNumber) { <span class="wi-num">{{ num(l.taskNumber) }}</span> }
                      <span [innerHTML]="l.text | planMarkdown"></span>
                      <small class="wi-muted">{{ l.actor }}@if (l.kind && l.kind !== 'info') { · {{ l.kind }} }</small>
                    </span>
                  </li>
                }
              </ul>
            }
          }
        } @else if (!error()) {
          <p class="wi-muted">Carregando…</p>
        }
      </div>
      @if (item(); as it) {
        @if (!data.readOnly) {
          <footer class="wi-dlg__foot">
            @if (canUndoIt()) { <button mat-button (click)="undo()" [disabled]="acting()"><mat-icon>undo</mat-icon>Desfazer</button> }
            @if (canCancelIt()) { <button mat-button (click)="cancel()" [disabled]="acting()"><mat-icon>stop_circle</mat-icon>Cancelar…</button> }
            <span class="wi-dlg__spacer"></span>
            @if (it.recurrence) {
              <button mat-stroked-button (click)="openRuns()" [disabled]="acting()"><mat-icon class="wid__rec-ico">history</mat-icon>Histórico de execuções</button>
            }
            @if (canSchedule()) {
              <button mat-stroked-button (click)="schedule()" [disabled]="acting()"><mat-icon class="wid__sched-ico">alarm</mat-icon>{{ scheduled() ? 'Agendamento…' : 'Agendar…' }}</button>
            }
            @if (it.editable) {
              <button mat-stroked-button (click)="edit()" [disabled]="acting()"><mat-icon>edit</mat-icon>Editar</button>
            } @else {
              <button mat-stroked-button (click)="duplicate()" [disabled]="acting()" matTooltip="O item já foi iniciado: crie um novo a partir dele"><mat-icon>content_copy</mat-icon>Criar novo a partir deste</button>
            }
            @if (busyItem()) {
              <button mat-flat-button disabled><mat-icon class="wi-spin">autorenew</mat-icon>{{ it.status === 'queued' ? 'Na fila' : 'Executando' }}</button>
            } @else {
              <button mat-flat-button color="primary" (click)="execute()" [disabled]="!canRun() || acting()"><mat-icon>play_arrow</mat-icon>{{ scheduled() || item()?.nextScheduledAt ? 'Executar agora' : 'Executar' }}</button>
            }
          </footer>
        }
      }
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .wid__sched { color: ${SCHEDULE_COLOR}; border-color: color-mix(in srgb, ${SCHEDULE_COLOR} 55%, transparent); }
    .wid__sched-ico { color: ${SCHEDULE_COLOR}; }
    .wid__rec { color: ${RECURRING_COLOR}; border-color: color-mix(in srgb, ${RECURRING_COLOR} 55%, transparent); }
    .wid__rec-ico { color: ${RECURRING_COLOR}; }
    .wid__type { width: 20px; height: 20px; }
    .wid__sev { --c: #8b949e; display: inline-flex; align-items: center; gap: 2px; padding: 0 8px 0 4px; border-radius: 999px; font-size: 11px; font-weight: 700;
      line-height: 18px; color: color-mix(in srgb, var(--c) 85%, var(--mat-sys-on-surface)); background: color-mix(in srgb, var(--c) 16%, transparent);
      border: 1px solid color-mix(in srgb, var(--c) 45%, transparent); }
    .wid__sev mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .wid__sev--critical { --c: #f85149; }
    .wid__sev--high { --c: #db6d28; }
    .wid__sev--medium { --c: #d29922; }
    .wid__sev--low { --c: #58a6ff; }
    .wid__brief { margin: 0; font-size: 13px; line-height: 1.5; }
    .wid__dlv { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .wid__dlv-item { display: flex; align-items: flex-start; gap: 10px; padding: 8px 10px; border-radius: 8px;
      border: 1px solid var(--cc-surface-border, rgba(255,255,255,.08)); font-size: 12.5px; line-height: 1.4; }
    .wid__dlv-ico { font-size: 18px; width: 18px; height: 18px; flex: none; color: var(--cc-text-3); }
    .wid__dlv-item--done .wid__dlv-ico { color: #3fb950; }
    .wid__dlv-main { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
    .wid__dlv-st { flex: none; font-size: 11px; color: var(--cc-text-3); }
    .wid__dlv-item--done .wid__dlv-st { color: #3fb950; }
    .wid__analysis-body { padding: 12px 14px; border-radius: 10px; background: var(--surface-input, #1a1f28);
      border: 1px solid var(--cc-surface-border, rgba(255,255,255,.08)); overflow-x: auto; }
    .wid__analysis .wi-sec__title small { font-weight: 400; margin-left: 6px; }
    .wid__files > summary { cursor: pointer; width: fit-content; }
    .wid__files[open] > summary { margin-bottom: 6px; }
    .wid__p { margin: 0; display: flex; align-items: center; gap: 6px; font-size: 12.5px; }
    .wid__lock { font-size: 15px; width: 15px; height: 15px; }
    .wid__facts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 12px; }
    .wid__btnchip { background: transparent; cursor: pointer; font: inherit; font-size: 11px; }
    .wid__btnchip:hover { border-color: var(--mat-sys-primary); color: var(--mat-sys-on-surface); }
    .wid__tasks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
    .wid__task { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 8px; }
    .wid__task-desc { flex: 1 0 100%; padding: 0 0 4px 30px; font-size: 12.5px; }
    .wid__task-desc summary { cursor: pointer; color: var(--mat-sys-primary); font-size: 12px; width: fit-content; }
    .wid__task-desc[open] summary { margin-bottom: 4px; }
    .wid__task:hover { background: rgba(255,255,255,.04); }
    .wid__st { font-size: 17px; width: 17px; height: 17px; flex: none; }
    .wid__task-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; background: none; border: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 2px 0; }
    .wid__task-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wid__task-main:hover .wid__task-title { text-decoration: underline; }
    .wid__kind { font-size: 16px; width: 16px; height: 16px; color: var(--cc-text-3); flex: none; }
    .wid__qa.mat-mdc-icon-button { width: 28px; height: 28px; padding: 2px; }
    .wid__qa mat-icon { font-size: 17px; width: 17px; height: 17px; }
    .wid__gen { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
    .wid__pr { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-width: 0; padding: 2px 6px 2px 8px; border-radius: 999px; font-size: 12px;
      text-decoration: none; color: var(--mat-sys-primary); border: 1px solid var(--cc-surface-border-strong, rgba(127,127,127,.3)); }
    .wid__pr:hover { border-color: var(--mat-sys-primary); }
    .wid__pr mat-icon { font-size: 14px; width: 14px; height: 14px; flex: none; }
    .wid__pr-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wid__pr--reverted { opacity: .6; }
    .wid__pr--reverted .wid__pr-title { text-decoration: line-through; }
    .wid__pr-st { --c: #8b949e; flex: none; padding: 0 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700; line-height: 16px;
      color: color-mix(in srgb, var(--c) 80%, var(--mat-sys-on-surface)); background: color-mix(in srgb, var(--c) 15%, transparent);
      border: 1px solid color-mix(in srgb, var(--c) 40%, transparent); }
    .wid__pr-st--open { --c: #2ea043; }
    .wid__pr-st--merged { --c: #a371f7; }
    .wid__pr-st--closed { --c: #e5534b; }
    .wid__gen-more { font-size: 12px; }
    .wid__linkbtn { display: inline-flex; align-items: center; gap: 0; background: none; border: 0; padding: 0; font: inherit; font-size: 12px; color: var(--mat-sys-primary); cursor: pointer; }
    .wid__linkbtn:hover { text-decoration: underline; }
    .wid__linkbtn mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .wid__group-title { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; font-weight: 600; color: var(--cc-text-2); }
    .wid__group-title mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .wid__group-title small { color: var(--cc-text-3); font-weight: 400; }
    .wid__logs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .wid__logs li { display: flex; gap: 10px; font-size: 12.5px; }
    .wid__log-at { flex: none; width: 76px; color: var(--cc-text-3); font-variant-numeric: tabular-nums; }
    .wid__log-body { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .wid__log-body p { display: inline; margin: 0; }
    .wid__log-body small { display: block; }
  `]
})
export class WorkItemDialogComponent {
  readonly data = inject<WorkItemDialogData>(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef<WorkItemDialogComponent>);
  private api = inject(WorkItemsService);
  private actions = inject(WorkItemActionsService);

  readonly item = signal<WorkItem | null>(this.data.item ?? null);
  readonly catalog = signal<WorkItemCatalog | null>(this.data.catalog ?? null);
  readonly tab = signal<WorkItemDialogTab>(this.data.tab ?? 'overview');
  readonly error = signal<string | null>(null);
  readonly acting = signal(false);
  readonly busyTask = signal<number | null>(null);
  /** Rodada 5: arquivos do item (contagem na aba, lista ao vivo). */
  readonly files = new WorkItemFilesStore();

  readonly look = computed(() => itemLook(this.item()));
  readonly progress = computed(() => { const it = this.item(); return it ? itemProgress(it) : { done: 0, total: 0, pct: 0 }; });
  readonly busyItem = computed(() => { const it = this.item(); return !!it && isItemBusy(it); });
  readonly canRun = computed(() => { const it = this.item(); return !!it && canExecute(it); });
  readonly canCancelIt = computed(() => { const it = this.item(); return !!it && canCancel(it); });
  readonly canUndoIt = computed(() => { const it = this.item(); return !!it && canUndo(it); });
  /** 0091: entregas do item e das sub-tarefas (vêm no GET do item; a lista leve não traz). */
  readonly deliverables = computed(() => deliverablesOf(this.item()));
  /** Aba Entregas: entregas + arquivos do item. */
  readonly deliverablesCount = computed(() => this.deliverables().length + this.files.count());
  /** PRs das entregas (com o estado) para o resumo da Visão geral. */
  readonly prs = computed(() => pullRequestLinks({ deliverables: this.deliverables(), links: [], tasks: [] }));
  /** O resto das entregas em uma linha ("1 chamado · 2 registros no card"). */
  readonly otherSummary = computed(() => {
    const prUrls = new Set(this.prs().map((p) => p.url));
    const rest = this.deliverables().filter((d) => !(d.kind === 'pr' && prUrls.has((d.url ?? '').trim())));
    return groupDeliverables(rest).map((g) => {
      const [one, many] = SUMMARY_WORDS[g.key];
      return `${g.items.length} ${g.items.length === 1 ? one : many}`;
    }).join(' · ');
  });
  /** Links antigos do item que não viraram entrega (mesma URL não repete). */
  readonly otherLinks = computed(() => {
    const it = this.item();
    const urls = deliverableUrls(this.deliverables());
    return (it?.links ?? []).filter((l) => !l.url || !urls.has(l.url.trim()));
  });
  /** Card 78262: item de análise — Visão geral com o que vai ser feito, o entregável e a análise na tela. */
  readonly analysis = computed(() => isAnalysisItem(this.item()));
  private readonly us = computed(() => this.data.cardType === 'user-story' || /\bUS\b|hist[oó]ria/i.test(this.item()?.title ?? ''));
  readonly brief = computed(() => analysisBrief(this.us()));
  readonly analysisFile = computed(() => (this.analysis() ? pickAnalysisFile(this.files.files()) : null));
  readonly analysisDeliverables = computed(() => {
    const it = this.item();
    return it ? analysisDeliverables(it, this.us(), !!this.analysisFile()) : [];
  });
  readonly analysisText = signal<string | null>(null);
  readonly analysisError = signal<string | null>(null);
  private analysisKey: string | null = null;
  /** Card 78161: título sem a marca de gravidade (vira selo) e a Visão geral rica dos demais itens. */
  readonly titled = computed(() => titleSeverity(this.item()?.title));
  readonly itemBrief = computed(() => parseItemBrief(this.item()?.description));
  readonly rich = computed(() => {
    const it = this.item();
    return !!it && hasRichOverview(it, this.itemBrief(), itemDocuments(this.files.files(), it.tasks ?? []));
  });
  /** Histórico do mais recente para o mais antigo. */
  readonly logs = computed(() => (this.item()?.logs ?? []).slice().sort((a, b) => (b.at > a.at ? 1 : b.at < a.at ? -1 : b.id - a.id)));

  readonly num = formatWorkNumber;
  readonly origin = originLabel;
  readonly originIco = originIcon;
  readonly executor = executorLabel;
  readonly linkIco = linkIcon;
  readonly prLabel = prStatusLabel;
  readonly taskLook = (t: WorkTask) => workTaskLook(t);
  readonly fmtSchedule = formatSchedule;
  /** 0103: item agendado/em espera. */
  readonly scheduled = computed(() => awaitsSchedule(this.item()));
  readonly canSchedule = computed(() => {
    const it = this.item();
    return !!it && !it.recurrence?.active && (awaitsSchedule(it) || (it.scheduleBlock === null && canExecute(it)));
  });
  readonly kind = (t: WorkTask) => kindInfo(t.kind, this.catalog());
  readonly quick = (t: WorkTask) => userTaskActions(t).filter((a) => a === 'complete' || a === 'skip' || a === 'start' || a === 'retry');
  readonly actionLook = (a: WorkTaskAction) => TASK_ACTION_LABELS[a];

  private get cardType(): WorkItemType {
    return this.data.cardType ?? this.item()?.type ?? 'bug';
  }

  constructor() {
    this.reload();
    this.files.watch(this.data.number, this.data.card);
    if (!this.catalog()) this.actions.catalogOrNull(this.data.card).then((c) => c && this.catalog.set(c));
    // 0091: `action: 'deliverable'` vem com o `number` do item — entra no recarregar abaixo como os demais eventos.
    const stop = listenWorkItems(inject(WsService), this.data.card, (p) => {
      const it = this.item();
      if (!p || p.number == null || p.number === this.data.number || (p.taskNumber != null && it?.tasks.some((t) => t.number === p.taskNumber))) this.reload();
    });
    inject(DestroyRef).onDestroy(stop);
    // O texto da análise: busca de novo só quando o arquivo muda (outro arquivo ou regravado).
    effect(() => {
      const f = this.analysisFile();
      const key = f ? `${f.id}|${f.updatedAt ?? f.createdAt ?? ''}` : null;
      if (key === this.analysisKey) return;
      this.analysisKey = key;
      if (!f) { this.analysisText.set(null); return; }
      this.analysisError.set(null);
      this.api.fileContent(this.data.number, f).subscribe({
        next: (blob) => blob.text().then((t) => { if (this.analysisKey === key) this.analysisText.set(t.trim() || null); }),
        error: () => { if (this.analysisKey === key) this.analysisError.set('Não foi possível carregar a análise — abra pela aba Arquivos.'); }
      });
    });
  }

  reload(): void {
    this.api.get(this.data.number).subscribe({
      next: (it) => { this.item.set(it); this.error.set(null); },
      error: (e) => { if (!this.item()) this.error.set(e.message); }
    });
  }

  openTask(t: WorkTask): void {
    this.openTaskNumber(t.number);
  }

  /** `#n` de uma entrega (aba Entregas) abre a sub-tarefa. */
  openTaskNumber(taskNumber: number): void {
    const it = this.item();
    if (it) this.actions.openTask(this.data.card, it, taskNumber, this.catalog());
  }

  async taskAct(t: WorkTask, a: WorkTaskAction): Promise<void> {
    this.busyTask.set(t.number);
    const ok = await this.actions.taskAction(t, a);
    this.busyTask.set(null);
    if (ok) this.reload();
  }

  async execute(): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(() => this.actions.execute(it));
  }

  /** 0114: histórico de execuções do item recorrente. */
  async openRuns(): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(() => this.actions.openRuns(it, !!this.data.readOnly));
  }

  async schedule(): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(async () => !!(await this.actions.scheduleItem(it)));
  }

  async edit(): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(async () => !!(await this.actions.edit(this.data.card, this.cardType, it)));
  }

  /** O item novo (cópia) abre no lugar deste. */
  async duplicate(): Promise<void> {
    const it = this.item();
    if (!it) return;
    this.acting.set(true);
    const copy = await this.actions.duplicateAndEdit(this.data.card, this.cardType, it);
    this.acting.set(false);
    if (copy) this.ref.close({ openNumber: copy.number });
  }

  async cancel(): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(() => this.actions.cancel(it));
  }

  async undo(): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(() => this.actions.undo(it));
  }

  openPlan(): void {
    this.actions.openPlan(this.item()?.number ?? this.data.number);
    this.ref.close();
  }

  private async run(fn: () => Promise<boolean>): Promise<void> {
    this.acting.set(true);
    try {
      if (await fn()) this.reload();
    } finally {
      this.acting.set(false);
    }
  }
}

/** Resultado do modal do item: `{ openNumber }` = abrir outro item (a cópia criada a partir deste). */
export type WorkItemDialogResult = { openNumber: number } | undefined;
