import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { DomSanitizer } from '@angular/platform-browser';
import { WorkItemsService } from '../../services/work-items.service';
import { WsService } from '../../services/ws.service';
import { PlanMarkdownPipe } from '../execution-plan/plan-markdown.pipe';
import { registerWorkItemTypeIcons } from '../../helpers/work-item-type-icons';
import { WiTypeIconComponent } from './wi-type-icon.component';
import { LiveBrowserService, LiveBrowserView, browserStreamUrl, pickBrowserSession } from './live-browser';
import { LiveBrowserDialogComponent, LiveBrowserDialogData } from './live-browser-dialog.component';
import { workDialogConfig } from './work-dialog-config';
import {
  LiveFeedEntry,
  TASK_ACTION_LABELS,
  TICKET_ACTION_LABELS,
  TicketAction,
  WorkItem,
  WorkItemCatalog,
  WorkItemLive,
  WorkItemLiveActivity,
  MAX_ACTIVITY_HISTORY,
  mergeActivities,
  WorkItemsUpdatedPayload,
  WorkTask,
  WorkTaskAction,
  WorkTaskLink,
  activityIcon,
  buildLiveFeed,
  canCancel,
  canExecute,
  canResolveWait,
  canUndo,
  changedTaskNumbers,
  currentTicket,
  executorLabel,
  formatElapsed,
  formatWorkNumber,
  isExecutingItem,
  itemProgress,
  itemLook,
  itemStatusLook,
  personTurnTask,
  kindInfo,
  prStatusLabel,
  pullRequestLinks,
  requestStatusLabel,
  taskExtraOutputLinks,
  taskLinkCiLook,
  changesRequestedLook,
  taskLinkIcon,
  taskLinkStatusLook,
  taskLinks,
  taskPrHint,
  taskStatusLook,
  workTaskLook,
  workTaskLookIn,
  isYourTurn,
  mergeWaitTask,
  openPrTitles,
  isTaskScheduled,
  ticketTaskActions,
  userTaskActions,
  waitCodeLabel,
  waitingForResolve
} from './work-item.model';
import { WorkItemActionsService } from './work-item-actions.service';
import { WorkTaskControlsComponent } from './work-task-controls.component';
import { listenWorkItems } from './work-items-live';
import { WorkItemQuestionsComponent } from './work-item-questions.component';
import { EXECUTION_PLAN_EVENT, ExecutionPlan, ExecutionPlanRealtimePayload, ExecutionQuestion } from '../execution-plan/execution-plan.model';
import { TaskPendencyComponent } from './task-pendency.component';
import { taskPendency } from './task-pendency';
import { ExecutionPlanService } from '../../services/execution-plan.service';
import { WorkItemFilesStore } from './work-item-files.store';
import { WorkItemFlowComponent } from './work-item-flow.component';
import { SessionView, isAnalysisItem, pickAnalysisFile, sessionView } from './analysis-overview';

/** Debounce dos eventos do tempo real (rajadas de atividade viram um GET só). */
const LIVE_DEBOUNCE_MS = 300;
/** Eventos do plano que mudam a espera do item (perguntas, divergência no registro, motivo/status da etapa). */
const PLAN_WAIT_ACTIONS: ReadonlySet<string> = new Set(['question', 'log', 'step', 'status']);
/** Polling de segurança: só enquanto o item roda e sem evento recente. */
const POLL_IDLE_MS = 10_000;
/** 0095: de quanto em quanto tempo pergunta ao executor local se o navegador da skill está aberto. */
const BROWSER_POLL_MS = 4000;
/** Heartbeat mais velho que isso → "sem sinal do executor". */
const QUIET_MS = 120_000;
/** Duração do destaque de uma sub-tarefa que mudou de status. */
const FLASH_MS = 1_600;

/**
 * 0085 (ajustes): **sessão de execução** de um item de trabalho — o que o Claude está fazendo naquele item, ao vivo.
 * Cabeçalho (tipo/#/título/status, robô animado enquanto roda, máquina, tempo decorrido, motivo da espera), sub-tarefas
 * com o status ao vivo (pendente → em andamento → concluída, com transição), "agora" (atividade do executor), feed do que
 * foi feito (atividades + registros; o mais novo embaixo, rola sozinho só se a pessoa estiver no fim), saídas das
 * sub-tarefas (PR/branch) e as ações (Cancelar…, Desfazer, Executar de novo). Ao concluir, um resumo final.
 * Chamado na Bancada: cada sub-tarefa mostra os chamados/PRs ligados a ela com o status; a de chamado da pessoa ganha
 * "Anexar chamado" e o menu do status (resolvido conclui sozinha; fechado sem resolução; reabrir).
 * "Já resolvi": sub-tarefa do Claude parada esperando a pessoa (sem acesso ao banco, credencial, decisão…) ganha um quadro
 * com o motivo, a nota opcional do que ela fez e o botão que devolve a sub-tarefa ao Claude e retoma o item.
 *
 * Fonte: `GET WorkItems/{number}` (sub-tarefas) + `GET WorkItems/{number}/live`. Tempo real: `workItemsUpdated` no grupo
 * `execplan:{card}` (refaz os GETs do item afetado com debounce de 300 ms; `_resynced` recarrega) + polling de 10 s só
 * enquanto roda e sem evento recente.
 *
 * API pública: `[number]` (obrigatório), `[card]` (opcional — sem ele usa o card do item), `[catalog]` (rótulos/ícones
 * das sub-tarefas), `(openDetails)` (número — abrir o modal do item), `(itemChange)` (item a cada carga).
 */
@Component({
  selector: 'app-work-item-execution',
  standalone: true,
  imports: [WorkItemFlowComponent, DatePipe, NgTemplateOutlet, MatButtonModule, MatIconModule, MatMenuModule, MatTooltipModule, PlanMarkdownPipe, TaskPendencyComponent, WiTypeIconComponent, WorkItemQuestionsComponent,
    WorkTaskControlsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="wie" [class.wie--live]="live()" [class.wie--celebrate]="celebrate()" [attr.aria-busy]="live()"
             [attr.aria-label]="'Sessão de execução do item ' + num(number())">
      <header class="wie__head">
        <div class="wie__bot" [class.wie__bot--on]="running()" [class.wie__bot--wait]="waitingSomeone()" [style.--wie-c]="look().color"
             [matTooltip]="running() ? 'O Claude está trabalhando neste item' : look().label">
          <mat-icon>{{ botIcon() }}</mat-icon>
        </div>
        <div class="wie__head-main">
          <div class="wie__title">
            @if (item(); as it) { <app-wi-type-icon class="wie__type" [type]="it.type" [catalog]="catalog()" /> }
            <span class="wie__num">{{ num(number()) }}</span>
            <span class="wie__title-text" [title]="item()?.title || ''">{{ item()?.title || 'Carregando…' }}</span>
          </div>
          <div class="wie__sub">
            <span class="wie__status" [style.color]="look().color"><mat-icon [class.wie__spin]="look().spin" [class.cime-bob]="look().bob">{{ look().icon }}</mat-icon>{{ look().label }}</span>
            @if (liveData()?.request; as r) {
              @if (r.workerName) { <span class="wie__fact" matTooltip="Máquina que executa"><mat-icon>computer</mat-icon>{{ r.workerName }}</span> }
              @if (live()) { <span class="wie__fact wie__fact--muted">{{ requestLabel(r.status) }}</span> }
            }
            @if (elapsed()) { <span class="wie__fact" [matTooltip]="live() ? 'Tempo desde o início' : 'Duração'"><mat-icon>timer</mat-icon>{{ elapsed() }}</span> }
            @if (progress().total) { <span class="wie__fact">{{ progress().done }}/{{ progress().total }} sub-tarefas</span> }
            @if (!files.unavailable()) {
              <button class="wie__files" [class.wie__files--new]="filesFlash()" (click)="openFiles()" matTooltip="Arquivos do item (chamados, scripts, análises, anexos)"
                      [attr.aria-label]="'Arquivos do item: ' + files.count()">
                <mat-icon>folder_open</mat-icon>Arquivos ({{ files.count() }})
                @if (hasTicket()) { <mat-icon class="wie__files-ticket" matTooltip="Tem chamado pronto">confirmation_number</mat-icon> }
              </button>
            }
          </div>
        </div>
        <button mat-icon-button class="wie__open" (click)="openDetails.emit(number())" matTooltip="Abrir o item (descrição, histórico)" aria-label="Abrir o item">
          <mat-icon>open_in_new</mat-icon>
        </button>
      </header>

      <div class="wie__progress" role="progressbar" [attr.aria-valuenow]="progress().pct" aria-valuemin="0" aria-valuemax="100"
           [attr.aria-label]="progress().done + ' de ' + progress().total + ' sub-tarefas'">
        <span class="wie__progress-fill" [style.width.%]="progress().pct" [style.background]="look().color"></span>
        @if (live()) { <span class="wie__progress-run"></span> }
      </div>

      <div class="wie__main" [class.wie__main--side]="sideShown()">
      <div class="wie__body">
        <!-- Item de análise com a análise já escrita: ela abre aqui (no lugar das sub-tarefas e do registro) quando o Claude
             para — a pessoa decide já tendo lido. "Execução" volta para as sub-tarefas. -->
        @if (analysisFile()) {
          <div class="wie__views" role="tablist" aria-label="O que ver na sessão">
            <button class="wie__view" role="tab" [class.on]="showAnalysis()" [attr.aria-selected]="showAnalysis()" (click)="setView('analysis')">
              <mat-icon>description</mat-icon>Análise
            </button>
            <button class="wie__view" role="tab" [class.on]="!showAnalysis()" [attr.aria-selected]="!showAnalysis()" (click)="setView('run')">
              <mat-icon>checklist</mat-icon>Execução<small>{{ progress().done }}/{{ progress().total }}</small>
            </button>
          </div>
        }
        <!-- Avisos, "Agora" e sub-tarefas numa coluna; "O que está sendo feito" na outra, sempre à vista (lado a lado quando
             cabe; em largura curta, um embaixo do outro). Cada coluna rola sozinha. -->
        <div class="wie__cols">
        <div class="wie__scroll" [class.wie__scroll--fill]="showAnalysis()">
        @if (error()) { <div class="wie__note wie__note--err"><mat-icon>error_outline</mat-icon><span>{{ error() }}</span><button mat-button (click)="reload()">Tentar de novo</button></div> }

        @if (waitText(); as w) {
          <div class="wie__note wie__note--warn"><mat-icon>hourglass_top</mat-icon><span>{{ w }}</span></div>
        }
        @if (live() && liveData() && !liveData()!.executorOnline && !waitText()) {
          <div class="wie__note wie__note--warn"><mat-icon>cloud_off</mat-icon><span>Seu executor está offline — a execução continua quando ele voltar.</span></div>
        }
        @if (quietFor(); as q) {
          <div class="wie__note wie__note--muted"><mat-icon>signal_cellular_connected_no_internet_0_bar</mat-icon><span>Sem sinal do executor há {{ q }} — ele pode estar num comando longo.</span></div>
        }

        @if (live()) {
          <div class="wie__now" aria-live="polite">
            @if (liveData()?.activity; as a) {
              <mat-icon class="wie__now-ico">{{ actIcon(a.tool) }}</mat-icon>
              <span class="wie__now-text"><b>Agora:</b> {{ a.label }}
                @if (nowDetail(); as d) { <span class="wie__now-detail">{{ d }}</span> }
              </span>
              <small class="wie__now-age">{{ ago(a.at) }}</small>
            } @else if (item()?.status === 'queued') {
              <mat-icon class="wie__now-ico">schedule</mat-icon><span class="wie__now-text">Na fila do executor — começa em instantes.</span>
            } @else if (item()?.status === 'waiting') {
              <mat-icon class="wie__now-ico">front_hand</mat-icon><span class="wie__now-text">{{ questionsShown().length ? 'Aguardando suas respostas — responda ao lado.' : resolvable() ? 'Aguardando você — veja ao lado o que destravar.' : personTurn() ? 'Aguardando você — ' + num(personTurn()!.number) + ' ' + personTurn()!.title + '.' : mergeWait() ? 'Aguardando o merge — ' + mergeWait() + '.' : 'Aguardando uma ação para continuar.' }}</span>
            } @else {
              <mat-icon class="wie__now-ico wie__pulse">psychology</mat-icon><span class="wie__now-text">{{ item()?.activity || 'Pensando…' }}</span>
            }
          </div>
        }

        @if (finished(); as f) {
          <div class="wie__final wie__final--{{ f.tone }}">
            <mat-icon class="wie__final-ico">{{ f.icon }}</mat-icon>
            <div class="wie__final-main">
              <b>{{ f.title }}</b>
              <span>{{ f.text }}</span>
              @if (prs().length) {
                <div class="wie__links">
                  @for (p of prs(); track p.url) {
                    <a class="wie__link" [href]="p.url" target="_blank" rel="noopener"><mat-icon>merge</mat-icon>{{ p.title }}@if (p.status) { · {{ prLabel(p.status).toLowerCase() }} }</a>
                  }
                </div>
              }
            </div>
          </div>
        }

        @if (showAnalysis()) {
        <section class="wie__sec wie__analysis" aria-label="Análise">
          <h4 class="wie__sec-title">Análise
            @if (sideShown()) { <span class="wie__analysis-hint">leia e escolha ao lado como seguir</span> }
          </h4>
          @if (analysisText(); as text) {
            <div class="wie__analysis-body" [innerHTML]="text | planMarkdown:'card'"></div>
          } @else if (analysisError()) {
            <p class="wie__muted"><mat-icon class="wie__inline-ico">error_outline</mat-icon>{{ analysisError() }}</p>
          } @else {
            <p class="wie__muted"><mat-icon class="wie__inline-ico wie__spin">autorenew</mat-icon>Carregando a análise…</p>
          }
        </section>
        } @else {
        <section class="wie__sec">
          <h4 class="wie__sec-title">Sub-tarefas</h4>
          @if (item(); as it) {
            <!-- 0113: onde o plano está no fluxo conhecido (Governança → Fluxos) -->
            @if (it.flowKey) { <app-work-item-flow [flowKey]="it.flowKey" [tasks]="it.tasks" /> }
            @if (!it.tasks.length) { <p class="wie__muted">Sem sub-tarefas.</p> }
            <ol class="wie__tasks">
              @for (t of it.tasks; track t.id) {
                <li class="wie__task wie__task--{{ t.status }}" [class.wie__task--you]="yourTurn(t)" [class.wie__task--current]="t.number === currentTask()" [class.wie__task--flash]="flashed().has(t.number)">
                  <span class="wie__task-st" [style.color]="taskLook(t).color" [matTooltip]="taskLabel(t)">
                    <mat-icon [class.wie__spin]="taskLook(t).spin">{{ taskIcon(t) }}</mat-icon>
                  </span>
                  <div class="wie__task-main">
                    <button class="wie__task-btn" (click)="openTask(it, t)" [title]="t.title">
                      <span class="wie__num">{{ num(t.number) }}</span>
                      <mat-icon class="wie__task-kind" [matTooltip]="kind(t).label">{{ kind(t).icon }}</mat-icon>
                      <span class="wie__task-title">{{ t.title }}</span>
                    </button>
                    @if (links(t).length || outLinks(t).length) {
                      <span class="wie__outs">
                        <!-- Chamado na Bancada: chamados e PRs ligados à sub-tarefa, com o status -->
                        @for (l of links(t); track l.url) {
                          <a class="wie__out wie__out--{{ l.kind }}" [href]="l.url" target="_blank" rel="noopener" [matTooltip]="l.title ? l.title + ' — ' + l.url : l.url">
                            <mat-icon>{{ linkIco(l.kind) }}</mat-icon><span class="wie__out-text">{{ linkText(l) }}</span>
                            @if (linkLook(l); as st) { <span class="wie__out-st" [style.color]="st.color">{{ st.label }}</span> }
                            @if (ciLook(l); as ci) { <span class="wie__out-st" [style.color]="ci.color">{{ ci.label }}</span> }
                            @if (changesLook(l); as cr) { <span class="wie__out-st" [style.color]="cr.color">{{ cr.label }}</span> }
                          </a>
                        }
                        @for (o of outLinks(t); track o.url) {
                          <a class="wie__out" [href]="o.url" target="_blank" rel="noopener" [matTooltip]="(o.title ? o.title + (o.status ? ' · ' + prLabel(o.status).toLowerCase() : '') + ' — ' : '') + o.url">
                            <mat-icon>{{ o.kind === 'pr' ? 'merge' : o.kind === 'branch' ? 'call_split' : 'link' }}</mat-icon>{{ o.kind === 'pr' ? 'PR' : o.kind === 'branch' ? 'Branch' : o.key }}
                          </a>
                        }
                      </span>
                    }
                    @if (ticketDraft()?.task === t.number && sideTurn()?.number !== t.number) {
                      <ng-container [ngTemplateOutlet]="ticketForm" [ngTemplateOutletContext]="{ $implicit: t }" />
                    }
                  </div>
                  <span class="wie__task-label" [style.color]="taskLook(t).color">{{ taskLabel(t) }}</span>
                  <span class="wie__chip">{{ executor(t.executor, t.kind) }}</span>
                  @if (ticketActs(it, t); as ta) {
                    @if (ta.length === 1 && ta[0] === 'attach') {
                      @if (ticketDraft()?.task !== t.number) {
                        <button mat-stroked-button class="wie__ticket-btn" (click)="startTicket(t)" [disabled]="busyTask() === t.number"
                                matTooltip="Informe o link do chamado aberto — a sub-tarefa aguarda o chamado ser resolvido">
                          <mat-icon>add_link</mat-icon>Anexar chamado
                        </button>
                      }
                    } @else if (ta.length) {
                      <button mat-stroked-button class="wie__ticket-btn" [matMenuTriggerFor]="ticketMenu" [matMenuTriggerData]="{ t: t, acts: ta }"
                              [disabled]="busyTask() === t.number" matTooltip="Marcar o status do chamado — resolvido conclui a sub-tarefa sozinha">
                        <mat-icon>confirmation_number</mat-icon>Chamado<mat-icon class="wie__ticket-caret">arrow_drop_down</mat-icon>
                      </button>
                    }
                  }
                  @if (canResolve(t)) {
                    <button mat-icon-button class="wie__qa" (click)="resolve(t)" [disabled]="busyTask() === t.number"
                            matTooltip="Já resolvi — o Claude continua" [attr.aria-label]="'Já resolvi ' + num(t.number)"><mat-icon>lock_open</mat-icon></button>
                  }
                  <!-- Chamado aberto: o status vai pelo menu "Chamado"; concluir/falhar/pular ficam no detalhe da sub-tarefa -->
                  @for (a of readOnly() || openTicket(t) ? [] : userActions(t); track a) {
                    <button mat-icon-button class="wie__qa" (click)="taskAct(t, a)" [disabled]="busyTask() === t.number"
                            [matTooltip]="actionLook(a).label" [attr.aria-label]="actionLook(a).label + ' ' + num(t.number)"><mat-icon>{{ actionLook(a).icon }}</mat-icon></button>
                  }
                  <!-- Card 78680: mover / pausar / cancelar só esta, com as dependências à vista -->
                  <app-work-task-controls [item]="it" [task]="t" [readOnly]="readOnly()" (changed)="afterTicket($event)" />
                </li>
              }
            </ol>
          } @else if (!error()) {
            <p class="wie__muted">Carregando…</p>
          }
        </section>
        }

        </div>

        @if (!showAnalysis()) {
        <section class="wie__sec wie__sec--feed">
          <h4 class="wie__sec-title">O que está sendo feito @if (feed().length) { <small>{{ feed().length }}</small> }
            @if (browser()) {
              <button mat-icon-button class="wie__browser" (click)="openBrowser()" matTooltip="Ver tela ao vivo" aria-label="Ver tela ao vivo">
                <mat-icon>web</mat-icon><i class="wie__browser-dot"></i>
              </button>
            }
          </h4>
          <div class="wie__feed-wrap">
            <ol #feedEl class="wie__feed" (scroll)="onFeedScroll()" aria-label="Atividades da execução">
              @for (e of feed(); track $index) {
                <li class="wie__entry wie__entry--{{ e.source }}" [class.wie__entry--err]="e.kind === 'error' || e.kind === 'failed' || e.tool === 'Error'"
                    [class.wie__entry--say]="e.tool === 'Say'" [class.wie__entry--todo]="e.tool === 'TodoWrite'">
                  <time class="wie__entry-at" [attr.datetime]="e.at">{{ e.at | date:'HH:mm:ss' }}</time>
                  <mat-icon class="wie__entry-ico">{{ entryIcon(e) }}</mat-icon>
                  <span class="wie__entry-text">
                    @if (e.taskNumber) { <span class="wie__num">{{ num(e.taskNumber) }}</span> }
                    @if (e.source === 'log') { <span class="wie__md" [innerHTML]="e.text | planMarkdown"></span> } @else { {{ e.text }} }
                    @if (e.detail) { <span class="wie__entry-detail">{{ e.detail }}</span> }
                  </span>
                </li>
              } @empty {
                <li class="wie__muted wie__entry--empty">{{ live() ? 'As atividades aparecem aqui assim que o executor começar.' : 'Nada registrado nesta execução.' }}</li>
              }
            </ol>
            @if (unseen()) {
              <button class="wie__jump" (click)="scrollToEnd()"><mat-icon>arrow_downward</mat-icon>Novas atividades</button>
            }
          </div>
        </section>
        }
        </div>
      </div>

        <!-- O que precisa da pessoa (perguntas, decisão, a vez dela, destravar) numa coluna própria à direita: sempre à
             vista, sem rolar a sessão. Em largura curta a coluna sobe para cima do corpo. -->
        @if (sideShown()) {
          <aside class="wie__side" role="complementary" aria-label="O que precisa de você">
            <!-- Perguntas do PRMake (plano do item): responder aqui, sem ir para a aba Execução. Elas destravam o Claude — o
                 "Já resolvi" fica para as outras esperas (sem acesso, credencial…). -->
            @if (questionsShown().length && item()?.planId; as planId) {
              <app-work-item-questions [planId]="planId" [questions]="questionsShown()" [taskLabel]="waitingLabel()"
                                       (answered)="onAnswered($event)"></app-work-item-questions>
            } @else if (resolvable(); as rt) {
              <!-- "Já resolvi": o Claude parou esperando a pessoa (sem acesso, credencial, decisão…) — ela destrava daqui -->
              <div class="wie__unblock" role="group" [attr.aria-label]="'Destravar ' + num(rt.number)">
                <div class="wie__unblock-head">
                  <mat-icon>front_hand</mat-icon>
                  <span>O Claude parou em <b>{{ num(rt.number) }}</b> esperando você. Resolva o que ele pede e avise para ele continuar.</span>
                </div>
                <!-- Card 78655: o problema numa linha (o detalhe e como resolver ficam na sub-tarefa) -->
                @if (pendency(); as pd) {
                  <app-task-pendency variant="compact" [pendency]="pd" [planId]="item()?.planId" [card]="card() || item()?.cardNumber"
                                     [readOnly]="readOnly()" (confirmed)="onPlanChanged()" />
                }
                <!-- Nota compacta: uma linha que cresce com o texto; o botão do canto abre uma área maior para escrever com calma -->
                <div class="wie__unblock-compose" [class.wie__unblock-compose--open]="resolveWide()">
                  <textarea #resolveEl class="wie__unblock-note" rows="1" [value]="resolveNote()" (input)="onResolveInput($any($event.target))"
                            (keydown.control.enter)="resolve(rt)" (keydown.meta.enter)="resolve(rt)"
                            placeholder="O que você fez (opcional, o Claude lê ao retomar)"
                            aria-label="O que você fez para destravar"></textarea>
                  <button mat-icon-button class="wie__unblock-grow" type="button" (click)="toggleResolveWide(resolveEl)"
                          [matTooltip]="resolveWide() ? 'Diminuir' : 'Aumentar para escrever mais'"
                          [attr.aria-label]="resolveWide() ? 'Diminuir a nota' : 'Aumentar a nota'" [attr.aria-expanded]="resolveWide()">
                    <mat-icon>{{ resolveWide() ? 'close_fullscreen' : 'open_in_full' }}</mat-icon>
                  </button>
                </div>
                <div class="wie__unblock-actions">
                  <button mat-button (click)="openTask(item()!, rt)">{{ pendency() ? 'Ver detalhes e como resolver' : 'Ver a sub-tarefa' }}</button>
                  @if (!readOnly()) {
                    <button mat-flat-button color="primary" (click)="resolve(rt)" [disabled]="busyTask() === rt.number"
                            matTooltip="A sub-tarefa volta a andar e o Claude retoma o item de onde parou">
                      <mat-icon>lock_open</mat-icon>Já resolvi — continuar
                    </button>
                  }
                </div>
              </div>
            } @else if (personTurn(); as pt) {
              <!-- A vez da pessoa numa sub-tarefa dela (validar, aprovar, abrir o chamado…) -->
              <div class="wie__unblock" role="group" [attr.aria-label]="'Sua vez em ' + num(pt.number)">
                <div class="wie__unblock-head">
                  <mat-icon>front_hand</mat-icon>
                  <span>É a sua vez em <b>{{ num(pt.number) }}</b> — {{ pt.title }}.</span>
                </div>
                @if (pt.description) { <div class="wie__unblock-why wie__md-block" [innerHTML]="pt.description | planMarkdown"></div> }
                @if (ticketDraft()?.task === pt.number) {
                  <ng-container [ngTemplateOutlet]="ticketForm" [ngTemplateOutletContext]="{ $implicit: pt }" />
                }
                <!-- Ação principal em largura cheia; as outras numa grade que se distribui pela largura da coluna -->
                <div class="wie__turn-actions">
                  @if (turnActions(); as ta) {
                    @if (ta.attach && ticketDraft()?.task !== pt.number) {
                      <button mat-flat-button color="primary" class="wie__turn-main" (click)="startTicket(pt)" [disabled]="busyTask() === pt.number"
                              matTooltip="Informe o link do chamado aberto — a sub-tarefa aguarda o chamado ser resolvido">
                        <mat-icon>add_link</mat-icon>Anexar chamado
                      </button>
                    } @else if (ta.menu.length) {
                      <button mat-flat-button color="primary" class="wie__turn-main" [matMenuTriggerFor]="ticketMenu" [matMenuTriggerData]="{ t: pt, acts: ta.menu }"
                              [disabled]="busyTask() === pt.number" matTooltip="Marcar o status do chamado — resolvido conclui a sub-tarefa sozinha">
                        <mat-icon>confirmation_number</mat-icon>Status do chamado<mat-icon class="wie__ticket-caret">arrow_drop_down</mat-icon>
                      </button>
                    } @else if (ta.primary; as a) {
                      <button mat-flat-button color="primary" class="wie__turn-main" (click)="taskAct(pt, a)" [disabled]="busyTask() === pt.number">
                        <mat-icon>{{ actionLook(a).icon }}</mat-icon>{{ actionLook(a).label }}
                      </button>
                    }
                    @for (a of ta.rest; track a) {
                      <button mat-stroked-button class="wie__turn-act" (click)="taskAct(pt, a)" [disabled]="busyTask() === pt.number">
                        <mat-icon>{{ actionLook(a).icon }}</mat-icon>{{ actionLook(a).label }}
                      </button>
                    }
                  }
                  <button mat-button class="wie__turn-open" (click)="openTask(item()!, pt)"><mat-icon>open_in_new</mat-icon>Ver a sub-tarefa</button>
                </div>
              </div>
            } @else if (mergeWait(); as mw) {
              <div class="wie__unblock wie__unblock--merge" role="group" aria-label="Aguardando o merge">
                <div class="wie__unblock-head"><mat-icon>merge</mat-icon><span>Aguardando o merge — {{ mw }}.</span></div>
              </div>
            }
          </aside>
        }
      </div>

      <mat-menu #ticketMenu="matMenu">
        <ng-template matMenuContent let-t="t" let-acts="acts">
          @for (a of acts; track a) {
            <button mat-menu-item (click)="ticketAct(t, a)"><mat-icon>{{ ticketLook(a).icon }}</mat-icon>{{ a === 'attach' ? 'Anexar outro chamado' : ticketLook(a).label }}</button>
          }
        </ng-template>
      </mat-menu>

      <!-- Anexar chamado: na linha da sub-tarefa ou, quando é a vez da pessoa, no quadro da direita -->
      <ng-template #ticketForm let-t>
        <div class="wie__ticket-form" role="group" [attr.aria-label]="'Anexar chamado em ' + num(t.number)">
          <input class="wie__input" type="url" required [value]="ticketDraft()!.url" (input)="draftField('url', $any($event.target).value)"
                 (keydown.enter)="saveTicket(t)" (keydown.escape)="ticketDraft.set(null)" placeholder="Link do chamado (obrigatório)" aria-label="Link do chamado" />
          <input class="wie__input wie__input--short" [value]="ticketDraft()!.title" (input)="draftField('title', $any($event.target).value)"
                 (keydown.enter)="saveTicket(t)" (keydown.escape)="ticketDraft.set(null)" placeholder="Título ou número (opcional)" aria-label="Título ou número do chamado" />
          <button mat-button (click)="ticketDraft.set(null)" [disabled]="busyTask() === t.number">Cancelar</button>
          <button mat-flat-button color="primary" (click)="saveTicket(t)" [disabled]="!ticketDraft()!.url.trim() || busyTask() === t.number">Anexar</button>
        </div>
        <small class="wie__ticket-help">A sub-tarefa conclui sozinha quando o chamado for marcado como resolvido.</small>
      </ng-template>

      @if (item(); as it) {
        @if (!readOnly()) {
          <footer class="wie__foot">
            @if (canUndoIt()) { <button mat-button (click)="undo()" [disabled]="acting()"><mat-icon>undo</mat-icon>Desfazer</button> }
            @if (canCancelIt()) { <button mat-button class="wie__cancel" (click)="cancel()" [disabled]="acting()"><mat-icon>stop_circle</mat-icon>Cancelar…</button> }
            <span class="wie__spacer"></span>
            @if (canRun()) {
              <button mat-flat-button color="primary" (click)="execute()" [disabled]="acting()"><mat-icon>play_arrow</mat-icon>{{ it.status === 'failed' ? 'Executar de novo' : 'Executar' }}</button>
            }
          </footer>
        }
      }
    </section>
  `,
  styles: [`
    .wie__files { display: inline-flex; align-items: center; gap: 4px; padding: 0 8px; border-radius: 999px; font: inherit; font-size: 11.5px; line-height: 20px; cursor: pointer;
      background: transparent; color: var(--cc-text-2); border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); }
    .wie__files:hover { color: var(--mat-sys-on-surface); border-color: var(--mat-sys-primary); }
    .wie__files mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .wie__files-ticket { color: var(--lt-d29922, #d29922); }
    .wie__files--new { border-color: var(--mat-sys-primary); color: var(--mat-sys-primary); }
    :host { display: flex; flex-direction: column; min-height: 0; font-size: 13px; color: var(--mat-sys-on-surface); }
    .wie { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; border-radius: 12px; background: var(--surface-1, var(--lt-262b33, #262b33));
      border: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); overflow: hidden; }
    .wie--live { border-color: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 45%, transparent); }
    .wie__head { display: flex; align-items: center; gap: 10px; padding: 10px 6px 10px 12px; background: var(--surface-2, var(--lt-2e343f, #2e343f)); flex: none; }
    .wie__bot { --wie-c: var(--lt-9aa4b2, #9aa4b2); position: relative; flex: none; width: 38px; height: 38px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
      color: var(--wie-c); background: color-mix(in srgb, var(--wie-c) 14%, transparent); border: 1px solid color-mix(in srgb, var(--wie-c) 35%, transparent); }
    .wie__bot mat-icon { font-size: 22px; width: 22px; height: 22px; }
    .wie__head-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .wie__title { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; font-size: 14.5px; }
    .wie__type { width: 16px; height: 16px; flex: none; }
    .wie__title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wie__num { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--cc-text-2); flex: none; }
    .wie__sub { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 11.5px; color: var(--cc-text-2); }
    .wie__status, .wie__fact { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
    .wie__status mat-icon, .wie__fact mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .wie__fact--muted { color: var(--cc-text-3); }
    .wie__open { flex: none; }
    .wie__open mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .wie__progress { position: relative; height: 3px; background: rgb(var(--ink-rgb) / .08); overflow: hidden; flex: none; }
    .wie__progress-fill { position: absolute; inset: 0 auto 0 0; transition: width .5s ease; }
    .wie__progress-run { position: absolute; inset: 0; background: linear-gradient(90deg, transparent, rgba(88,166,255,.75), transparent); background-size: 40% 100%; background-repeat: no-repeat; }
    .wie { container: wie / inline-size; }
    .wie__main { flex: 1; min-height: 0; display: flex; }
    .wie__body { flex: 1; min-width: 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 12px; padding: 12px; }
    .wie__body { container: wieb / inline-size; }
    .wie__cols { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 12px; }
    .wie__scroll { flex: 0 1 auto; min-height: 96px; overflow: auto; display: flex; flex-direction: column; gap: 12px; }
    .wie__scroll--fill { flex: 1 1 auto; }
    @container wieb (min-width: 640px) {
      .wie__cols { flex-direction: row; align-items: stretch; }
      .wie__cols > .wie__scroll { flex: 1 1 0; min-width: 0; min-height: 0; padding-right: 2px; }
      .wie__cols > .wie__sec--feed { flex: 1 1 0; min-width: 0; min-height: 0; }
      .wie__cols > .wie__sec--feed .wie__feed { max-height: none; min-height: 0; }
    }
    .wie__views { flex: none; display: flex; gap: 4px; padding: 3px; border-radius: 10px; width: fit-content; background: rgb(var(--ink-rgb) / .05);
      border: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); }
    .wie__view { display: inline-flex; align-items: center; gap: 5px; padding: 4px 12px; border: 0; border-radius: 8px; background: transparent; cursor: pointer;
      font: inherit; font-size: 12.5px; font-weight: 600; color: var(--cc-text-2); }
    .wie__view mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .wie__view small { font-weight: 500; color: var(--cc-text-3); font-variant-numeric: tabular-nums; }
    .wie__view:hover { color: var(--mat-sys-on-surface); }
    .wie__view.on { background: var(--surface-1, var(--lt-262b33, #262b33)); color: var(--mat-sys-primary); box-shadow: 0 1px 2px rgb(0 0 0 / .12); }
    .wie__analysis-hint { font-size: 11px; font-weight: 500; letter-spacing: 0; text-transform: none; color: var(--lt-d29922, #d29922); }
    .wie__analysis-body { padding: 12px 14px; border-radius: 10px; font-size: 13px; line-height: 1.55; overflow-wrap: anywhere; overflow-x: auto;
      background: var(--surface-input, var(--lt-1a1f28, #1a1f28)); border: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); }
    .wie__analysis-body ::ng-deep :is(p, ul, ol, table, pre, blockquote) { margin: 0 0 10px; }
    .wie__analysis-body ::ng-deep :is(h1, h2, h3, h4) { margin: 14px 0 6px; font-size: 14px; line-height: 1.35; }
    .wie__analysis-body ::ng-deep > :first-child { margin-top: 0; }
    .wie__analysis-body ::ng-deep > :last-child { margin-bottom: 0; }
    .wie__analysis-body ::ng-deep a { color: var(--mat-sys-primary); }
    .wie__analysis-body ::ng-deep img { max-width: 100%; }
    .wie__analysis-body ::ng-deep pre { overflow: auto; padding: 8px 10px; border-radius: 8px; background: rgb(var(--ink-rgb) / .05); }
    .wie__inline-ico { font-size: 16px; width: 16px; height: 16px; vertical-align: -3px; margin-right: 4px; }
    /* O que precisa da pessoa: coluna própria à direita, rola sozinha e fica sempre à vista. */
    .wie__side { flex: 0 0 clamp(280px, 42%, 460px); min-width: 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 10px;
      padding: 12px; border-left: 1px solid rgba(210,153,34,.35); background: rgba(210,153,34,.035); }
    .wie__side app-work-item-questions { flex: none; }
    .wie__unblock--merge { background: rgba(163,113,247,.08); border-color: rgba(163,113,247,.4); }
    .wie__unblock--merge .wie__unblock-head { color: var(--lt-c297ff, #c297ff); }
    .wie__md-block ::ng-deep p:last-child { margin-bottom: 0; }
    /* Sessão estreita (Especialista aberto, tela menor): a coluna sobe para cima do corpo, com altura limitada. */
    @container wie (max-width: 640px) {
      .wie__main--side { flex-direction: column; }
      .wie__side { flex: 0 1 auto; max-height: 48vh; order: -1; border-left: 0; border-bottom: 1px solid rgba(210,153,34,.35); }
    }
    .wie__note { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 10px; font-size: 12.5px;
      background: color-mix(in srgb, var(--mat-sys-primary) 8%, transparent); border: 1px solid color-mix(in srgb, var(--mat-sys-primary) 25%, transparent); }
    .wie__note mat-icon { font-size: 17px; width: 17px; height: 17px; flex: none; }
    .wie__note span { flex: 1; min-width: 0; }
    .wie__note--warn { background: rgba(210,153,34,.08); border-color: rgba(210,153,34,.3); color: var(--lt-e3b341, #e3b341); }
    .wie__note--err { background: rgba(248,81,73,.08); border-color: rgba(248,81,73,.3); color: var(--lt-f85149, #f85149); }
    .wie__note--muted { background: transparent; border-color: var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); color: var(--cc-text-2); }
    .wie__unblock { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 10px; flex: none;
      background: rgba(210,153,34,.08); border: 1px solid rgba(210,153,34,.4); }
    .wie__unblock-head { display: flex; align-items: flex-start; gap: 8px; color: var(--lt-e3b341, #e3b341); font-size: 13px; line-height: 1.4; }
    .wie__unblock-head mat-icon { font-size: 18px; width: 18px; height: 18px; flex: none; }
    .wie__unblock-why { max-height: 180px; overflow: auto; padding: 6px 10px; border-radius: 8px; font-size: 12.5px; line-height: 1.45;
      background: var(--surface-input, var(--lt-1a1f28, #1a1f28)); border: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); overflow-wrap: anywhere; }
    .wie__unblock-why ::ng-deep p { display: block; margin: 0 0 6px; }
    .wie__unblock-why ::ng-deep ul { margin: 0 0 6px; padding-left: 18px; }
    .wie__unblock-compose { position: relative; flex: none; }
    .wie__unblock-note { display: block; width: 100%; box-sizing: border-box; resize: none; overflow-y: hidden; height: 34px; min-height: 34px; max-height: 140px;
      padding: 7px 38px 7px 10px; border-radius: 8px; font: inherit; font-size: 12.5px; line-height: 18px; color: inherit;
      background: var(--surface-input, var(--lt-1a1f28, #1a1f28)); border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18));
      transition: height .18s ease, border-color .15s ease, box-shadow .15s ease; }
    .wie__unblock-note::placeholder { color: var(--cc-text-3); }
    .wie__unblock-note:focus { outline: none; border-color: color-mix(in srgb, var(--mat-sys-primary) 70%, transparent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--mat-sys-primary) 16%, transparent); }
    .wie__unblock-compose--open .wie__unblock-note { min-height: 160px; max-height: 50vh; resize: vertical; overflow-y: auto; }
    .wie__unblock-grow.mat-mdc-icon-button { position: absolute; top: 2px; right: 2px; width: 30px; height: 30px; padding: 5px; color: var(--cc-text-3); }
    .wie__unblock-grow.mat-mdc-icon-button:hover { color: var(--cc-text-1, inherit); }
    .wie__unblock-grow mat-icon { font-size: 17px; width: 17px; height: 17px; }
    .wie__unblock-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
    /* Cada botão no tamanho do texto; o que não cabe quebra de linha e estica para ocupar a largura (nada cortado). */
    .wie__turn-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .wie__turn-actions .mat-mdc-button-base { margin: 0; white-space: nowrap; }
    .wie__turn-actions mat-icon { margin-right: 4px; flex: none; }
    .wie__turn-act { flex: 1 1 auto; }
    .wie__turn-main, .wie__turn-open { flex: 1 1 100%; }
    .wie__turn-open.mat-mdc-button-base { justify-content: center; height: 32px; }
    .wie__side .wie__ticket-form { padding: 0; justify-content: flex-end; }
    .wie__side .wie__ticket-form .wie__input { flex-basis: 100%; }
    .wie__unblock-actions mat-icon { margin-right: 4px; }
    .wie__now { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 9%, transparent);
      border: 1px solid color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 28%, transparent); }
    .wie__now-ico { color: var(--lt-58a6ff, #58a6ff); font-size: 18px; width: 18px; height: 18px; flex: none; }
    .wie__now-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .wie__now-age { color: var(--cc-text-3); white-space: nowrap; font-size: 11px; }
    .wie__final { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); }
    .wie__final-ico { font-size: 26px; width: 26px; height: 26px; flex: none; }
    .wie__final-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .wie__final-main > span { color: var(--cc-text-2); font-size: 12.5px; }
    .wie__final--ok { border-color: rgba(63,185,80,.4); background: rgba(63,185,80,.07); }
    .wie__final--ok .wie__final-ico { color: var(--lt-3fb950, #3fb950); }
    .wie__final--bad { border-color: rgba(248,81,73,.4); background: rgba(248,81,73,.06); }
    .wie__final--bad .wie__final-ico { color: var(--lt-f85149, #f85149); }
    .wie__final--muted .wie__final-ico { color: var(--lt-bc8cff, #bc8cff); }
    .wie__links { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 2px; }
    .wie__link { display: inline-flex; align-items: center; gap: 4px; color: var(--mat-sys-primary); text-decoration: none; font-size: 12.5px; overflow-wrap: anywhere; }
    .wie__link:hover { text-decoration: underline; }
    .wie__link mat-icon { font-size: 15px; width: 15px; height: 15px; flex: none; }
    .wie__sec { display: flex; flex-direction: column; gap: 6px; flex: none; }
    .wie__sec-title { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--cc-text-3); display: flex; gap: 6px; align-items: baseline; }
    .wie__sec-title small { font-weight: 500; letter-spacing: 0; opacity: .8; }
    .wie__browser.mat-mdc-icon-button { --mdc-icon-button-state-layer-size: 26px; width: 26px; height: 26px; padding: 4px; margin: -6px 0 -6px auto; align-self: center; position: relative; color: var(--mat-sys-primary); }
    .wie__browser mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .wie__browser-dot { position: absolute; top: 3px; right: 3px; width: 6px; height: 6px; border-radius: 50%; background: var(--lt-e5534b, #e5534b); animation: wie-fade 1.6s ease-in-out infinite; }
    .wie__muted { color: var(--cc-text-3); margin: 0; font-size: 12.5px; }
    .wie__tasks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
    .wie__task { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 8px; border: 1px solid transparent; transition: background-color .4s ease, border-color .4s ease; }
    .wie__task:hover { background: rgb(var(--ink-rgb) / .03); }
    .wie__task--current { background: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 8%, transparent); border-color: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 25%, transparent); }
    .wie__task--waiting.wie__task--current, .wie__task--you { background: rgba(210,153,34,.08); border-color: rgba(210,153,34,.3); }
    .wie__task--cancelled .wie__task-title, .wie__task--reverted .wie__task-title, .wie__task--skipped .wie__task-title { color: var(--cc-text-3); }
    .wie__task--completed .wie__task-title { color: var(--cc-text-2); }
    .wie__task-st { display: inline-flex; flex: none; }
    .wie__task-st mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .wie__task-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .wie__task-btn { display: flex; align-items: center; gap: 6px; min-width: 0; background: none; border: 0; color: inherit; font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; padding: 2px 0; }
    .wie__task-btn:hover .wie__task-title { text-decoration: underline; }
    .wie__task-kind { font-size: 15px; width: 15px; height: 15px; color: var(--cc-text-3); flex: none; }
    .wie__task-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wie__task-label { font-size: 11px; white-space: nowrap; }
    .wie__outs { display: flex; flex-wrap: wrap; gap: 4px; padding-left: 2px; }
    .wie__out { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; line-height: 18px; padding: 0 7px; border-radius: 999px; text-decoration: none;
      color: var(--mat-sys-primary); border: 1px solid color-mix(in srgb, var(--mat-sys-primary) 40%, transparent); }
    .wie__out:hover { background: color-mix(in srgb, var(--mat-sys-primary) 12%, transparent); }
    .wie__out mat-icon { font-size: 13px; width: 13px; height: 13px; }
    .wie__out-text { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wie__out-st { font-weight: 600; white-space: nowrap; }
    .wie__out-st::before { content: '·'; margin: 0 3px 0 1px; color: var(--cc-text-3); font-weight: 400; }
    .wie__ticket-btn.mat-mdc-button-base { height: 26px; padding: 0 8px; font-size: 11.5px; flex: none; }
    .wie__ticket-btn mat-icon { font-size: 15px; width: 15px; height: 15px; margin-right: 3px; }
    .wie__ticket-btn .wie__ticket-caret { margin: 0 -4px 0 0; }
    .wie__ticket-form { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 4px 0 2px; }
    .wie__input { flex: 2 1 220px; min-width: 0; box-sizing: border-box; border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); border-radius: 8px;
      background: var(--surface-input, var(--lt-1a1f28, #1a1f28)); color: inherit; font: inherit; font-size: 12.5px; padding: 5px 8px; }
    .wie__input--short { flex: 1 1 140px; }
    .wie__input:focus { outline: none; border-color: color-mix(in srgb, var(--mat-sys-primary) 70%, transparent); }
    .wie__ticket-form .mat-mdc-button-base { height: 28px; font-size: 12px; }
    .wie__ticket-help { color: var(--cc-text-3); font-size: 11px; }
    .wie__chip { display: inline-flex; align-items: center; padding: 0 7px; border-radius: 999px; font-size: 10.5px; line-height: 18px; white-space: nowrap;
      border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); color: var(--cc-text-2); }
    .wie__qa.mat-mdc-icon-button { width: 28px; height: 28px; padding: 2px; }
    .wie__qa mat-icon { font-size: 17px; width: 17px; height: 17px; }
    .wie__sec--feed { flex: 1 1 auto; min-height: 140px; }
    .wie__feed-wrap { position: relative; flex: 1; min-height: 0; display: flex; }
    .wie__feed { list-style: none; margin: 0; padding: 6px 8px; flex: 1; min-height: 120px; max-height: 340px; overflow: auto; border-radius: 10px;
      background: var(--surface-input, var(--lt-1a1f28, #1a1f28)); border: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); display: flex; flex-direction: column; gap: 3px;
      font-size: 12px; }
    .wie__entry { display: flex; align-items: flex-start; gap: 6px; line-height: 1.45; }
    .wie__entry-at { color: var(--cc-text-3); font-variant-numeric: tabular-nums; font-size: 11px; flex: none; padding-top: 1px; }
    .wie__entry-ico { font-size: 14px; width: 14px; height: 14px; flex: none; margin-top: 2px; color: var(--cc-text-3); }
    .wie__entry--log .wie__entry-ico { color: var(--lt-58a6ff, #58a6ff); }
    .wie__entry--err, .wie__entry--err .wie__entry-ico { color: var(--lt-f85149, #f85149); }
    .wie__entry-text { flex: 1; min-width: 0; overflow-wrap: anywhere; display: inline; }
    .wie__entry-text .wie__num { margin-right: 4px; font-size: 11.5px; }
    .wie__entry-detail { display: block; color: var(--cc-text-3); font-size: 11.5px; line-height: 1.4; }
    .wie__entry--say .wie__entry-text { color: var(--mat-sys-on-surface); }
    .wie__entry--say .wie__entry-ico { color: var(--lt-bc8cff, #bc8cff); }
    .wie__entry--say .wie__entry-detail { color: var(--cc-text-2); }
    .wie__entry--todo .wie__entry-ico { color: var(--lt-3fb950, #3fb950); }
    .wie__now-detail { display: block; color: var(--cc-text-2); font-size: 11.5px; line-height: 1.4; }
    .wie__md ::ng-deep p { display: inline; margin: 0; }
    .wie__md ::ng-deep a { color: var(--mat-sys-primary); }
    .wie__entry--empty { padding: 8px 2px; }
    .wie__jump { position: absolute; bottom: 8px; left: 50%; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 4px; border: 0; border-radius: 999px;
      padding: 3px 10px; font: inherit; font-size: 11.5px; cursor: pointer; background: var(--mat-sys-primary); color: var(--mat-sys-on-primary); box-shadow: 0 4px 14px rgb(var(--shade-rgb, 0 0 0) / calc(.3 * var(--shade-k, 1))); }
    .wie__jump mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .wie__foot { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; background: var(--surface-2, var(--lt-2e343f, #2e343f)); }
    .wie__foot .mat-mdc-button-base mat-icon { margin-right: 4px; }
    .wie__spacer { flex: 1; }

    /* Animações — só para quem não pediu menos movimento. */
    @media (prefers-reduced-motion: no-preference) {
      .wie__spin { animation: wie-spin 1.1s linear infinite; }
      .wie__pulse { animation: wie-fade 1.6s ease-in-out infinite; }
      .wie--live { animation: wie-glow 2.6s ease-in-out infinite; }
      .wie__bot--on mat-icon { animation: wie-bob 1.4s ease-in-out infinite; }
      .wie__bot--on::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid transparent;
        border-top-color: var(--wie-c); border-right-color: color-mix(in srgb, var(--wie-c) 40%, transparent); animation: wie-spin 1.2s linear infinite; }
      .wie__bot--wait::after { content: ''; position: absolute; inset: -3px; border-radius: 50%; border: 2px solid var(--wie-c); animation: wie-ring 1.8s ease-out infinite; }
      .wie__progress-run { animation: wie-slide 1.4s ease-in-out infinite; }
      .wie__task--running .wie__task-st, .wie__task--waiting.wie__task--current .wie__task-st { animation: wie-fade 1.6s ease-in-out infinite; }
      .wie__task--flash { animation: wie-flash 1.6s ease-out; }
      .wie__task--flash.wie__task--completed .wie__task-st mat-icon { animation: wie-pop .5s cubic-bezier(.2,1.6,.4,1); }
      .wie--celebrate { animation: wie-done 2.4s ease-out; }
      .wie--celebrate .wie__final-ico { animation: wie-pop .6s cubic-bezier(.2,1.6,.4,1); }
      .wie__entry:last-child { animation: wie-in .35s ease-out; }
    }
    @media (prefers-reduced-motion: reduce) { .wie__progress-fill, .wie__task { transition: none; } .wie__progress-run { display: none; } }
    @media (max-width: 560px) { .wie__task-label { display: none; } .wie__feed { max-height: 260px; } }
  `]
})
export class WorkItemExecutionComponent {
  readonly number = input.required<number>();
  readonly card = input<string | null>(null);
  readonly catalog = input<WorkItemCatalog | null>(null);
  /** 0094: sessão aberta pela aba "Relatado" — somente leitura (sem ações). */
  readonly readOnly = input(false);
  /** Pediu para abrir o modal do item. */
  readonly openDetails = output<number>();
  /** Item recarregado (a lista aproveita para atualizar a linha sem outro GET). */
  readonly itemChange = output<WorkItem>();
  /** Chegou pergunta/decisão/vez da pessoa (nova nesta sessão) — a Bancada recolhe o Especialista para dar espaço. */
  readonly needsYou = output<number>();
  /** A coluna do que precisa da pessoa abriu/fechou — a lista encolhe para a sessão ganhar largura. */
  readonly sideChange = output<boolean>();

  private api = inject(WorkItemsService);
  private actions = inject(WorkItemActionsService);
  private ws = inject(WsService);
  private dialog = inject(MatDialog);
  private browsers = inject(LiveBrowserService);
  /** 0095: navegador da skill aberto no executor DESTA máquina para este item (botão "Ver tela ao vivo"). */
  readonly browser = signal<LiveBrowserView | null>(null);
  private browserTimer: ReturnType<typeof setInterval> | null = null;
  /** Só quem é dono da execução procura o executor local (os outros nunca tocam no 127.0.0.1). */
  private readonly watchBrowser = computed(() => !this.readOnly() && this.live() && !!this.liveData()?.mine);
  private injector = inject(Injector);

  readonly item = signal<WorkItem | null>(null);
  readonly liveData = signal<WorkItemLive | null>(null);
  readonly error = signal<string | null>(null);
  readonly acting = signal(false);
  readonly busyTask = signal<number | null>(null);
  readonly flashed = signal<ReadonlySet<number>>(new Set());
  readonly celebrate = signal(false);
  readonly unseen = signal(false);
  private readonly now = signal(Date.now());

  /** Rodada 5: arquivos do item (chip "Arquivos (n)", ao vivo). */
  readonly files = new WorkItemFilesStore();
  readonly hasTicket = computed(() => this.files.files().some((f) => f.kind === 'ticket'));
  /** Destaque curto no chip quando chega arquivo novo. */
  readonly filesFlash = signal(false);
  private filesSeen = -1;
  private filesFlashTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly feedEl = viewChild<ElementRef<HTMLElement>>('feedEl');

  readonly num = formatWorkNumber;
  readonly executor = executorLabel;
  readonly requestLabel = requestStatusLabel;
  readonly actIcon = activityIcon;
  readonly taskLook = (t: WorkTask) => workTaskLookIn(this.item(), t);
  /** Card 79047: sub-tarefa da pessoa na vez dela (pelas dependências) — amarela, com as ações, mesmo ainda pendente. */
  readonly yourTurn = (t: WorkTask) => isYourTurn(this.item(), t);
  readonly kind = (t: WorkTask) => kindInfo(t.kind, this.catalog());
  /** Chamado na Bancada + 0091: PR/branch das entregas da sub-tarefa (senão os links do `output`), sem repetir um link dela. */
  readonly outLinks = (t: WorkTask) => taskExtraOutputLinks(this.item(), t);
  readonly prLabel = prStatusLabel;
  readonly actionLook = (a: WorkTaskAction) => TASK_ACTION_LABELS[a];
  readonly links = (t: WorkTask) => taskLinks(t);
  readonly linkIco = taskLinkIcon;
  readonly linkLook = taskLinkStatusLook;
  readonly ciLook = taskLinkCiLook;
  readonly changesLook = changesRequestedLook;
  readonly ticketLook = (a: TicketAction) => TICKET_ACTION_LABELS[a];
  readonly ticketActs = ticketTaskActions;
  readonly openTicket = (t: WorkTask) => { const c = currentTicket(t); return !!c && (c.status || 'open') === 'open'; };
  /** Chamado na Bancada: formulário "Anexar chamado" aberto numa sub-tarefa. */
  readonly ticketDraft = signal<{ task: number; url: string; title: string } | null>(null);
  /** "Já resolvi": sub-tarefa do Claude esperando a pessoa (a primeira) e a nota do que ela fez. */
  readonly resolvable = computed(() => waitingForResolve(this.item()));
  readonly canResolve = (t: WorkTask) => !this.readOnly() && canResolveWait(t);
  readonly resolveNote = signal('');
  /** "Já resolvi": área maior para escrever a nota (a compacta cresce sozinha até ~7 linhas). */
  readonly resolveWide = signal(false);
  /** Perguntas do plano do item enquanto ele espera a pessoa (lidas do plano a cada carga do item em espera). */
  private plans = inject(ExecutionPlanService);
  private readonly planQuestions = signal<ExecutionQuestion[]>([]);
  /** Card 78655: o plano do item em espera (divergência, motivo da espera da etapa) — a pendência da sub-tarefa parada. */
  private readonly planData = signal<ExecutionPlan | null>(null);
  readonly pendency = computed(() => taskPendency(this.planData(), this.resolvable()));

  /** Item de análise: o arquivo da análise (o que vai para a Timeline) e o texto dele, para abrir na sessão. */
  readonly analysisFile = computed(() => (isAnalysisItem(this.item()) ? pickAnalysisFile(this.files.files()) : null));
  readonly analysisText = signal<string | null>(null);
  readonly analysisError = signal<string | null>(null);
  private analysisKey: string | null = null;
  /** O que a pessoa escolheu ver (null = automático: a análise quando o Claude não está trabalhando). */
  private readonly chosenView = signal<SessionView | null>(null);
  readonly showAnalysis = computed(() => sessionView(this.chosenView(), !!this.analysisFile(), this.status()) === 'analysis');
  /** Respondidas nesta tela: continuam à vista (com a resposta) até o item sair da espera. */
  private readonly answeredHere = signal<ReadonlySet<string>>(new Set());
  private questionsSeq = 0;
  private questionsKey: string | null = null;
  readonly questionsShown = computed(() => {
    const here = this.answeredHere();
    return this.planQuestions()
      .filter((q) => q.status === 'open' || (q.status === 'answered' && here.has(q.id)))
      .sort((a, b) => a.order - b.order);
  });
  readonly waitingLabel = computed(() => {
    const t = (this.item()?.tasks ?? []).find((x) => x.status === 'waiting');
    return t ? this.num(t.number) : null;
  });

  readonly look = computed(() => (this.item() ? itemLook(this.item()) : itemStatusLook(this.status())));
  /** Card 78720: sub-tarefa da pessoa em que é a vez dela (validar em QA, aprovar...). */
  readonly personTurn = computed(() => (this.item()?.status === 'waiting' ? personTurnTask(this.item()) : null));
  /** Card 79047: o item espera o merge de PR aberto (os PRs, para o aviso). */
  readonly mergeWait = computed(() => {
    const t = this.item()?.status === 'waiting' ? mergeWaitTask(this.item()) : null;
    return t ? openPrTitles(t).join(', ') : '';
  });
  /** A vez da pessoa que aparece no quadro da direita (sem perguntas nem "Já resolvi" na frente). */
  readonly sideTurn = computed(() =>
    this.questionsShown().length && this.item()?.planId ? null : this.resolvable() ? null : this.personTurn());
  /**
   * Ações do quadro "É a sua vez": a principal (anexar/status do chamado ou a primeira ação da pessoa) e as outras.
   * Chamado aberto: o status vai pelo menu — concluir/falhar/pular ficam no detalhe da sub-tarefa (como na linha).
   */
  readonly turnActions = computed(() => {
    const it = this.item(), pt = this.sideTurn();
    if (!it || !pt || this.readOnly()) return null;
    const ticket = ticketTaskActions(it, pt);
    const attach = ticket.length === 1 && ticket[0] === 'attach';
    const menu = attach ? [] : ticket;
    const acts = this.openTicket(pt) ? [] : this.userActions(pt);
    const primary = attach || menu.length ? null : acts[0] ?? null;
    return { attach, menu, primary, rest: primary ? acts.slice(1) : acts };
  });
  /** Coluna da direita: o que precisa da pessoa (perguntas, destravar, a vez dela, o merge). */
  readonly sideShown = computed(() =>
    !!(this.questionsShown().length && this.item()?.planId) || !!this.resolvable() || !!this.personTurn() || !!this.mergeWait());
  /**
   * Assinatura do que pede uma decisão da pessoa agora (perguntas abertas, sub-tarefa para destravar, a vez dela) — muda
   * quando chega algo novo. O merge fica de fora: pode levar dias e não é motivo para mexer na tela.
   */
  private readonly needsYouKey = computed(() => {
    if (this.readOnly()) return '';
    const open = this.questionsShown().filter((q) => q.status === 'open').map((q) => q.id);
    if (open.length) return `q:${open.join(',')}`;
    const rt = this.resolvable();
    if (rt) return `r:${rt.number}`;
    const pt = this.personTurn();
    return pt ? `p:${pt.number}` : '';
  });
  readonly status = computed(() => this.item()?.status ?? (this.liveData()?.status as WorkItem['status'] | undefined) ?? null);
  readonly live = computed(() => isExecutingItem(this.status() ? { status: this.status()! } : null));
  readonly running = computed(() => this.status() === 'running' || this.status() === 'reverting');
  readonly waitingSomeone = computed(() => this.status() === 'waiting' || this.status() === 'queued');
  readonly botIcon = computed(() => {
    switch (this.status()) {
      case 'completed': return 'task_alt';
      case 'failed': return 'error_outline';
      case 'cancelled': return 'block';
      case 'reverted': case 'reverting': return 'undo';
      case 'queued': return 'hourglass_top';
      case 'waiting': return 'front_hand';
      default: return 'smart_toy';
    }
  });
  readonly progress = computed(() => {
    const it = this.item();
    return it ? itemProgress(it) : { done: 0, total: 0, pct: 0 };
  });
  /** Atividades vistas desde que a sessão abriu (o `/live` traz só as últimas; as antigas continuam no feed). */
  private readonly activities = signal<WorkItemLiveActivity[]>([]);
  readonly feed = computed<LiveFeedEntry[]>(() => {
    const live = this.liveData();
    return live ? buildLiveFeed({ ...live, recent: this.activities() }, MAX_ACTIVITY_HISTORY) : [];
  });
  /** Complemento da atividade atual ("Agora"), achado no histórico. */
  readonly nowDetail = computed(() => {
    const a = this.liveData()?.activity;
    if (!a) return null;
    return a.detail ?? this.activities().find((x) => x.at === a.at && x.label === a.label)?.detail ?? null;
  });
  readonly prs = computed(() => pullRequestLinks(this.item()));

  /** Sub-tarefa em foco: a que roda/espera; com o item vivo e nenhuma rodando, a próxima pendente. */
  readonly currentTask = computed<number | null>(() => {
    const it = this.item();
    if (!it) return null;
    const active = it.tasks.find((t) => t.status === 'running' || t.status === 'waiting');
    if (active) return active.number;
    return this.live() ? it.tasks.find((t) => t.status === 'pending')?.number ?? null : null;
  });

  readonly elapsed = computed(() => {
    const it = this.item();
    const r = this.liveData()?.request;
    const start = r?.startedAt || r?.claimedAt || it?.startedAt;
    if (!start) return '';
    const from = Date.parse(start);
    const end = this.live() ? this.now() : it?.completedAt ? Date.parse(it.completedAt) : NaN;
    return isNaN(from) || isNaN(end) ? '' : formatElapsed(Math.max(0, end - from));
  });

  readonly waitText = computed(() => {
    const r = this.liveData()?.request;
    if (!this.live() || !r || (r.status !== 'queued' && r.status !== 'claimed')) return null;
    return waitCodeLabel(r.waitCode);
  });

  /** Rodando sem heartbeat há mais de 2 min. */
  readonly quietFor = computed(() => {
    const r = this.liveData()?.request;
    if (!this.running() || r?.status !== 'running' || !r.lastHeartbeatAt) return null;
    const idle = this.now() - Date.parse(r.lastHeartbeatAt);
    return idle > QUIET_MS ? formatElapsed(idle) : null;
  });

  readonly finished = computed(() => {
    const it = this.item();
    if (!it || this.live() || it.status === 'pending') return null;
    const p = this.progress();
    const done = `${p.done} de ${p.total} sub-tarefa${p.total === 1 ? '' : 's'} concluída${p.total === 1 ? '' : 's'}`;
    const prs = this.prs().length;
    const extra = prs ? ` · ${prs} PR${prs > 1 ? 's' : ''} aberto${prs > 1 ? 's' : ''}` : '';
    switch (it.status) {
      case 'completed': return { tone: 'ok', icon: 'task_alt', title: 'Execução concluída', text: done + extra };
      case 'failed': return { tone: 'bad', icon: 'error_outline', title: 'A execução falhou', text: `${done}. Veja o que foi feito abaixo e execute de novo quando quiser.` };
      case 'cancelled': return { tone: 'muted', icon: 'block', title: 'Execução cancelada', text: (it.cancelReason ? `${it.cancelReason} · ` : '') + done };
      case 'reverted': return { tone: 'muted', icon: 'undo', title: 'Execução desfeita', text: 'As sub-tarefas concluídas foram desfeitas.' };
      default: return null;
    }
  });

  readonly canRun = computed(() => { const it = this.item(); return !!it && canExecute(it); });
  readonly canCancelIt = computed(() => { const it = this.item(); return !!it && canCancel(it); });
  readonly canUndoIt = computed(() => { const it = this.item(); return !!it && canUndo(it); });

  private current: number | null = null;
  private itemSeq = 0;
  private liveSeq = 0;
  private lastSignalAt = 0;
  private lastLoadAt = 0;
  private stick = true;
  private feedSize = 0;
  private stopLive: (() => void) | null = null;
  private liveCard: string | null = null;
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  private needsYouSent = '';
  private celebrateTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    registerWorkItemTypeIcons(inject(MatIconRegistry), inject(DomSanitizer));

    effect(() => {
      const n = this.number();
      untracked(() => { this.chosenView.set(null); this.start(n); });
    });

    // O texto da análise: busca de novo só quando o arquivo muda (outro arquivo ou regravado).
    effect(() => {
      const f = this.analysisFile();
      const n = this.number();
      const key = f ? `${n}|${f.id}|${f.updatedAt ?? f.createdAt ?? ''}` : null;
      untracked(() => {
        if (key === this.analysisKey) return;
        this.analysisKey = key;
        this.analysisError.set(null);
        if (!f) { this.analysisText.set(null); return; }
        this.api.fileContent(n, f).subscribe({
          next: (blob) => blob.text().then((t) => { if (this.analysisKey === key) this.analysisText.set(t.trim() || null); }),
          error: () => { if (this.analysisKey === key) this.analysisError.set('Não foi possível carregar a análise — abra pelo botão Arquivos.'); }
        });
      });
    });

    // 0095: enquanto a execução é minha e está viva, procura o navegador da skill no executor desta máquina.
    effect(() => {
      const on = this.watchBrowser();
      untracked(() => (on ? this.startBrowserWatch() : this.stopBrowserWatch()));
    });

    // Tempo real do card do item (o `[card]` ou, sem ele, o card que veio no item).
    effect(() => {
      const card = ((this.card() ?? '') || (this.item()?.cardNumber ?? '')).trim() || null;
      untracked(() => this.listen(card));
    });

    // Arquivos do item (o card do item quando não veio `[card]`).
    effect(() => {
      const n = this.number();
      const card = ((this.card() ?? '') || (this.item()?.cardNumber ?? '')).trim() || null;
      untracked(() => this.files.watch(n, card));
    });
    effect(() => {
      const count = this.files.count();
      const loaded = this.files.loaded();
      untracked(() => {
        if (!loaded) { this.filesSeen = -1; return; }
        if (this.filesSeen >= 0 && count > this.filesSeen) {
          this.filesFlash.set(true);
          if (this.filesFlashTimer) clearTimeout(this.filesFlashTimer);
          this.filesFlashTimer = setTimeout(() => this.filesFlash.set(false), 2400);
        }
        this.filesSeen = count;
      });
    });

    effect(() => {
      const on = this.sideShown();
      untracked(() => this.sideChange.emit(on));
    });

    // Pergunta/decisão nova para a pessoa: avisa uma vez por assinatura (a Bancada recolhe o Especialista).
    effect(() => {
      const key = this.needsYouKey();
      untracked(() => {
        if (!key || key === this.needsYouSent) return;
        this.needsYouSent = key;
        this.needsYou.emit(this.number());
      });
    });

    // Feed: rola sozinho só se a pessoa estiver no fim; senão mostra "Novas atividades".
    effect(() => {
      const size = this.feed().length;
      untracked(() => {
        if (size === this.feedSize) return;
        const grew = size > this.feedSize;
        this.feedSize = size;
        if (this.stick) afterNextRender(() => this.scrollToEnd(), { injector: this.injector });
        else if (grew) this.unseen.set(true);
      });
    });

    // Relógio do tempo decorrido + polling de segurança (só enquanto roda e sem evento recente).
    const tick = setInterval(() => {
      if (!this.live()) return;
      const t = Date.now();
      this.now.set(t);
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (!hidden && t - this.lastSignalAt >= POLL_IDLE_MS && t - this.lastLoadAt >= POLL_IDLE_MS) this.reload();
    }, 1000);

    // Pergunta nova/respondida no plano do item (mesmo grupo `execplan:{card}` do tempo real dos itens): relê as perguntas.
    this.ws.on(EXECUTION_PLAN_EVENT, this.onPlanEvent);

    inject(DestroyRef).onDestroy(() => {
      this.ws.off(EXECUTION_PLAN_EVENT, this.onPlanEvent);
      clearInterval(tick);
      this.stopLive?.();
      this.stopBrowserWatch();
      if (this.flashTimer) clearTimeout(this.flashTimer);
      if (this.celebrateTimer) clearTimeout(this.celebrateTimer);
      if (this.filesFlashTimer) clearTimeout(this.filesFlashTimer);
    });
  }

  // ── carga ────────────────────────────────────────────────────────────────────────────────────

  private start(n: number): void {
    if (n === this.current) return;
    this.current = n;
    this.item.set(null);
    this.liveData.set(null);
    this.activities.set([]);
    this.needsYouSent = '';
    this.browser.set(null);
    this.error.set(null);
    this.flashed.set(new Set());
    this.celebrate.set(false);
    this.unseen.set(false);
    this.resolveNote.set('');
    this.resolveWide.set(false);
    this.planQuestions.set([]);
    this.answeredHere.set(new Set());
    this.questionsKey = null;
    this.stick = true;
    this.feedSize = 0;
    if (n) this.reload();
  }

  reload(): void {
    const n = this.current;
    if (!n) return;
    this.lastLoadAt = Date.now();
    this.now.set(Date.now());
    const s1 = ++this.itemSeq;
    this.api.get(n).subscribe({
      next: (it) => {
        if (s1 !== this.itemSeq || n !== this.current) return;
        this.applyItem(it);
        this.error.set(null);
      },
      error: (e) => {
        if (s1 !== this.itemSeq || n !== this.current) return;
        if (!this.item()) this.error.set(e?.message || 'Não foi possível carregar o item.');
      }
    });
    const s2 = ++this.liveSeq;
    this.api.live(n).subscribe({
      next: (l) => {
        if (s2 !== this.liveSeq || n !== this.current) return;
        this.liveData.set(l ? { ...l, recent: l.recent ?? [], logs: l.logs ?? [] } : null);
        if (l) this.activities.update((prev) => mergeActivities(prev, l));
      },
      // Sem o `/live` (servidor antigo ou falha passageira): a sessão segue só com o item e o histórico dele.
      error: () => {}
    });
  }

  private applyItem(raw: WorkItem): void {
    const it: WorkItem = { ...raw, tasks: (raw.tasks ?? []).slice().sort((a, b) => a.order - b.order), links: raw.links ?? [] };
    const prev = this.item();
    if (prev && prev.number === it.number) {
      const changed = changedTaskNumbers(prev.tasks, it.tasks);
      if (changed.length) {
        this.flashed.set(new Set(changed));
        if (this.flashTimer) clearTimeout(this.flashTimer);
        this.flashTimer = setTimeout(() => this.flashed.set(new Set()), FLASH_MS);
      }
      if (isExecutingItem(prev) && it.status === 'completed') {
        this.celebrate.set(true);
        if (this.celebrateTimer) clearTimeout(this.celebrateTimer);
        this.celebrateTimer = setTimeout(() => this.celebrate.set(false), 2600);
      }
    }
    this.item.set(it);
    this.loadQuestions(it);
    // Sem `/live`: o histórico do próprio item alimenta o feed.
    const l = this.liveData();
    if (!l || (l as { _fallback?: boolean })._fallback) this.liveData.set(this.fallbackLive(it));
    this.itemChange.emit(it);
  }

  /** Item em espera com plano: lê as perguntas do plano (as abertas viram o quadro de respostas da sessão). */
  private loadQuestions(it: WorkItem): void {
    const seq = ++this.questionsSeq;
    if (!it.planId || it.status !== 'waiting') {
      this.questionsKey = null;
      this.planQuestions.set([]);
      this.planData.set(null);
      this.answeredHere.set(new Set());
      return;
    }
    // Só relê o plano quando o item mudou (o polling de 10 s do item em espera não vira um GET do plano a cada volta).
    const key = `${it.planId}|${it.updatedAt}|${this.waitingLabel()}`;
    if (key === this.questionsKey) return;
    this.questionsKey = key;
    const n = it.number;
    this.plans.get(it.planId).subscribe({
      next: (plan) => {
        if (seq !== this.questionsSeq || n !== this.current) return;
        this.planQuestions.set(plan?.questions ?? []);
        this.planData.set(plan ?? null);
      },
      error: () => { if (seq === this.questionsSeq) this.questionsKey = null; }
    });
  }

  private readonly onPlanEvent = (p: ExecutionPlanRealtimePayload): void => {
    const it = this.item();
    if (!it?.planId || p?.planId !== it.planId || !PLAN_WAIT_ACTIONS.has(p.action)) return;
    this.questionsKey = null;
    this.loadQuestions(it);
  };

  /** Divergência confirmada aqui: relê o plano e o item (o Claude retoma). */
  onPlanChanged(): void {
    this.questionsKey = null;
    this.reload();
  }

  /** Resposta confirmada: fica à vista com a resposta e o item recarrega (a sub-tarefa sai da espera quando o Claude seguir). */
  onAnswered(q: ExecutionQuestion): void {
    this.answeredHere.update((s) => new Set(s).add(q.id));
    this.planQuestions.update((list) => list.map((x) => (x.id === q.id ? { ...x, ...q } : x)));
    this.reload();
  }

  /** Feed montado só com o item (enquanto o `/live` não chega ou não existe). */
  private fallbackLive(it: WorkItem): WorkItemLive {
    const logs = (it.logs ?? []).slice(-50).map((x) => ({ at: x.at, kind: x.kind, text: x.text, taskNumber: x.taskNumber ?? null }));
    const activity = it.activity ? { label: it.activity, at: it.updatedAt } : null;
    return { number: it.number, status: it.status, request: null, activity, recent: [], logs, executorOnline: true, _fallback: true } as WorkItemLive;
  }

  private listen(card: string | null): void {
    if (card === this.liveCard) return;
    this.stopLive?.();
    this.stopLive = null;
    this.liveCard = card;
    if (!card) return;
    this.stopLive = listenWorkItems(this.ws, card, (p: WorkItemsUpdatedPayload | null) => {
      // Payload nulo = vários eventos juntos ou volta da conexão: recarrega. Senão só o item desta sessão.
      if (p && p.number && Number(p.number) !== this.current) return;
      this.lastSignalAt = Date.now();
      this.reload();
    }, LIVE_DEBOUNCE_MS);
  }

  // ── feed ─────────────────────────────────────────────────────────────────────────────────────

  onFeedScroll(): void {
    const el = this.feedEl()?.nativeElement;
    if (!el) return;
    this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    if (this.stick) this.unseen.set(false);
  }

  /** Análise × Execução (a escolha vale até trocar de item). Voltando à execução, o registro abre no fim. */
  setView(view: SessionView): void {
    this.chosenView.set(view);
    if (view === 'run') afterNextRender(() => this.scrollToEnd(), { injector: this.injector });
  }

  scrollToEnd(): void {
    const el = this.feedEl()?.nativeElement;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    this.stick = true;
    this.unseen.set(false);
  }

  entryIcon(e: LiveFeedEntry): string {
    if (e.source === 'activity') return activityIcon(e.tool);
    switch (e.kind) {
      case 'error': case 'failed': return 'error_outline';
      case 'status': return 'flag';
      case 'task': return 'checklist';
      case 'undo': return 'undo';
      default: return 'notes';
    }
  }

  ago(at: string | null | undefined): string {
    if (!at) return '';
    const ms = this.now() - Date.parse(at);
    if (isNaN(ms)) return '';
    return ms < 5000 ? 'agora' : `há ${formatElapsed(ms)}`;
  }

  // ── sub-tarefas ──────────────────────────────────────────────────────────────────────────────

  /**
   * "Aguardando você" quando a sub-tarefa é do usuário e chegou a vez dela; com chamado aberto, "Aguardando o chamado";
   * etapa de PR pendente com PR aberto/mesclado mostra o PR no lugar de "Pendente".
   */
  taskLabel(t: WorkTask): string {
    if (isTaskScheduled(t)) return workTaskLook(t).label;
    if (t.status === 'waiting' && this.openTicket(t)) return 'Aguardando o chamado';
    if (t.status === 'waiting' && openPrTitles(t).length) return 'Aguardando o merge';
    if (this.yourTurn(t)) return 'Aguardando você';
    if (canResolveWait(t)) return 'Aguardando você';
    return taskPrHint(t) ?? taskStatusLook(t.status).label;
  }

  /** Texto do chip do link: título (ou "Chamado"/"PR"). */
  linkText(l: WorkTaskLink): string {
    return (l.title ?? '').trim() || (l.kind === 'ticket' ? 'Chamado' : l.kind === 'pr' ? 'PR' : 'Link');
  }

  taskIcon(t: WorkTask): string {
    if (isTaskScheduled(t)) return workTaskLook(t).icon;
    if (this.yourTurn(t) || canResolveWait(t)) return 'front_hand';
    return taskStatusLook(t.status).icon;
  }

  /** Ações da sub-tarefa do usuário: em espera/andamento/falha sempre; pendente só quando é a vez dela. */
  userActions(t: WorkTask): WorkTaskAction[] {
    if (t.executor !== 'user') return t.status === 'failed' ? userTaskActions(t) : [];
    if (t.status === 'pending' && t.number !== this.currentTask() && !this.yourTurn(t)) return [];
    return userTaskActions(t);
  }

  // ── 0095: tela ao vivo ─────────────────────────────────────────────────────────────────────────

  private startBrowserWatch(): void {
    if (this.browserTimer) return;
    void this.probeBrowser();
    this.browserTimer = setInterval(() => void this.probeBrowser(), BROWSER_POLL_MS);
  }

  private stopBrowserWatch(): void {
    if (this.browserTimer) clearInterval(this.browserTimer);
    this.browserTimer = null;
    this.browser.set(null);
  }

  private async probeBrowser(): Promise<void> {
    if (typeof document !== 'undefined' && document.hidden && !this.browser()) return;
    const list = await this.browsers.list();
    if (!this.browserTimer) return;
    const it = this.item();
    const card = ((this.card() ?? '') || (it?.cardNumber ?? '')).trim() || null;
    const s = pickBrowserSession(list, card, this.liveData()?.request?.workerName, (it?.tasks ?? []).map((t) => t.number));
    if (!s || !list) {
      if (this.browser()) this.browser.set(null);
      return;
    }
    const url = browserStreamUrl(list, s);
    const cur = this.browser();
    if (cur?.url !== url || cur.session.task !== s.task || cur.session.label !== s.label) this.browser.set({ session: s, url });
  }

  openBrowser(): void {
    const data: LiveBrowserDialogData = { itemNumber: this.number(), title: this.item()?.title ?? null, view: this.browser.asReadonly() };
    this.dialog.open(LiveBrowserDialogComponent, workDialogConfig(data, '1100px'));
  }

  openFiles(): void {
    const it = this.item();
    const card = ((this.card() ?? '') || (it?.cardNumber ?? '')).trim();
    if (card) this.actions.openFiles(card, this.number(), it?.title ?? null);
  }

  openTask(item: WorkItem, t: WorkTask): void {
    const card = (this.card() ?? '') || item.cardNumber;
    if (card) this.actions.openTask(card, item, t.number, this.catalog());
  }

  // ── chamado na Bancada ───────────────────────────────────────────────────────────────────────

  startTicket(t: WorkTask): void {
    this.ticketDraft.set({ task: t.number, url: '', title: '' });
  }

  draftField(field: 'url' | 'title', value: string): void {
    const d = this.ticketDraft();
    if (d) this.ticketDraft.set({ ...d, [field]: value ?? '' });
  }

  async saveTicket(t: WorkTask): Promise<void> {
    const d = this.ticketDraft();
    if (!d || d.task !== t.number || !d.url.trim() || this.busyTask() === t.number) return;
    this.busyTask.set(t.number);
    const it = await this.actions.attachTicket(t, d.url.trim(), d.title.trim() || null);
    this.busyTask.set(null);
    if (it) { this.ticketDraft.set(null); this.afterTicket(it); }
  }

  async ticketAct(t: WorkTask, a: TicketAction): Promise<void> {
    if (a === 'attach') { this.startTicket(t); return; }
    this.busyTask.set(t.number);
    const it = await this.actions.setTicketStatus(t, a, currentTicket(t)?.id ?? null);
    this.busyTask.set(null);
    if (it) this.afterTicket(it);
  }

  /** O endpoint devolve o item atualizado: aplica na hora (sem item na resposta, recarrega). */
  afterTicket(it: WorkItem | null | undefined): void {
    if (it && it.number === this.current && Array.isArray(it.tasks)) this.applyItem(it);
    else this.reload();
  }

  /** "Já resolvi": a sub-tarefa volta a andar e o item entra na fila de novo (item de plano: o "Já resolvi" da etapa). */
  async resolve(t: WorkTask): Promise<void> {
    if (this.busyTask() === t.number) return;
    this.busyTask.set(t.number);
    const it = await this.actions.resolveTask(t, this.resolveNote());
    this.busyTask.set(null);
    if (!it) return;
    this.resolveNote.set('');
    this.resolveWide.set(false);
    this.afterTicket(it);
  }

  onResolveInput(el: HTMLTextAreaElement): void {
    this.resolveNote.set(el.value);
    this.fitResolve(el);
  }

  toggleResolveWide(el: HTMLTextAreaElement): void {
    this.resolveWide.update((v) => !v);
    // Depois da classe aplicada: a altura parte do mínimo do modo novo.
    setTimeout(() => { this.fitResolve(el); el.focus(); });
  }

  /** A nota cresce com o texto até o limite do CSS (compacta ~7 linhas; aberta metade da tela) e rola dali em diante. */
  private fitResolve(el: HTMLTextAreaElement): void {
    const css = getComputedStyle(el);
    const min = parseFloat(css.minHeight) || 34;
    const max = parseFloat(css.maxHeight) || 140;
    el.style.height = 'auto';
    const h = Math.min(Math.max(el.scrollHeight + 2, min), max);
    el.style.height = `${h}px`;
    el.style.overflowY = el.scrollHeight + 2 > max ? 'auto' : 'hidden';
  }

  async taskAct(t: WorkTask, a: WorkTaskAction): Promise<void> {
    this.busyTask.set(t.number);
    const ok = await this.actions.taskAction(t, a);
    this.busyTask.set(null);
    if (ok) this.reload();
  }

  // ── ações do item ────────────────────────────────────────────────────────────────────────────

  async execute(): Promise<void> {
    const it = this.item();
    if (!it) return;
    if (await this.act(() => this.actions.execute(it))) {
      this.item.set({ ...it, status: 'queued' });
      this.reload();
    }
  }

  async cancel(): Promise<void> {
    const it = this.item();
    if (it && (await this.act(() => this.actions.cancel(it)))) this.reload();
  }

  async undo(): Promise<void> {
    const it = this.item();
    if (it && (await this.act(() => this.actions.undo(it)))) this.reload();
  }

  private async act(fn: () => Promise<boolean>): Promise<boolean> {
    this.acting.set(true);
    try { return await fn(); } finally { this.acting.set(false); }
  }
}
