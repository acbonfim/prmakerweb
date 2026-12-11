import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DomSanitizer } from '@angular/platform-browser';
import { map } from 'rxjs';
import { WorkItemsService, WorkItemSearchHit } from '../../services/work-items.service';
import { ExecutionPlanService } from '../../services/execution-plan.service';
import { WsService } from '../../services/ws.service';
import { ExecutionPlanSummary } from '../execution-plan/execution-plan.model';
import { planTerms } from '../execution-plan/plan-terms';
import { registerWorkItemTypeIcons, CaseCardType } from '../../helpers/work-item-type-icons';
import { WiTypeIconComponent } from './wi-type-icon.component';
import {
  TASK_ACTION_LABELS,
  WorkItem,
  WorkItemCatalog,
  WorkItemFilter,
  WorkItemRelated,
  WorkTask,
  WorkTaskAction,
  SCHEDULE_COLOR,
  RECURRING_COLOR,
  awaitsSchedule,
  canCancel,
  canExecute,
  formatSchedule,
  canResolveWait,
  canUndo,
  executingNumbers,
  executorLabel,
  formatWorkNumber,
  isExecutingItem,
  claudeItems,
  type ClaudeItems,
  isItemBusy,
  isOpenItem,
  itemProgress,
  itemLook,
  itemStatusLook,
  waitsForPerson,
  kindInfo,
  matchesFilter,
  matchesSearch,
  originIcon,
  originLabel,
  relatedSourceIcon,
  relatedSourceLabel,
  sortByCreation,
  workTaskLookIn,
  isYourTurn,
  mergeWaitTask,
  userTaskActions,
  ticketTaskActions,
  currentTicket,
  TICKET_ACTION_LABELS,
  type TicketAction
} from './work-item.model';
import { WorkItemActionsService } from './work-item-actions.service';
import { WorkTaskControlsComponent } from './work-task-controls.component';
import { WorkItemDialogComponent, WorkItemDialogData, WorkItemDialogResult } from './work-item-dialog.component';
import { workDialogConfig } from './work-dialog-config';
import { listenWorkItems } from './work-items-live';
import { WorkItemExecutionComponent } from './work-item-execution.component';

const FILTERS: { key: WorkItemFilter; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'open', label: 'Abertos' },
  { key: 'done', label: 'Concluídos' },
  { key: 'cancelled', label: 'Cancelados' }
];

const EXPANDED_KEY = (card: string) => `wi-expanded:${card}`;

/**
 * 0085: lista dos itens de trabalho do card (aba "Itens de trabalho" da Bancada). Cada item é uma linha expansível
 * com as sub-tarefas; executar/editar/cancelar/desfazer por item (itens rodam em paralelo — cada botão é
 * independente); título → modal do item; sub-tarefa → modal da sub-tarefa. Tempo real pelo grupo `execplan:{card}`
 * (`workItemsUpdated` é só sinal: refaz o GET). Expansão guardada por card no sessionStorage.
 *
 * Ajustes 0085 — **modo execução**: o play (▶) de um item (ou um item já na fila/rodando ao carregar) divide a lista:
 * à esquerda os itens (os em execução no topo, com animação de "trabalhando"), à direita a sessão de execução
 * (`app-work-item-execution`), com abas quando há vários itens rodando. A sessão fecha (volta à lista inteira) e reabre
 * pelo botão "Sessão de execução" da barra. Abaixo de 1024 px (ou com a lista estreita) a sessão fica em cima da lista.
 *
 * Card 77988 — **itens da análise**: com a análise mais recente concluída e sem plano de implementação/correção (a pessoa
 * respondeu "só a análise por enquanto"), um aviso no topo oferece "Criar e iniciar" / "Criar sem iniciar" — o Claude do
 * tratamento monta o plano (que vira o item de trabalho) pela fila (`ExecutionQueue/card/{card}/delivery`).
 *
 * API pública: `[card]`, `[cardType]` ('bug' | 'user-story' | 'epic' — 0099, padrão do item novo), `[openItem]` (número — abre o modal
 * do item; vem do `?item=`), `[openSessionOf]` (número — abre a sessão de execução do item), `(countChange)` (quantidade de itens do card a cada carga), `(executingChange)` (números
 * dos itens em execução — na fila, rodando, esperando ou desfazendo — a cada mudança). O ícone do item é o do **tipo do item** (rodada 4).
 */
@Component({
  selector: 'app-work-item-list',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatMenuModule, MatTooltipModule, WorkItemExecutionComponent, WiTypeIconComponent, WorkTaskControlsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wil">
      <div class="wil__bar">
        <!-- Ações e filtros à esquerda (na linha dos itens); à direita o que a tela de fora projeta (horas do card, situação e
             sugestões na Bancada). -->
        <div class="wil__tools">
          @if (!readOnly()) {
            <button mat-flat-button color="primary" class="wil__new wil__icon-btn" data-tour="wi-new" (click)="create()" [disabled]="!card()"
                    matTooltip="Novo item" aria-label="Novo item"><mat-icon>add</mat-icon></button>
            <button mat-stroked-button class="wil__ask wil__icon-btn" (click)="askSpecialist()" [disabled]="!card()"
                    matTooltip="Pedir ao especialista — ele monta o item pelas regras do PRMake" aria-label="Pedir ao especialista">
              <mat-icon>psychology</mat-icon>
            </button>
          }
          <button mat-icon-button class="wil__filter" [class.on]="filter() !== 'all'" [matMenuTriggerFor]="filterMenu"
                  [matTooltip]="'Filtrar por status — ' + filterLabel()" [attr.aria-label]="'Filtrar por status: ' + filterLabel()">
            <mat-icon>filter_list</mat-icon>
            @if (filter() !== 'all') { <i class="wil__filter-dot" aria-hidden="true"></i> }
          </button>
          <mat-menu #filterMenu="matMenu" class="app-menu" xPosition="after">
            @for (f of filters; track f.key) {
              <button mat-menu-item type="button" role="menuitemradio" [attr.aria-checked]="filter() === f.key" [class.wil__menu--on]="filter() === f.key" (click)="filter.set(f.key)">
                <span>{{ f.label }} <small class="wil__menu-n">{{ counts()[f.key] }}</small></span>
              </button>
            }
          </mat-menu>
          <label class="wil__search" [class.on]="query()" matTooltip="Filtrar pelo número (#742 — também acha pelo número de uma sub-tarefa) ou pelo título" matTooltipShowDelay="600">
            <mat-icon class="wil__search-ico">search</mat-icon>
            <input type="text" inputmode="search" autocomplete="off" placeholder="Nº ou título" aria-label="Filtrar itens pelo número ou pelo título"
                   [value]="query()" (input)="query.set($any($event.target).value)" (keydown.escape)="query.set('')" />
            @if (query()) {
              <button type="button" class="wil__search-x" (click)="query.set('')" aria-label="Limpar a busca"><mat-icon>close</mat-icon></button>
            }
          </label>
          <button mat-icon-button (click)="expandAll()" matTooltip="Expandir todos" aria-label="Expandir todos" [disabled]="!items().length"><mat-icon>unfold_more</mat-icon></button>
          <button mat-icon-button (click)="collapseAll()" matTooltip="Recolher todos" aria-label="Recolher todos" [disabled]="!items().length"><mat-icon>unfold_less</mat-icon></button>
          @if (!sessionVisible() && (sessionTabs().length || executing().length)) {
            <button mat-stroked-button class="wil__reopen" (click)="openSession()" matTooltip="Reabrir a sessão de execução ao lado da lista">
              <mat-icon [class.wil__bot]="executing().length">smart_toy</mat-icon>Sessão de execução
              @if (executing().length) { <small class="wil__reopen-n">{{ executing().length }}</small> }
            </button>
          }
        </div>
        <div class="wil__bar-end"><ng-content select="[wilBarEnd]"></ng-content></div>
      </div>

      @if (loadError()) {
        <div class="wil__msg wil__msg--err"><mat-icon>error_outline</mat-icon><span>{{ loadError() }}</span><button mat-button (click)="load()">Tentar de novo</button></div>
      }

      @if (source() === 'related') {
        <div class="wil__addrel">
          <label class="wil__search wil__addrel-field" [class.on]="relatedQuery()">
            <mat-icon class="wil__search-ico">add_link</mat-icon>
            <input type="text" inputmode="search" autocomplete="off" placeholder="Relacionar item de outro card (nº ou título)"
                   aria-label="Buscar item para relacionar" [value]="relatedQuery()"
                   (input)="onRelatedQuery($any($event.target).value)" (keydown.escape)="onRelatedQuery('')" />
            @if (relatedSearching()) { <mat-icon class="wil__spin wil__addrel-busy">autorenew</mat-icon> }
            @else if (relatedQuery()) { <button type="button" class="wil__search-x" (click)="onRelatedQuery('')" aria-label="Limpar"><mat-icon>close</mat-icon></button> }
          </label>
          @if (relatedQuery().trim() && relatedHits().length) {
            <ul class="wil__addrel-hits">
              @for (h of relatedHits(); track h.number) {
                <li>
                  <button type="button" class="wil__addrel-hit" (click)="addRelated(h)" [disabled]="addingRelated()">
                    <span class="wil__num">{{ num(h.itemNumber) }}</span>
                    <span class="wil__addrel-title">{{ h.kind === 'task' ? h.itemTitle : h.title }}</span>
                    <span class="wil__addrel-card">card {{ h.cardNumber }}</span>
                    @if (h.kind === 'task') { <span class="wil__addrel-task">sub-tarefa {{ num(h.number) }}</span> }
                    <mat-icon class="wil__addrel-add">add</mat-icon>
                  </button>
                </li>
              }
            </ul>
          } @else if (relatedQuery().trim() && !relatedSearching()) {
            <p class="wil__msg">Nenhum item encontrado para "{{ relatedQuery().trim() }}".</p>
          }
        </div>
      }

      <div class="wil__layout" [class.wil__layout--split]="sessionVisible()" [class.wil__layout--side]="wide()" [class.wil__layout--fill]="wide()"
           [class.wil__layout--focus]="sessionFocus()">
      @if (sessionVisible()) {
        <aside class="wil__session" aria-label="Sessão de execução">
          <div class="wil__session-bar">
            <mat-icon class="wil__session-ico" [class.wil__bot]="executing().length">smart_toy</mat-icon>
            <span class="wil__session-title">Sessão de execução</span>
            <span class="wil__spacer"></span>
            <button mat-icon-button class="wil__session-close" (click)="closeSession()" matTooltip="Fechar a sessão (volta à lista inteira)" aria-label="Fechar a sessão de execução">
              <mat-icon>close_fullscreen</mat-icon>
            </button>
          </div>
          @if (sessionTabs().length > 1) {
            <div class="wil__tabs" role="tablist" aria-label="Itens em execução">
              @for (n of sessionTabs(); track n) {
                <div class="wil__tab" role="tab" [class.on]="activeTab() === n" [attr.aria-selected]="activeTab() === n" [class.wil__tab--live]="isLiveNumber(n)">
                  <button class="wil__tab-main" (click)="activeTab.set(n)" [matTooltip]="tabTitle(n)">
                    <mat-icon [style.color]="tabLook(n).color" [class.wil__spin]="tabLook(n).spin && !isRunningNumber(n)" [class.wil__bot]="isRunningNumber(n)">{{ isRunningNumber(n) ? 'smart_toy' : tabLook(n).icon }}</mat-icon>
                    <span class="wil__num">{{ num(n) }}</span><span class="wil__tab-title">{{ tabShortTitle(n) }}</span>
                  </button>
                  <button class="wil__tab-x" (click)="closeTab(n)" [attr.aria-label]="'Fechar a sessão do ' + num(n)" matTooltip="Tirar da sessão"><mat-icon>close</mat-icon></button>
                </div>
              }
            </div>
          }
          @if (activeTab(); as n) {
            <app-work-item-execution class="wil__exec" [number]="n" [card]="card() ?? null" [catalog]="catalog()" [readOnly]="readOnly()"
                                     (openDetails)="openItemDialog($event)" (itemChange)="mergeItem($event)" (needsYou)="needsYou.emit($event)" (sideChange)="sessionFocus.set($event)" />
          }
        </aside>
      }
      <div class="wil__main">
      @if (analysisDone() && !loading()) {
        <div class="wil__deliver" role="status">
          <mat-icon class="wil__deliver-ico">lightbulb</mat-icon>
          <p><b>A análise terminou sem os itens de {{ terms().fix }}.</b>
            <span>O Claude monta o {{ terms().fixPlanLower }} com a solução decidida na análise — ele vira o item de trabalho.</span></p>
          <div class="wil__deliver-actions">
            <button mat-flat-button color="primary" (click)="fromAnalysis(true)" [disabled]="delivering()"
                    matTooltip="Monta o plano e já começa a executar"><mat-icon>play_arrow</mat-icon>Criar e iniciar</button>
            <button mat-stroked-button (click)="fromAnalysis(false)" [disabled]="delivering()"
                    matTooltip="Monta o plano e deixa pausado — você inicia pelo Executar do item"><mat-icon>playlist_add</mat-icon>Criar sem iniciar</button>
          </div>
        </div>
      }
      @if (loading() && !items().length) {
        <div class="wil__msg"><mat-icon class="wil__spin">autorenew</mat-icon>Carregando itens…</div>
      } @else if (!items().length && !loadError()) {
        @if (source() === 'related') {
          <div class="wil__empty">
            <mat-icon class="wil__empty-ico">hub</mat-icon>
            <p><b>Nenhum item relatado.</b><br>
              <span>Relacione um item de outro card mencionando <code>#n</code> na conversa do especialista (ou no plano/Timeline), ou adicione pelo campo acima.</span></p>
          </div>
        } @else {
          <div class="wil__empty">
            <mat-icon class="wil__empty-ico">checklist</mat-icon>
            @if (cardType() === 'epic') {
              <p><b>Nenhuma tarefa de gestão neste épico.</b><br>
                <span>Tarefas de gestão são entregas com sub-tarefas (consultar o DevOps, relatório, duplicados, entendimento, RCA, PDF, criar e mover cards…) que o Claude executa — várias em paralelo.</span></p>
            } @else {
              <p><b>Nenhum item de trabalho neste card.</b><br>
                <span>Itens são entregas com sub-tarefas (branch, cherry-pick, código, PR, estado no DevOps…) que o Claude executa — vários em paralelo.</span></p>
            }
            <div class="wil__empty-actions">
              <button mat-flat-button color="primary" (click)="create()" [disabled]="!card()"><mat-icon>add</mat-icon>Novo item</button>
              @if (correctionPlan(); as p) {
                <button mat-stroked-button (click)="generateFromPlan(p)" [disabled]="generating()">
                  <mat-icon>account_tree</mat-icon>{{ generating() ? 'Gerando…' : 'Gerar itens a partir do plano' }}
                </button>
              }
            </div>
          </div>
        }
      } @else {
        @if (!visible().length) {
          <div class="wil__msg">
            @if (query().trim()) {
              Nenhum item com "{{ query().trim() }}"{{ filter() === 'all' ? '' : ' neste filtro' }}.
              <button mat-button (click)="query.set('')">Limpar a busca</button>
            } @else { Nenhum item neste filtro. }
          </div>
        }
        <ul class="wil__list">
          @for (it of visible(); track it.id) {
            <li class="wil__item" [class.wil__item--live]="isLive(it)" [class.wil__item--active]="sessionVisible() && activeTab() === it.number" [class.wil__item--open]="isExpanded(it.number)" [class.wil__item--dim]="it.status === 'cancelled' || it.status === 'reverted'">
              <div class="wil__row">
                <button class="wil__chev" (click)="toggle(it.number)" [attr.aria-expanded]="isExpanded(it.number)"
                        [attr.aria-label]="(isExpanded(it.number) ? 'Recolher ' : 'Expandir ') + num(it.number)" [disabled]="!it.tasks.length">
                  <mat-icon>{{ isExpanded(it.number) ? 'expand_more' : 'chevron_right' }}</mat-icon>
                </button>
                <app-wi-type-icon class="wil__type" [type]="it.type" [catalog]="catalog()" />
                <button class="wil__title" (click)="openItemDialog(it.number, it)" [title]="it.title">
                  <span class="wil__num">{{ num(it.number) }}</span><span class="wil__title-text">{{ it.title }}</span>
                </button>
                @if (source() === 'related') {
                  <span class="wil__chip wil__relcard" matTooltip="Card de origem deste item"><mat-icon>style</mat-icon>card {{ it.cardNumber }}</span>
                }
                <div class="wil__meta">
                  <span class="wil__chip" [matTooltip]="'Origem: ' + origin(it.origin)"><mat-icon>{{ originIco(it.origin) }}</mat-icon>{{ origin(it.origin) }}</span>
                  <span class="wil__status" [style.color]="look(it).color"><mat-icon [class.wil__spin]="look(it).spin" [class.cime-bob]="look(it).bob">{{ look(it).icon }}</mat-icon>{{ look(it).label }}</span>
                  @if (progress(it); as p) {
                    @if (p.total) {
                      <span class="wil__prog" [matTooltip]="p.done + ' de ' + p.total + ' sub-tarefas'">
                        <span class="wil__bar-track"><span class="wil__bar-fill" [style.width.%]="p.pct" [style.background]="look(it).color"></span></span>
                        <span class="wil__prog-num">{{ p.done }}/{{ p.total }}</span>
                      </span>
                    }
                  }
                  <span class="wil__actions">
                    @if (!readOnly()) {
                      @if (isLive(it)) {
                        <button class="wil__running" (click)="showSession(it.number)" [matTooltip]="(it.activity || look(it).label) + ' — ver a sessão de execução'"
                                [attr.aria-label]="'Ver a sessão de execução do ' + num(it.number)">
                          <mat-icon [class.wil__bot]="busy(it)">{{ it.status === 'waiting' ? 'front_hand' : 'smart_toy' }}</mat-icon>
                          <span class="wil__running-text">{{ it.activity || (it.status === 'queued' ? 'Na fila' : it.status === 'reverting' ? 'Desfazendo' : it.status === 'waiting' ? (waitsForYou(it) ? 'Aguardando você' : waitsForMerge(it) ? 'Aguardando o merge' : 'Aguardando') : 'Executando') }}</span>
                        </button>
                      } @else {
                        <button mat-icon-button class="wil__play" data-tour="wi-run" (click)="execute(it)" [disabled]="!canRun(it) || pending().has(it.number)"
                                [matTooltip]="runTip(it)"
                                [attr.aria-label]="'Executar ' + num(it.number)">
                          <mat-icon>play_arrow</mat-icon>
                        </button>
                      }
                      @if (it.recurrence) {
                        <button mat-icon-button class="wil__runs" (click)="openRuns(it)" [matTooltip]="runsTip(it)" aria-label="Histórico de execuções"><mat-icon>history</mat-icon></button>
                      }
                      @if (it.editable) {
                        <button mat-icon-button (click)="edit(it)" matTooltip="Editar" aria-label="Editar" [disabled]="pending().has(it.number)"><mat-icon>edit</mat-icon></button>
                      }
                      <button mat-icon-button [matMenuTriggerFor]="menu" aria-label="Mais ações" [disabled]="pending().has(it.number)"><mat-icon>more_horiz</mat-icon></button>
                      <mat-menu #menu="matMenu" xPosition="before">
                        @if (it.startedAt || isLive(it)) { <button mat-menu-item (click)="showSession(it.number)"><mat-icon>smart_toy</mat-icon>Ver sessão de execução</button> }
                        @if (it.recurrence) { <button mat-menu-item (click)="openRuns(it)"><mat-icon [style.color]="orange">history</mat-icon>Histórico de execuções</button> }
                        @if (canScheduleIt(it)) {
                          <button mat-menu-item (click)="schedule(it)"><mat-icon [style.color]="lilac">alarm</mat-icon>{{ scheduled(it) ? 'Alterar agendamento…' : 'Agendar…' }}</button>
                        }
                        <button mat-menu-item (click)="duplicate(it)"><mat-icon>content_copy</mat-icon>Criar novo a partir deste</button>
                        @if (canCancelIt(it)) { <button mat-menu-item (click)="cancel(it)"><mat-icon>stop_circle</mat-icon>Cancelar…</button> }
                        @if (canUndoIt(it)) { <button mat-menu-item (click)="undo(it)"><mat-icon>undo</mat-icon>Desfazer</button> }
                        @if (it.planId) { <button mat-menu-item (click)="openPlan(it.number)"><mat-icon>account_tree</mat-icon>Abrir plano</button> }
                      </mat-menu>
                    } @else if (source() === 'related') {
                      @if (it.recurrence) {
                        <button mat-icon-button class="wil__runs" (click)="openRuns(it)" [matTooltip]="runsTip(it)" aria-label="Histórico de execuções"><mat-icon>history</mat-icon></button>
                      }
                      @if (relMeta(it.number); as rel) {
                        <span class="wil__chip wil__relsrc" [matTooltip]="rel.context || 'Relatado ' + relLabel(rel.source)"><mat-icon>{{ relIcon(rel.source) }}</mat-icon>{{ relLabel(rel.source) }}</span>
                      }
                      <button mat-icon-button class="wil__relx" (click)="removeRelated(it)" matTooltip="Remover o relatado" aria-label="Remover o relatado"><mat-icon>link_off</mat-icon></button>
                    }
                  </span>
                </div>
              </div>
              @if (busy(it)) { <span class="wil__livebar" aria-hidden="true"></span> }
              @if (isExpanded(it.number) && it.tasks.length) {
                <ol class="wil__tasks">
                  @for (t of it.tasks; track t.id) {
                    <li class="wil__task" [class.wil__task--you]="isYourTurn(it, t)" [class.wil__task--cited]="source() === 'related' && relMeta(it.number)?.matchedTaskNumber === t.number">
                      <mat-icon class="wil__task-st" [style.color]="taskLook(t, it).color" [class.wil__spin]="taskLook(t, it).spin" [matTooltip]="taskLook(t, it).label">{{ taskLook(t, it).icon }}</mat-icon>
                      <button class="wil__task-main" (click)="openTask(it, t)" [title]="t.title">
                        <span class="wil__num">{{ num(t.number) }}</span>
                        <mat-icon class="wil__task-kind" [matTooltip]="kind(t).label">{{ kind(t).icon }}</mat-icon>
                        <span class="wil__task-title">{{ t.title }}</span>
                      </button>
                      <span class="wil__task-st-label" [style.color]="taskLook(t, it).color">{{ taskLook(t, it).label }}</span>
                      <span class="wil__chip wil__chip--exec">{{ executor(t.executor, t.kind) }}</span>
                      @if (!readOnly()) {
                        <!-- 0113: o chamado (de quem quer que seja a sub-tarefa) também se marca daqui -->
                        @if (ticketActs(it, t); as ta) {
                          @if (ta.length) {
                            <button mat-icon-button class="wil__qa" [matMenuTriggerFor]="wilTicketMenu" [matMenuTriggerData]="{ it: it, t: t, acts: ta }"
                                    [disabled]="pendingTask() === t.number" matTooltip="Chamado — marcar como resolvido conclui a sub-tarefa"
                                    [attr.aria-label]="'Chamado ' + num(t.number)"><mat-icon>confirmation_number</mat-icon></button>
                          }
                        }
                        @if (canResolve(t)) {
                          <button mat-icon-button class="wil__qa" (click)="resolve(it, t)" [disabled]="pendingTask() === t.number"
                                  matTooltip="Já resolvi — o Claude continua (na sessão de execução dá para dizer o que você fez)"
                                  [attr.aria-label]="'Já resolvi ' + num(t.number)"><mat-icon>lock_open</mat-icon></button>
                        }
                        @for (a of quick(t); track a) {
                          <button mat-icon-button class="wil__qa" (click)="taskAct(t, a)" [disabled]="pendingTask() === t.number"
                                  [matTooltip]="actionLook(a).label" [attr.aria-label]="actionLook(a).label + ' ' + num(t.number)"><mat-icon>{{ actionLook(a).icon }}</mat-icon></button>
                        }
                      }
                      <!-- Card 78680: mover / pausar / cancelar só esta (relatado: só leitura) -->
                      <app-work-task-controls [item]="it" [task]="t" [readOnly]="readOnly() || source() === 'related'" (changed)="load(true)" />
                    </li>
                  }
                </ol>
              }
            </li>
          }
        </ul>
        <mat-menu #wilTicketMenu="matMenu">
          <ng-template matMenuContent let-it="it" let-t="t" let-acts="acts">
            @for (a of acts; track a) {
              <button mat-menu-item (click)="ticketAct(it, t, a)"><mat-icon>{{ ticketLook(a).icon }}</mat-icon>{{ ticketLook(a).label }}</button>
            }
          </ng-template>
        </mat-menu>
      }
      </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; min-height: 0; container-type: inline-size; container-name: wilhost; font-size: 13px; color: var(--mat-sys-on-surface); }
    .wil { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
    /* Barra (novo item, busca, filtros) fixa no desktop: só a lista abaixo dela rola (wil__layout--fill). */
    .wil__bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .wil__search { display: inline-flex; align-items: center; gap: 4px; height: 30px; box-sizing: border-box; padding: 0 4px 0 8px; border-radius: 8px; cursor: text;
      border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); color: var(--cc-text-2); width: 170px; transition: border-color .15s ease; }
    .wil__search:focus-within, .wil__search.on { border-color: color-mix(in srgb, var(--mat-sys-primary) 60%, transparent); }
    .wil__search-ico { font-size: 17px; width: 17px; height: 17px; flex: none; margin: 0 !important; }
    .wil__search input { flex: 1; min-width: 0; background: none; border: 0; outline: 0; color: var(--mat-sys-on-surface); font: inherit; font-size: 12.5px; padding: 0; }
    .wil__search input::placeholder { color: var(--cc-text-3); }
    .wil__search-x { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px;
      background: none; color: var(--cc-text-3); cursor: pointer; }
    .wil__search-x:hover { color: var(--mat-sys-on-surface); background: rgb(var(--ink-rgb) / .06); }
    .wil__search-x mat-icon { font-size: 15px; width: 15px; height: 15px; margin: 0 !important; }
    .wil__bar .mat-mdc-button-base mat-icon { margin-right: 4px; }
    .wil__spacer { flex: 1; }
    .wil__tools { flex: 0 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .wil__bar-end { flex: 1 1 280px; min-width: 0; display: flex; justify-content: flex-end; }
    .wil__bar-end:empty { display: none; }
    .wil__icon-btn.mat-mdc-button-base { min-width: 0; width: 36px; height: 36px; padding: 0; border-radius: 10px; }
    .wil__bar .wil__icon-btn mat-icon { margin: 0 !important; font-size: 20px; width: 20px; height: 20px; }
    .wil__filter { position: relative; }
    .wil__filter.on { color: var(--mat-sys-primary); background: color-mix(in srgb, var(--mat-sys-primary) 14%, transparent); }
    .wil__filter-dot { position: absolute; top: 6px; right: 6px; width: 7px; height: 7px; border-radius: 50%; background: var(--mat-sys-primary); }
    .wil__menu--on { background: color-mix(in srgb, var(--mat-sys-primary) 14%, transparent) !important; }
    .wil__menu-n { margin-left: 4px; opacity: .6; font-variant-numeric: tabular-nums; }
    .wil__ask { border-color: rgba(196,167,255,.35) !important; }
    .wil__ask mat-icon { color: var(--lt-c4a7ff, #c4a7ff); }
    .wil__filters { display: inline-flex; border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); border-radius: 8px; overflow: hidden; }
    .wil__filters button { background: transparent; border: 0; color: var(--cc-text-2); font: inherit; font-size: 12px; padding: 5px 9px; cursor: pointer; }
    .wil__filters button small { margin-left: 5px; opacity: .65; font-variant-numeric: tabular-nums; }
    .wil__filters button.on { background: color-mix(in srgb, var(--mat-sys-primary) 16%, transparent); color: var(--mat-sys-on-surface); }
    .wil__msg { display: flex; align-items: center; gap: 8px; padding: 10px 4px; color: var(--cc-text-2); font-size: 12.5px; }
    .wil__msg--err { color: var(--lt-f85149, #f85149); }
    .wil__deliver { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 12px; margin: 0 0 12px; padding: 10px 12px; border-radius: 10px;
      border: 1px solid color-mix(in srgb, var(--mat-sys-primary) 40%, transparent); background: color-mix(in srgb, var(--mat-sys-primary) 8%, transparent); }
    .wil__deliver-ico { color: var(--mat-sys-primary); flex: none; }
    .wil__deliver p { margin: 0; flex: 1 1 260px; line-height: 1.45; }
    .wil__deliver p span { display: block; color: var(--cc-text-2); font-size: 12.5px; }
    .wil__deliver-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .wil__deliver-actions mat-icon { margin-right: 4px; }
    .wil__empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 28px 12px;
      border: 1px dashed var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); border-radius: 12px; }
    .wil__empty p { margin: 0; line-height: 1.5; max-width: 520px; }
    .wil__empty p span { color: var(--cc-text-2); font-size: 12.5px; }
    .wil__empty-ico { font-size: 30px; width: 30px; height: 30px; color: var(--cc-text-3); }
    .wil__empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
    .wil__empty-actions mat-icon { margin-right: 4px; }
    .wil__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
    .wil__item { position: relative; border: 1px solid var(--cc-surface-border, rgb(var(--ink-rgb) / .08)); border-radius: 10px; background: var(--surface-1, var(--lt-262b33, #262b33)); }
    .wil__item--live { border-color: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 45%, transparent); background: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 4%, var(--surface-1, var(--lt-262b33, #262b33))); }
    .wil__item--active::before { content: ''; position: absolute; left: -1px; top: 6px; bottom: 6px; width: 3px; border-radius: 3px; background: var(--lt-58a6ff, #58a6ff); }
    .wil__livebar { position: absolute; left: 10px; right: 10px; bottom: 0; height: 2px; border-radius: 2px; overflow: hidden;
      background: linear-gradient(90deg, transparent, rgba(88,166,255,.85), transparent); background-size: 35% 100%; background-repeat: no-repeat; }
    .wil__item--open { border-color: var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); }
    .wil__item--dim { opacity: .7; }
    .wil__row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 4px 8px 4px 2px; min-height: 40px; }
    .wil__chev { background: none; border: 0; color: var(--cc-text-2); cursor: pointer; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; padding: 0; flex: none; }
    .wil__chev:hover:not(:disabled) { background: rgb(var(--ink-rgb) / .06); }
    .wil__chev:disabled { opacity: .3; cursor: default; }
    .wil__type { width: 16px; height: 16px; flex: none; }
    .wil__title { flex: 1 1 200px; min-width: 0; display: flex; align-items: baseline; gap: 6px; background: none; border: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 4px 0; }
    .wil__title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
    .wil__title:hover .wil__title-text { text-decoration: underline; }
    .wil__num { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--cc-text-2); flex: none; }
    .wil__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-left: auto; }
    .wil__chip { display: inline-flex; align-items: center; gap: 4px; padding: 0 7px; border-radius: 999px; font-size: 11px; line-height: 18px; white-space: nowrap;
      border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); color: var(--cc-text-2); }
    .wil__chip mat-icon { font-size: 13px; width: 13px; height: 13px; }
    .wil__status { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; white-space: nowrap; }
    .wil__status mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .wil__prog { display: inline-flex; align-items: center; gap: 6px; }
    .wil__bar-track { width: 54px; height: 4px; border-radius: 2px; background: rgb(var(--ink-rgb) / .1); overflow: hidden; }
    .wil__bar-fill { display: block; height: 100%; border-radius: 2px; transition: width .3s ease; }
    .wil__prog-num { font-size: 11px; color: var(--cc-text-2); font-variant-numeric: tabular-nums; }
    .wil__actions { display: inline-flex; align-items: center; gap: 2px; }
    .wil__actions .mat-mdc-icon-button { width: 32px; height: 32px; padding: 4px; }
    .wil__actions .mat-mdc-icon-button mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .wil__actions .wil__play.mat-mdc-icon-button { width: 30px; height: 30px; padding: 3px; margin-right: 2px; border-radius: 50%;
      background: var(--mat-sys-primary); color: var(--mat-sys-on-primary); }
    .wil__actions .wil__play.mat-mdc-icon-button mat-icon { font-size: 22px; width: 22px; height: 22px; }
    .wil__actions .wil__play.mat-mdc-icon-button:disabled { background: rgb(var(--ink-rgb) / .06); color: var(--cc-text-3); }
    .wil__running { display: inline-flex; align-items: center; gap: 4px; max-width: 220px; font: inherit; font-size: 11.5px; color: var(--lt-58a6ff, #58a6ff); padding: 3px 8px; cursor: pointer;
      background: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 10%, transparent); border: 1px solid color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 35%, transparent); border-radius: 999px; }
    .wil__running:hover { background: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 18%, transparent); }
    .wil__running mat-icon { font-size: 16px; width: 16px; height: 16px; flex: none; }
    .wil__running-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wil__tasks { list-style: none; margin: 0; padding: 0 10px 8px 34px; display: flex; flex-direction: column; }
    .wil__task { display: flex; align-items: center; gap: 6px; padding: 2px 4px; border-left: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); min-height: 30px; }
    .wil__task:hover { background: rgb(var(--ink-rgb) / .03); }
    .wil__task-st { font-size: 16px; width: 16px; height: 16px; flex: none; margin-left: 4px; }
    .wil__task-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; background: none; border: 0; color: inherit; font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; padding: 2px 0; }
    .wil__task-main .wil__num { font-size: 12px; }
    .wil__task-kind { font-size: 15px; width: 15px; height: 15px; color: var(--cc-text-3); flex: none; }
    .wil__task-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wil__task-main:hover .wil__task-title { text-decoration: underline; }
    .wil__task-st-label { font-size: 11px; white-space: nowrap; }
    .wil__chip--exec { font-size: 10.5px; }
    .wil__qa.mat-mdc-icon-button { width: 26px; height: 26px; padding: 1px; }
    .wil__qa mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .wil__spin { animation: wil-spin 1.1s linear infinite; }
    @media (prefers-reduced-motion: reduce) { .wil__spin { animation: none; } .wil__bar-fill, .wil__layout { transition: none !important; } .wil__livebar { display: none; } }

    /* Modo execução: lista + sessão (empilhadas por padrão; lado a lado em tela larga com espaço). */
    .wil__layout { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .wil__main { min-width: 0; container-type: inline-size; display: flex; flex-direction: column; gap: 8px; }
    .wil__layout--split .wil__session { max-height: min(78vh, 760px); }
    /* Desktop (≥ 1024): a lista ocupa a altura que sobra e rola sozinha (a barra de rolagem fica junto da lista, não depois da
       sessão); a sessão tem a rolagem dela. */
    .wil__layout--fill { flex: 1 1 auto; min-height: 0; }
    .wil__layout--fill .wil__main { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 3px; scrollbar-width: thin; }
    .wil__layout--fill.wil__layout--split .wil__session { flex: 0 1 auto; max-height: 58%; min-height: 220px; }
    .wil__layout--fill.wil__layout--split .wil__main { min-height: 140px; }
    @container wilhost (min-width: 760px) {
      .wil__layout--split.wil__layout--side { display: grid; grid-template-columns: minmax(300px, 5fr) minmax(360px, 7fr); grid-template-rows: minmax(0, 1fr); align-items: stretch;
        transition: grid-template-columns .3s ease; }
      /* Pendências na sessão (perguntas, decisão, a vez da pessoa): a lista estreita e a sessão fica com o espaço. */
      .wil__layout--split.wil__layout--side.wil__layout--focus { grid-template-columns: minmax(260px, 3fr) minmax(360px, 9fr); }
      .wil__layout--split.wil__layout--side .wil__main { grid-column: 1; grid-row: 1; min-height: 0; }
      .wil__layout--split.wil__layout--side .wil__session { grid-column: 2; grid-row: 1; max-height: none; min-height: 0; }
    }
    .wil__session { display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 0; padding: 8px; border-radius: 12px;
      background: var(--surface-3, var(--lt-212730, #212730)); border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); }
    .wil__session-bar { display: flex; align-items: center; gap: 6px; padding: 0 0 0 4px; flex: none; }
    .wil__session-ico { color: var(--lt-58a6ff, #58a6ff); font-size: 18px; width: 18px; height: 18px; }
    .wil__session-title { font-weight: 600; font-size: 12.5px; letter-spacing: .02em; }
    .wil__session-close.mat-mdc-icon-button { width: 30px; height: 30px; padding: 3px; }
    .wil__session-close mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .wil__exec { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .wil__tabs { display: flex; gap: 4px; overflow-x: auto; flex: none; padding-bottom: 2px; }
    .wil__tab { display: inline-flex; align-items: center; flex: none; max-width: 220px; border-radius: 999px;
      border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); color: var(--cc-text-2); }
    .wil__tab.on { background: color-mix(in srgb, var(--mat-sys-primary) 16%, transparent); border-color: color-mix(in srgb, var(--mat-sys-primary) 55%, transparent); color: var(--mat-sys-on-surface); }
    .wil__tab--live { border-color: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 45%, transparent); }
    .wil__tab-main { display: inline-flex; align-items: center; gap: 4px; min-width: 0; background: none; border: 0; color: inherit; font: inherit; font-size: 11.5px; padding: 3px 2px 3px 8px; cursor: pointer; }
    .wil__tab-main mat-icon { font-size: 15px; width: 15px; height: 15px; flex: none; }
    .wil__tab-main .wil__num { font-size: 11.5px; }
    .wil__tab-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wil__tab-x { display: inline-flex; align-items: center; justify-content: center; background: none; border: 0; color: var(--cc-text-3); cursor: pointer; padding: 3px 6px 3px 2px; border-radius: 999px; }
    .wil__tab-x:hover { color: var(--mat-sys-on-surface); }
    .wil__tab-x mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .wil__reopen { border-color: color-mix(in srgb, var(--lt-58a6ff, #58a6ff) 45%, transparent) !important; }
    .wil__reopen mat-icon { color: var(--lt-58a6ff, #58a6ff); }
    .wil__reopen-n { margin-left: 6px; min-width: 18px; padding: 0 5px; border-radius: 999px; background: var(--lt-58a6ff, #58a6ff); color: var(--lt-0d1117, #0d1117); font-size: 11px; font-weight: 700; line-height: 18px; }
    @media (prefers-reduced-motion: no-preference) {
      .wil__item--live { animation: wil-glow 2.4s ease-in-out infinite; }
      .wil__livebar { animation: wil-slide 1.5s ease-in-out infinite; }
      .wil__bot { animation: wil-bob 1.4s ease-in-out infinite; }
    }
    /* 0094: aba Relatado — adicionar manual, selo de origem, card de origem, remover. */
    .wil__addrel { display: flex; flex-direction: column; gap: 4px; }
    .wil__addrel-field { width: 100%; max-width: 420px; }
    .wil__addrel-busy { font-size: 16px; width: 16px; height: 16px; flex: none; color: var(--cc-text-3); }
    .wil__addrel-hits { list-style: none; margin: 0; padding: 4px; display: flex; flex-direction: column; gap: 2px; max-width: 520px;
      border: 1px solid var(--cc-surface-border-strong, rgb(var(--ink-rgb) / .18)); border-radius: 10px; background: var(--surface-1, var(--lt-262b33, #262b33)); }
    .wil__addrel-hit { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: 0; color: inherit; font: inherit; font-size: 12.5px;
      text-align: left; cursor: pointer; padding: 6px 8px; border-radius: 8px; }
    .wil__addrel-hit:hover:not(:disabled) { background: rgb(var(--ink-rgb) / .06); }
    .wil__addrel-hit:disabled { opacity: .5; cursor: default; }
    .wil__addrel-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wil__addrel-card, .wil__addrel-task { flex: none; font-size: 11px; color: var(--cc-text-3); white-space: nowrap; }
    .wil__addrel-add { flex: none; font-size: 18px; width: 18px; height: 18px; color: var(--mat-sys-primary); }
    .wil__relcard { color: var(--cc-text-3); }
    .wil__relsrc mat-icon { color: var(--lt-c4a7ff, #c4a7ff); }
    .wil__relx.mat-mdc-icon-button { width: 30px; height: 30px; padding: 4px; }
    .wil__relx mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--cc-text-3); }
    .wil__relx:hover mat-icon { color: var(--lt-f85149, #f85149); }
    .wil__task--you { background: rgba(210,153,34,.08); border-left-color: var(--lt-d29922, #d29922); }
    .wil__task--cited { background: color-mix(in srgb, var(--mat-sys-primary) 10%, transparent); border-left-color: color-mix(in srgb, var(--mat-sys-primary) 55%, transparent); }

    @container (max-width: 560px) {
      .wil__meta { width: 100%; margin-left: 30px; }
      .wil__actions { margin-left: auto; }
      .wil__task-st-label { display: none; }
      .wil__tasks { padding-left: 16px; }
      .wil__spacer { display: none; }
      .wil__search { flex: 1 1 140px; width: auto; }
    }

    /* ═══ 0127: itens no design system — cartões com respiro, título legível, progresso com gradiente ═══ */
    .wil { gap: 12px; }
    .wil__list { gap: 8px; }
    .wil__item { border-radius: var(--ds-r-md); background: var(--ds-card); border-color: var(--ds-border); box-shadow: var(--ds-inset);
      transition: border-color var(--ds-dur-2) ease, box-shadow var(--ds-dur-2) ease, transform var(--ds-dur-2) var(--ds-ease); }
    .wil__item:hover { border-color: var(--ds-border-2); box-shadow: var(--ds-shadow-1), var(--ds-inset); }
    .wil__item--open { border-color: color-mix(in srgb, var(--ds-accent) 34%, var(--ds-border)); box-shadow: var(--ds-shadow-2), var(--ds-inset); }
    .wil__item--active::before { width: 4px; left: -1px; top: 10px; bottom: 10px; background: var(--ds-grad-bar); }
    .wil__row { min-height: 52px; padding: 6px 12px 6px 6px; gap: 6px 12px; }
    .wil__title-text { font-size: 14.5px; font-weight: 650; letter-spacing: -.005em; }
    .wil__num { font-size: 13.5px; color: var(--ds-text-3); }
    .wil__chip { line-height: 22px; padding: 0 9px; font-size: 11.5px; font-weight: 550; border-color: var(--ds-border-2); }
    .wil__status { font-size: 12.5px; font-weight: 600; }
    .wil__bar-track { width: 72px; height: 6px; border-radius: 6px; }
    .wil__bar-fill { border-radius: 6px; }
    .wil__prog-num { font-size: 12px; }
    .wil__actions .mat-mdc-icon-button { width: 36px; height: 36px; border-radius: 10px; }
    .wil__bar { gap: 8px; }
    .wil__bar .mat-mdc-button-base { height: 36px; border-radius: 10px; }


    /* Lista estreita (sessão aberta ao lado): o "Aguardando/Executando" do item fica só no ícone — o status já diz em texto —
       e a barra encolhe, para a linha do item não quebrar à toa. */
    @container (max-width: 560px) {
      .wil__meta { gap: 4px 8px; }
      .wil__running { padding: 3px 6px; }
      .wil__running-text { display: none; }
      .wil__bar-track { width: 48px; }
    }
  `]
})
export class WorkItemListComponent {
  readonly card = input<string | null>();
  readonly cardType = input<CaseCardType>('bug');
  /** 0094: aba "Relatado" — somente leitura (sem criar/editar/executar/cancelar/resolver). */
  readonly readOnly = input(false);
  /** 0094: fonte dos itens — `card` (os do card) ou `related` (os relatados, de outros cards). */
  readonly source = input<'card' | 'related'>('card');
  readonly openItem = input<number | null>(null);
  /** Abre a sessão de execução deste item (seletor da aba Execução, para itens sem plano). */
  readonly openSessionOf = input<number | null>(null);
  readonly countChange = output<number>();
  /** Números dos itens em execução (na fila, rodando, esperando ou desfazendo) — a cada mudança. */
  readonly executingChange = output<number[]>();
  /** Card 79047: itens em que o Claude está mexendo (rodando/desfazendo) e os na fila dele — o robô da Bancada. */
  readonly claudeChange = output<ClaudeItems>();
  /** Chegou pergunta/decisão para a pessoa na sessão de execução aberta (número do item) — a Bancada abre espaço. */
  readonly needsYou = output<number>();
  /** A sessão aberta mostra a coluna do que precisa da pessoa: a lista encolhe e a sessão ganha a largura. */
  readonly sessionFocus = signal(false);

  private api = inject(WorkItemsService);
  private plans = inject(ExecutionPlanService);
  private actions = inject(WorkItemActionsService);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private ws = inject(WsService);

  readonly filters = FILTERS;
  readonly filterLabel = computed(() => FILTERS.find((f) => f.key === this.filter())?.label ?? 'Todos');
  readonly items = signal<WorkItem[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly filter = signal<WorkItemFilter>('all');
  /** Busca pelo número (do item ou de uma sub-tarefa) ou pelo título. */
  readonly query = signal('');
  readonly expanded = signal<ReadonlySet<number>>(new Set());
  /** Itens com uma ação em curso (HTTP) — cada item é independente. */
  readonly pending = signal<ReadonlySet<number>>(new Set());
  readonly pendingTask = signal<number | null>(null);
  readonly catalog = signal<WorkItemCatalog | null>(null);
  /** Plano de correção do card (vazio → "Gerar itens a partir do plano"). */
  readonly correctionPlan = signal<ExecutionPlanSummary | null>(null);
  readonly generating = signal(false);
  /** Card 77988: a análise mais recente terminou sem plano de implementação/correção — oferece criar os itens dela. */
  readonly analysisDone = signal<ExecutionPlanSummary | null>(null);
  readonly delivering = signal(false);
  readonly terms = computed(() => planTerms(this.cardType() === 'user-story'));

  /** Itens na sessão de execução (abas), na ordem em que entraram. */
  readonly sessionTabs = signal<number[]>([]);
  readonly activeTab = signal<number | null>(null);
  /** Sessão aberta ao lado da lista (a pessoa pode fechar e reabrir). */
  readonly sessionOpen = signal(false);
  /** Tela ≥ 1024 px: sessão ao lado da lista (abaixo disso, em cima). */
  readonly wide = signal(true);
  readonly executing = computed(() => executingNumbers(this.items()));
  readonly sessionVisible = computed(() => this.sessionOpen() && this.sessionTabs().length > 0);

  private readonly searched = computed(() => {
    const q = this.query();
    return this.items().filter((it) => matchesSearch(it, q));
  });
  readonly visible = computed(() => this.searched().filter((it) => matchesFilter(it, this.filter())));
  /** Contagem dos filtros: dentro da busca (sem busca, o card inteiro). */
  readonly counts = computed(() => {
    const all = this.searched();
    return {
      all: all.length,
      open: all.filter((x) => matchesFilter(x, 'open')).length,
      done: all.filter((x) => matchesFilter(x, 'done')).length,
      cancelled: all.filter((x) => matchesFilter(x, 'cancelled')).length
    } as Record<WorkItemFilter, number>;
  });

  /** 0094: metadados da relação por número de item (selo de origem, sub-tarefa citada, remover). */
  readonly relatedMeta = signal<Map<number, WorkItemRelated>>(new Map());
  /** 0094: busca para adicionar relatado manual. */
  readonly relatedQuery = signal('');
  readonly relatedHits = signal<WorkItemSearchHit[]>([]);
  readonly relatedSearching = signal(false);
  readonly addingRelated = signal(false);
  private relatedSearchSeq = 0;

  readonly num = formatWorkNumber;
  readonly origin = originLabel;
  readonly originIco = originIcon;
  readonly relLabel = relatedSourceLabel;
  readonly relIcon = relatedSourceIcon;
  readonly relMeta = (n: number) => this.relatedMeta().get(n) ?? null;
  readonly executor = executorLabel;
  readonly look = (it: WorkItem) => itemLook(it);
  readonly progress = (it: WorkItem) => itemProgress(it);
  readonly busy = (it: WorkItem) => isItemBusy(it);
  readonly isLive = (it: WorkItem) => isExecutingItem(it);
  readonly canRun = (it: WorkItem) => canExecute(it);
  /** 0103: agendado/em espera (o play vira "Executar agora"). */
  readonly scheduled = (it: WorkItem) => awaitsSchedule(it);
  /** 0103: dá para agendar o item (avulso parado) ou mudar o agendamento dele. */
  readonly canScheduleIt = (it: WorkItem) => !it.recurrence?.active && (awaitsSchedule(it) || (it.scheduleBlock === null && canExecute(it)));
  readonly lilac = SCHEDULE_COLOR;
  readonly orange = RECURRING_COLOR;

  runTip(it: WorkItem): string {
    if (!canExecute(it)) return 'Executar — só itens pendentes ou que falharam';
    if (it.recurrence?.active) return `Executar agora, uma vez (${it.recurrence.label}${it.recurrence.nextAt ? ` — a próxima continua em ${formatSchedule(it.recurrence.nextAt)}` : ''})`;
    if (it.scheduledAt) return `Executar agora (agendado para ${formatSchedule(it.scheduledAt)})`;
    if (it.parked) return 'Executar agora (em espera, sem data)';
    if (it.nextScheduledAt) return `Executar agora (sub-tarefa agendada para ${formatSchedule(it.nextScheduledAt)})`;
    return 'Executar (roda em paralelo aos outros itens)';
  }
  readonly canCancelIt = (it: WorkItem) => canCancel(it);
  readonly canUndoIt = (it: WorkItem) => canUndo(it);
  readonly isYourTurn = isYourTurn;
  readonly waitsForMerge = (it: WorkItem) => !!mergeWaitTask(it);
  readonly taskLook = (t: WorkTask, it?: WorkItem) => workTaskLookIn(it, t);
  readonly kind = (t: WorkTask) => kindInfo(t.kind, this.catalog());
  /** "Já resolvi": sub-tarefa do Claude parada esperando a pessoa. */
  readonly canResolve = (t: WorkTask) => canResolveWait(t);
  readonly ticketActs = ticketTaskActions;
  readonly ticketLook = (a: TicketAction) => TICKET_ACTION_LABELS[a];
  readonly waitsForYou = (it: WorkItem) => waitsForPerson(it);
  readonly quick = (t: WorkTask) => userTaskActions(t).filter((a) => a === 'complete' || a === 'skip' || a === 'retry');
  readonly actionLook = (a: WorkTaskAction) => TASK_ACTION_LABELS[a];

  private currentCard: string | null = null;
  private stopLive: (() => void) | null = null;
  private lastOpened: string | null = null;
  private loadSeq = 0;
  /** A pessoa fechou a sessão: item novo em execução não reabre sozinho (só entra nas abas). */
  private sessionClosedByUser = false;
  private lastExecuting = '';
  private lastClaude = '';
  private deliveryRequestedFor: string | null = null;

  constructor() {
    registerWorkItemTypeIcons(inject(MatIconRegistry), inject(DomSanitizer));

    effect(() => {
      const card = (this.card() ?? '').trim() || null;
      untracked(() => this.switchCard(card));
    });

    effect(() => {
      const n = this.openSessionOf();
      if (n) untracked(() => this.showSession(n));
    });

    effect(() => {
      const n = this.openItem();
      const card = (this.card() ?? '').trim();
      if (!n || !card) { this.lastOpened = null; return; }
      const key = `${card}:${n}`;
      if (key === this.lastOpened) return;
      this.lastOpened = key;
      untracked(() => this.openItemDialog(n, this.items().find((x) => x.number === n), true));
    });

    // Itens que passam a executar entram na sessão (e ela abre, se a pessoa não a fechou); avisa a página.
    effect(() => {
      const nums = this.executing();
      untracked(() => this.onExecutingChanged(nums));
    });
    effect(() => {
      const busy = claudeItems(this.items());
      const key = `${busy.running.join(',')}|${busy.queued.join(',')}`;
      if (key === this.lastClaude) return;
      this.lastClaude = key;
      untracked(() => this.claudeChange.emit(busy));
    });

    const destroyRef = inject(DestroyRef);
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(min-width: 1024px)');
      this.wide.set(mq.matches);
      const onChange = (e: MediaQueryListEvent) => this.wide.set(e.matches);
      mq.addEventListener?.('change', onChange);
      destroyRef.onDestroy(() => mq.removeEventListener?.('change', onChange));
    }

    destroyRef.onDestroy(() => this.stopLive?.());
  }

  // ── sessão de execução ───────────────────────────────────────────────────────────────────────

  private onExecutingChanged(nums: number[]): void {
    const key = nums.join(',');
    if (key === this.lastExecuting) return;
    this.lastExecuting = key;
    this.executingChange.emit(nums);
    const fresh = nums.filter((n) => !this.sessionTabs().includes(n));
    if (!fresh.length) return;
    this.sessionTabs.update((t) => [...t, ...fresh]);
    if (this.activeTab() === null || !this.sessionVisible()) this.activeTab.set(fresh[0]);
    if (!this.sessionClosedByUser) this.sessionOpen.set(true);
  }

  /** Mostra a sessão de um item (entra nas abas se ainda não estiver). */
  showSession(n: number): void {
    if (!this.sessionTabs().includes(n)) this.sessionTabs.update((t) => [...t, n]);
    this.activeTab.set(n);
    this.openSession();
  }

  openSession(): void {
    if (!this.sessionTabs().length) {
      const live = this.executing();
      if (!live.length) return;
      this.sessionTabs.set(live);
    }
    if (this.activeTab() === null || !this.sessionTabs().includes(this.activeTab()!)) this.activeTab.set(this.sessionTabs()[0]);
    this.sessionClosedByUser = false;
    this.sessionOpen.set(true);
  }

  closeSession(): void {
    this.sessionClosedByUser = true;
    this.sessionOpen.set(false);
    // Itens que já terminaram saem das abas; os que rodam continuam (o botão da barra reabre).
    const live = new Set(this.executing());
    this.sessionTabs.update((t) => t.filter((n) => live.has(n)));
    if (this.activeTab() !== null && !this.sessionTabs().includes(this.activeTab()!)) this.activeTab.set(this.sessionTabs()[0] ?? null);
  }

  closeTab(n: number): void {
    const tabs = this.sessionTabs();
    const i = tabs.indexOf(n);
    if (i < 0) return;
    const next = tabs.filter((x) => x !== n);
    this.sessionTabs.set(next);
    if (this.activeTab() === n) this.activeTab.set(next[Math.min(i, next.length - 1)] ?? null);
    if (!next.length) this.sessionOpen.set(false);
  }

  /** Item recarregado pela sessão: atualiza a linha sem outro GET. */
  mergeItem(it: WorkItem): void {
    if (it.cardNumber && this.currentCard && `${it.cardNumber}`.trim() !== this.currentCard) return;
    this.items.update((l) => (l.some((x) => x.number === it.number) ? l.map((x) => (x.number === it.number ? { ...it, logs: x.logs } : x)) : l));
  }

  private itemBy(n: number): WorkItem | undefined {
    return this.items().find((x) => x.number === n);
  }

  isLiveNumber(n: number): boolean {
    return isExecutingItem(this.itemBy(n));
  }

  isRunningNumber(n: number): boolean {
    const st = this.itemBy(n)?.status;
    return st === 'running' || st === 'reverting';
  }

  tabLook(n: number) {
    return itemStatusLook(this.itemBy(n)?.status);
  }

  tabTitle(n: number): string {
    const it = this.itemBy(n);
    return it ? `${formatWorkNumber(n)} ${it.title} — ${itemStatusLook(it.status).label}` : formatWorkNumber(n);
  }

  tabShortTitle(n: number): string {
    const t = this.itemBy(n)?.title ?? '';
    return t.length > 22 ? t.slice(0, 21) + '…' : t;
  }

  // ── carga e tempo real ───────────────────────────────────────────────────────────────────────

  private switchCard(card: string | null): void {
    if (card === this.currentCard) return;
    this.stopLive?.();
    this.stopLive = null;
    this.currentCard = card;
    this.items.set([]);
    this.loadError.set(null);
    this.correctionPlan.set(null);
    this.analysisDone.set(null);
    this.catalog.set(null);
    this.expanded.set(new Set());
    this.query.set('');
    this.sessionTabs.set([]);
    this.activeTab.set(null);
    this.sessionOpen.set(false);
    this.sessionClosedByUser = false;
    this.lastExecuting = '';
    if (!card) return;
    this.load();
    this.actions.catalogOrNull(card).then((c) => { if (c && this.currentCard === card) this.catalog.set(c); });
    this.stopLive = listenWorkItems(this.ws, card, () => this.load(true));
  }

  load(quiet = false): void {
    const card = this.currentCard;
    if (!card) return;
    const related = this.source() === 'related';
    const seq = ++this.loadSeq;
    if (!quiet) this.loading.set(true);
    // 0094: na aba "Relatado" a fonte é /related (itens de outros cards); guardamos os metadados da relação.
    const request = related
      ? this.api.listRelated(card).pipe(map((rels) => {
          this.relatedMeta.set(new Map((rels ?? []).map((r) => [r.item.number, r])));
          return (rels ?? []).map((r) => r.item);
        }))
      : this.api.list(card);
    request.subscribe({
      next: (list) => {
        if (seq !== this.loadSeq || card !== this.currentCard) return;
        const first = !this.items().length;
        const countChanged = (list ?? []).length !== this.items().length;
        const sorted = sortByCreation((list ?? []).map((it) => ({ ...it, tasks: (it.tasks ?? []).slice().sort((a, b) => a.order - b.order), links: it.links ?? [] })));
        this.items.set(sorted);
        const known = new Set(sorted.map((x) => x.number));
        if (this.sessionTabs().some((n) => !known.has(n))) {
          this.sessionTabs.update((t) => t.filter((n) => known.has(n)));
          if (this.activeTab() !== null && !known.has(this.activeTab()!)) this.activeTab.set(this.sessionTabs()[0] ?? null);
          if (!this.sessionTabs().length) this.sessionOpen.set(false);
        }
        this.loading.set(false);
        this.loadError.set(null);
        if (first) this.restoreExpanded(card, sorted);
        this.countChange.emit(sorted.length);
        // Avisos e planos só fazem sentido para os itens do próprio card (0099: épico não tem análise/correção).
        const epic = this.cardType() === 'epic';
        if (!related && !epic && !sorted.length) this.findCorrectionPlan(card);
        if (!related && !epic && (first || countChanged)) this.findAnalysisDone(card);
      },
      error: (e) => {
        if (seq !== this.loadSeq || card !== this.currentCard) return;
        this.loading.set(false);
        this.loadError.set(e.message);
      }
    });
  }

  // ── relatados (0094) ───────────────────────────────────────────────────────────────────────────

  /** Busca itens de outros cards para adicionar como relatado (debounce simples). */
  onRelatedQuery(value: string): void {
    this.relatedQuery.set(value);
    const q = value.trim();
    const seq = ++this.relatedSearchSeq;
    if (q.length < 1) { this.relatedHits.set([]); this.relatedSearching.set(false); return; }
    this.relatedSearching.set(true);
    setTimeout(() => {
      if (seq !== this.relatedSearchSeq) return;
      this.api.search(q, this.currentCard, 8).subscribe({
        next: (hits) => { if (seq === this.relatedSearchSeq) { this.relatedHits.set(hits ?? []); this.relatedSearching.set(false); } },
        error: () => { if (seq === this.relatedSearchSeq) { this.relatedHits.set([]); this.relatedSearching.set(false); } }
      });
    }, 250);
  }

  addRelated(hit: WorkItemSearchHit): void {
    const card = this.currentCard;
    if (!card || this.addingRelated()) return;
    this.addingRelated.set(true);
    this.api.addRelated(card, hit.number).subscribe({
      next: () => { this.addingRelated.set(false); this.clearRelatedSearch(); this.load(true); },
      error: (e) => { this.addingRelated.set(false); this.loadError.set(e.message); }
    });
  }

  removeRelated(it: WorkItem): void {
    const card = this.currentCard;
    if (!card) return;
    this.api.removeRelated(card, it.number).subscribe({
      next: () => this.load(true),
      error: (e) => this.loadError.set(e.message)
    });
  }

  private clearRelatedSearch(): void {
    this.relatedSearchSeq++;
    this.relatedQuery.set('');
    this.relatedHits.set([]);
    this.relatedSearching.set(false);
  }

  private findCorrectionPlan(card: string): void {
    if (this.correctionPlan()) return;
    this.plans.history(card).subscribe({
      next: (list) => {
        if (card !== this.currentCard) return;
        // Histórico vem do mais recente para o mais antigo: o plano de correção mais novo (não cancelado, se houver).
        const corrections = (list ?? []).filter((p) => p.phase === 'correction');
        this.correctionPlan.set(corrections.find((p) => p.status !== 'cancelled') ?? corrections[0] ?? null);
      },
      error: () => {}
    });
  }

  /** O plano mais recente do card é a análise concluída (sem plano de entrega depois dela)? */
  private findAnalysisDone(card: string): void {
    this.plans.history(card).subscribe({
      next: (list) => {
        if (card !== this.currentCard) return;
        const latest = (list ?? [])[0];
        const done = latest?.phase === 'analysis' && latest.status === 'completed' && latest.id !== this.deliveryRequestedFor;
        this.analysisDone.set(done ? latest : null);
      },
      error: () => {}
    });
  }

  async fromAnalysis(start: boolean): Promise<void> {
    const card = this.currentCard;
    if (!card || this.delivering()) return;
    this.delivering.set(true);
    const ok = await this.actions.fromAnalysis(card, start, this.terms().fix);
    this.delivering.set(false);
    if (ok) {
      // O pedido está na fila: o aviso não volta nas recargas até o plano de entrega aparecer.
      this.deliveryRequestedFor = this.analysisDone()?.id ?? null;
      this.analysisDone.set(null);
    }
  }

  // ── expansão ─────────────────────────────────────────────────────────────────────────────────

  isExpanded(n: number): boolean {
    return this.expanded().has(n);
  }

  toggle(n: number): void {
    const next = new Set(this.expanded());
    if (next.has(n)) next.delete(n); else next.add(n);
    this.setExpanded(next);
  }

  expandAll(): void {
    this.setExpanded(new Set(this.items().map((x) => x.number)));
  }

  collapseAll(): void {
    this.setExpanded(new Set());
  }

  private setExpanded(set: Set<number>): void {
    this.expanded.set(set);
    const card = this.currentCard;
    if (!card) return;
    try { sessionStorage.setItem(EXPANDED_KEY(card), JSON.stringify([...set])); } catch { /* sem storage: só em memória */ }
  }

  /** Primeira carga do card: o que estava guardado; sem nada guardado, os itens abertos (em andamento, falhos…). */
  private restoreExpanded(card: string, items: WorkItem[]): void {
    let saved: number[] | null = null;
    try {
      const raw = sessionStorage.getItem(EXPANDED_KEY(card));
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) saved = parsed.filter((x) => typeof x === 'number');
    } catch { saved = null; }
    if (saved) { this.expanded.set(new Set(saved)); return; }
    const open = items.filter((x) => isOpenItem(x) && x.status !== 'pending' && x.status !== 'recurring').map((x) => x.number);
    this.expanded.set(new Set(items.length === 1 ? [items[0].number] : open));
  }

  // ── ações ────────────────────────────────────────────────────────────────────────────────────

  openItemDialog(number: number, item?: WorkItem | null, fromQuery = false): void {
    const card = this.currentCard;
    if (!card) return;
    const data: WorkItemDialogData = { card, number, cardType: this.cardType(), item: item ?? null, catalog: this.catalog(), readOnly: this.readOnly() };
    const ref = this.dialog.open<WorkItemDialogComponent, WorkItemDialogData, WorkItemDialogResult>(WorkItemDialogComponent, workDialogConfig(data, '860px'));
    ref.afterClosed().subscribe((r) => {
      if (fromQuery) this.clearItemQuery(number);
      if (r?.openNumber) {
        this.load(true);
        this.openItemDialog(r.openNumber);
      }
    });
  }

  /** Fechou o modal aberto pelo `?item=`: tira o parâmetro (recarregar a página não reabre). */
  private clearItemQuery(number: number): void {
    const current = this.router.parseUrl(this.router.url).queryParams['item'];
    if (`${current ?? ''}` !== `${number}`) return;
    this.router.navigate([], { queryParams: { item: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  openTask(item: WorkItem, task: WorkTask): void {
    const card = this.currentCard;
    if (card) this.actions.openTask(card, item, task.number, this.catalog(), this.readOnly());
  }

  async create(): Promise<void> {
    const card = this.currentCard;
    if (!card) return;
    const saved = await this.actions.create(card, this.cardType());
    if (saved) this.afterSaved(saved);
  }

  async edit(it: WorkItem): Promise<void> {
    const card = this.currentCard;
    if (!card) return;
    const saved = await this.withPending(it.number, () => this.actions.edit(card, this.cardType(), it));
    if (saved) this.afterSaved(saved);
  }

  async duplicate(it: WorkItem): Promise<void> {
    const card = this.currentCard;
    if (!card) return;
    const saved = await this.withPending(it.number, () => this.actions.duplicateAndEdit(card, this.cardType(), it));
    if (saved) this.afterSaved(saved);
  }

  async execute(it: WorkItem): Promise<void> {
    if (await this.withPending(it.number, () => this.actions.execute(it))) {
      // Mostra "na fila" na hora; o tempo real traz o resto.
      this.items.update((l) => l.map((x) => (x.number === it.number && canExecute(x) ? { ...x, status: 'queued', scheduledAt: null, parked: false } : x)));
      this.expand(it.number);
      this.showSession(it.number);
      this.load(true);
    }
  }

  async cancel(it: WorkItem): Promise<void> {
    if (await this.withPending(it.number, () => this.actions.cancel(it))) this.load(true);
  }

  /** 0114: "Recorrente: todo dia às 08:00 · 3 execuções — ver o histórico". */
  runsTip(it: WorkItem): string {
    const r = it.recurrence;
    if (!r) return 'Histórico de execuções';
    return `${r.active ? 'Recorrente' : 'Recorrência encerrada'}: ${r.label} · ${r.runs} ${r.runs === 1 ? 'execução' : 'execuções'} — ver o histórico`;
  }

  /** 0114: histórico de execuções (próxima, cancelar só ela, encerrar). */
  async openRuns(it: WorkItem): Promise<void> {
    if (await this.actions.openRuns(it, this.readOnly() || this.source() === 'related')) this.load(true);
  }

  /** 0103: agendar / alterar / sem data / remover / executar agora o item. */
  async schedule(it: WorkItem): Promise<void> {
    if (await this.withPending(it.number, async () => !!(await this.actions.scheduleItem(it)))) this.load(true);
  }

  async undo(it: WorkItem): Promise<void> {
    if (await this.withPending(it.number, () => this.actions.undo(it))) this.load(true);
  }

  async taskAct(t: WorkTask, a: WorkTaskAction): Promise<void> {
    this.pendingTask.set(t.number);
    const ok = await this.actions.taskAction(t, a);
    this.pendingTask.set(null);
    if (ok) this.load(true);
  }

  /** "Já resolvi" pela lista: devolve a sub-tarefa ao Claude e mostra a sessão do item continuando. */
  /** 0113: status do chamado pela lista; anexar abre o detalhe da sub-tarefa (onde se cola o link). */
  async ticketAct(it: WorkItem, t: WorkTask, a: TicketAction): Promise<void> {
    if (a === 'attach') { this.openTask(it, t); return; }
    this.pendingTask.set(t.number);
    const updated = await this.actions.setTicketStatus(t, a, currentTicket(t)?.id ?? null);
    this.pendingTask.set(null);
    if (updated) this.load(true);
  }

  async resolve(it: WorkItem, t: WorkTask): Promise<void> {
    this.pendingTask.set(t.number);
    const updated = await this.actions.resolveTask(t);
    this.pendingTask.set(null);
    if (!updated) return;
    this.load(true);
    this.showSession(it.number);
  }

  async askSpecialist(): Promise<void> {
    const card = this.currentCard;
    if (card) await this.actions.askSpecialist(card, this.cardType());
  }

  async generateFromPlan(plan: ExecutionPlanSummary): Promise<void> {
    const card = this.currentCard;
    if (!card || this.generating()) return;
    this.generating.set(true);
    const it = await this.actions.fromPlan(card, plan.id);
    this.generating.set(false);
    if (it) this.afterSaved(it);
  }

  openPlan(itemNumber: number): void {
    this.actions.openPlan(itemNumber);
  }

  private afterSaved(saved: WorkItem): void {
    this.expand(saved.number);
    this.load(true);
  }

  private expand(n: number): void {
    if (!this.isExpanded(n)) this.setExpanded(new Set([...this.expanded(), n]));
  }

  private async withPending<T>(n: number, fn: () => Promise<T>): Promise<T> {
    this.pending.update((s) => new Set([...s, n]));
    try {
      return await fn();
    } finally {
      this.pending.update((s) => { const next = new Set(s); next.delete(n); return next; });
    }
  }
}
