import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { forkJoin } from 'rxjs';
import { ExecutionQueueService } from '../../services/execution-queue.service';
import { CliipboardService } from '../../services/cliipboard.service';
import { StorageService } from '../../services/storage.service';
import { RoleService } from '../../services/role.service';
import { NOT_NEEDED_TEXT, SetupProfile, checkApplies, effectiveProfile, workerProblemCount } from '../setup-guide/setup-profile.logic';
import { InstallLineComponent } from '../setup-guide/install-line.component';
import { SetupGuideService } from '../setup-guide/setup-guide.service';
import { WsService } from '../../services/ws.service';
import { planApiError } from '../../services/execution-plan.service';
import { TokenUsageComponent } from '../token-usage/token-usage.component';
import { TokenUsage } from '../../services/token-pricing.service';
import { formatUsd } from '../../services/ai-usage.service';
import {
  EXECUTION_WORKERS_EVENT,
  ExecutionRequest,
  ExecutionUsageReport,
  ExecutionUsageReportRow,
  ExecutionUserSettings,
  ExecutionRepoMap,
  ExecutionWorker,
  ExecutionDoctorCheck,
  REPOS_COMMAND,
  REQUEST_SOURCE_LABEL,
  REQUEST_STATUS_LABEL,
  requestKindLabel
} from '../execution-plan/execution-queue.model';
import { LocalExecutorService } from '../../services/local-executor.service';
import { FixSuggestionComponent } from '../fix-suggestion/fix-suggestion.component';
import { parseFix, stripFix } from '../fix-suggestion/fix-suggestion.logic';
import { ReposLocalService } from './repos-local.service';
import { LocalRepoItem, LocalReposList, REPOS_PURPOSE, cloneMessage, isThisMachine, originText, validRepoName } from './repos.logic';

const POLL_MS = 30_000;

/**
 * "Meus executores" (feature 0039): as máquinas do usuário com o executor do PRMake (online/offline, versões, o que
 * está rodando, problemas do doctor), pausar/retomar/revogar, concorrência, orçamento diário, a regra automática do
 * Azure DevOps e o histórico dos pedidos.
 */
@Component({
  selector: 'app-executors-dialog',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MatSlideToggleModule, MatTooltipModule, TokenUsageComponent,
    InstallLineComponent, FixSuggestionComponent],
  template: `
    <div class="ex">
      <div class="ex__header">
        <mat-icon class="ex__lead">dns</mat-icon>
        <div class="ex__titles">
          <span class="ex__title">Meus executores</span>
          <span class="ex__sub">Máquinas que rodam a análise do Claude pela tela do PRMake, sem abrir o terminal.</span>
        </div>
        <button mat-icon-button (click)="close()" aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </div>

      <div class="ex__body">
        <section class="ex__section">
          <div class="ex__section-title ex__section-title--row">
            <span>Adicionar uma máquina</span>
            <button class="ds-btn ds-btn--sm ds-btn--primary" (click)="addMachine()"><mat-icon>add</mat-icon> Adicionar máquina</button>
          </div>
          <!-- 0132: a mesma linha para todo mundo — abre o Permitir no navegador e a preparação segue em Primeiros passos. -->
          <app-install-line></app-install-line>
          <p class="ex__note">O executor{{ latestVersion() ? ' v' + latestVersion() : '' }} se atualiza sozinho e sobe junto com o seu usuário
            (macOS, Windows ou Linux). Depois do <b>Permitir</b>, a preparação continua sozinha — acompanhe em <b>Primeiros passos</b>.</p>
        </section>

        <section class="ex__section">
          <div class="ex__section-title">Máquinas</div>
          @if (loading()) {
            <div class="ex__state"><mat-spinner diameter="22"></mat-spinner></div>
          } @else if (!workers().length) {
            <div class="ex__state">Nenhuma máquina registrada ainda.</div>
          }
          @for (w of workers(); track w.id) {
            <div class="ex__worker" [class.ex__worker--off]="!w.online">
              <div class="ex__worker-head">
                <span class="ex__dot" [class.ex__dot--on]="w.online && w.status === 'active'" [class.ex__dot--paused]="w.status === 'paused'"
                      [matTooltip]="w.status === 'paused' ? 'Pausado' : w.online ? 'Online' : 'Offline'"></span>
                <span class="ex__worker-name">{{ w.name }}</span>
                <span class="ex__worker-meta">{{ w.status === 'paused' ? 'pausado' : w.online ? 'online' : 'offline' }}
                  · último sinal {{ ago(w.lastSeenAt) }}</span>
                <span class="ex__spacer"></span>
                <label class="ex__conc" matTooltip="Quantos cards esta máquina roda ao mesmo tempo">
                  <span>Simultâneos</span>
                  <select [ngModel]="w.maxConcurrency" (ngModelChange)="setConcurrency(w, $event)" [disabled]="busy() === w.id">
                    <option [ngValue]="1">1</option><option [ngValue]="2">2</option><option [ngValue]="3">3</option>
                  </select>
                </label>
                @if (w.status === 'paused') {
                  <button mat-icon-button (click)="resume(w)" [disabled]="busy() === w.id" matTooltip="Retomar (volta a pegar pedidos)"><mat-icon>play_arrow</mat-icon></button>
                } @else {
                  <button mat-icon-button (click)="pause(w)" [disabled]="busy() === w.id" matTooltip="Pausar (para de pegar pedidos novos)"><mat-icon>pause</mat-icon></button>
                }
                <button mat-icon-button (click)="revoke(w)" [disabled]="busy() === w.id" matTooltip="Revogar (a credencial desta máquina deixa de valer)"><mat-icon>link_off</mat-icon></button>
              </div>
              <div class="ex__worker-info">
                <span>{{ w.host }}{{ w.os ? ' · ' + w.os : '' }}</span>
                <span>executor {{ w.agentVersion || '?' }}
                  @if (outdated(w)) { <strong class="ex__warn">(desatualizado — publicado {{ w.latestAgentVersion }})</strong> }
                </span>
                @if (w.claudeVersion) { <span>Claude Code {{ w.claudeVersion }}</span> }
                @if (w.skillsVersion) { <span>skills {{ w.skillsVersion }}</span> }
                <span>rodando {{ w.running }}/{{ w.maxConcurrency }}</span>
                @if (w.throttledUntil) {
                  <strong class="ex__warn" matTooltip="A conta do Claude desta máquina bateu o limite de uso; os pedidos esperam o reset sem gastar tentativa">
                    limite da conta do Claude até {{ time(w.throttledUntil) }}</strong>
                }
                @if (w.workspace) { <span [title]="w.workspace">pasta {{ w.workspace }}</span> }
              </div>
              <div class="ex__doctor-row">
              @if (w.doctor?.length) {
                @let np = problemCount(w);
                <button type="button" class="ex__doctor-toggle" [class.ex__doctor-toggle--bad]="np > 0" (click)="toggleDoctor(w.id)">
                  <mat-icon>{{ np ? 'report' : 'verified' }}</mat-icon>
                  {{ np ? np + (np === 1 ? ' problema' : ' problemas') + ' no diagnóstico' : 'Diagnóstico ok' }}
                  · {{ ago(w.doctorAt) }}
                </button>
              }
                @if (w.doctorPending) {
                  <span class="ex__doctor-pending"><mat-spinner diameter="12"></mat-spinner>
                    diagnóstico pedido — {{ w.online ? 'a máquina roda em até 1 min' : 'roda quando a máquina voltar' }}</span>
                } @else if (w.status !== 'revoked') {
                  <button type="button" class="ex__doctor-run" (click)="requestDoctor(w)" [disabled]="busy() === w.id"
                          matTooltip="A máquina roda o diagnóstico de novo agora (Claude Code, login, MCP, skills, repositórios, bancos)">
                    <mat-icon>refresh</mat-icon> Rodar diagnóstico
                  </button>
                }
              </div>
              <!-- 0099 (ajustes 2): o perfil Gestão não usa repositórios (pedidos da Mesa rodam numa pasta neutra) -->
              @if (profileOf(w) === 'management') {
              } @else if (w.capabilities?.repoMap; as map) {
                <button type="button" class="ex__doctor-toggle" [class.ex__doctor-toggle--warn]="repoPending(map)" (click)="toggleRepos(w.id)">
                  <mat-icon>{{ repoPending(map) ? 'warning' : 'folder_open' }}</mat-icon>
                  Repositórios ({{ map.total ?? map.items.length }}){{ repoPendingText(map) }}
                  <mat-icon>{{ openRepos() === w.id ? 'expand_less' : 'expand_more' }}</mat-icon>
                </button>
                @if (openRepos() === w.id) {
                  <div class="ex__repos">
                    @let lr = localFor(w);
                    @for (a of ambiguousList(lr ? { items: [], ambiguous: lr.ambiguous } : map); track a.name) {
                      <div class="ex__repos-warn"><mat-icon>call_split</mat-icon>
                        @if (lr) {
                          <span><strong>{{ a.name }}</strong> tem mais de um clone seu — qual é o de trabalho?
                            @for (p of a.paths; track p) {
                              <button type="button" class="ex__link" (click)="choose(a.name, p)" [disabled]="reposBusy()">usar {{ p }}</button>
                            }</span>
                        } @else {
                          <span><strong>{{ a.name }}</strong> tem mais de um clone — escolha em Meus executores na própria máquina ou com
                            <code>{{ reposCommand }} set {{ a.name }} &lt;pasta&gt;</code>: {{ a.paths.join(' · ') }}</span>
                        }
                      </div>
                    }
                    @if (!lr && map.missing?.length) {
                      <p class="ex__repos-warn"><mat-icon>search_off</mat-icon>
                        <span>Sem clone nesta máquina: <strong>{{ map.missing!.join(', ') }}</strong> — o executor 1.12+ clona sozinho
                          quando um trabalho precisar (ou já clonou em outra pasta? <code>{{ reposCommand }} set &lt;repo&gt; &lt;pasta&gt;</code>)</span></p>
                    }
                    @if (lr) {
                      <div class="ex__local">
                        <p class="ex__local-title"><mat-icon>computer</mat-icon>
                          <span>Nesta máquina — o que faltar o executor clona sozinho (clone parcial) em <code>{{ lr.root }}</code>.
                            O seu clone sempre vence.</span></p>
                        @if (lr.cloning.length) {
                          <p class="ex__note"><mat-spinner diameter="12" class="ex__inline-spin"></mat-spinner> Clonando: {{ lr.cloning.join(', ') }}</p>
                        }
                        @for (f of lr.failed; track f.name) { <p class="ex__error">{{ f.name }}: {{ f.error }}</p> }
                        @if (lr.canClone) {
                          <div class="ex__local-row">
                            @for (s of lr.suggestions; track s) {
                              <button mat-stroked-button (click)="cloneNow(s)" [disabled]="reposBusy()"><mat-icon>download</mat-icon>Clonar {{ s }}</button>
                            }
                            <input class="ex__clone-input" [(ngModel)]="cloneName" placeholder="outro repositório (ex.: revamp-auditoria)"
                                   (keydown.enter)="cloneNow(cloneName)" aria-label="Repositório para clonar" />
                            <button mat-flat-button color="primary" (click)="cloneNow(cloneName)" [disabled]="reposBusy() || !validName(cloneName)">Clonar agora</button>
                          </div>
                        } @else {
                          <p class="ex__note">Sem a organização do GitHub (<b>Owner</b>) na sua integração do GitHub — o executor não sabe de onde clonar.
                            Preencha em Minhas integrações → GitHub.</p>
                        }
                        @if (localMsg()) { <p class="ex__note">{{ localMsg() }}</p> }
                      </div>
                    } @else if (localState() === 'loading') {
                      <p class="ex__note"><mat-spinner diameter="12" class="ex__inline-spin"></mat-spinner> Procurando o executor desta máquina…</p>
                    } @else if (localState() === 'old' && openRepos() === w.id) {
                      <p class="ex__note">O executor desta máquina ainda não tem a tela de repositórios (chega no 1.12.0 — atualiza sozinho).</p>
                    } @else if (localState() === 'denied') {
                      <p class="ex__note">Para clonar e escolher pela tela, permita o acesso à rede local deste site no navegador (como na tela ao vivo).</p>
                    }
                    <div class="ex__repos-scroll">
                      <table class="ex__repos-table">
                        <thead><tr><th>Repositório</th><th>Tipo</th><th>Branch</th><th>Pasta</th><th>Origem</th><th>Último fetch</th>@if (lr) { <th></th> }</tr></thead>
                        <tbody>
                          @for (r of rows(map, lr); track r.name) {
                            <tr [class.ex__repos-gone]="r.gone">
                              <td>{{ r.name }}</td>
                              <td>{{ r.kind || '—' }}</td>
                              <td>{{ r.gone ? 'pasta sumiu' : (r.branch || '—') }}</td>
                              <td class="ex__repos-path" [title]="r.path"><bdi>{{ r.path }}</bdi></td>
                              <td [class.ex__managed]="r.source === 'managed'">{{ sourceText(r.source, r.confirmed) }}</td>
                              <td [title]="r.error || ''">{{ r.fetchedAt ? ago(r.fetchedAt) : '—' }}@if (r.error) { <mat-icon class="ex__err-icon">error</mat-icon> }</td>
                              @if (lr) {
                                <td>@if (r.source === 'managed' && !r.gone) {
                                  <button mat-icon-button class="ex__mini" (click)="fetchNow(r.name)" [disabled]="reposBusy()" matTooltip="Atualizar agora (fetch)"><mat-icon>sync</mat-icon></button>
                                }</td>
                              }
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                    @if (map.total && map.total > map.items.length) {
                      <p class="ex__note">Mostrando {{ map.items.length }} de {{ map.total }}.</p>
                    }
                    <div class="ex__cmd ex__cmd--small">
                      <code>{{ reposCommand }}</code>
                      <button mat-icon-button (click)="copy(reposCommand)" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button>
                    </div>
                    <p class="ex__note">Mapa da máquina (nome do repositório pelo remote → pasta){{ map.updatedAt ? ', atualizado ' + ago(map.updatedAt) : '' }}.
                      Na máquina: <code>repos</code> mostra, <code>repos scan</code> procura de novo e <code>repos set &lt;repo&gt; &lt;pasta&gt;</code> fixa.</p>
                  </div>
                }
              } @else if (w.online && w.capabilities) {
                <p class="ex__note">Mapa de repositórios: chega com o executor 1.0.7 (atualiza sozinho) — ou rode na máquina <code>{{ reposCommand }} scan</code>.</p>
              }
              @if (w.doctor?.length) {
                @if (openDoctor() === w.id) {
                  <ul class="ex__doctor">
                    @for (c of w.doctor; track c.name) {
                      @if (!c.ok && notNeeded(c, w)) {
                        <li class="ex__doctor--skip"><mat-icon>remove_circle_outline</mat-icon>
                          <span><strong>{{ c.name }}</strong>: {{ notNeededText }}</span></li>
                      } @else {
                        <li [class.ex__doctor--bad]="!c.ok && c.severity !== 'warning'" [class.ex__doctor--warn]="!c.ok && c.severity === 'warning'">
                          <mat-icon>{{ c.ok ? 'check_circle' : c.severity === 'warning' ? 'warning' : 'error' }}</mat-icon>
                          <span><strong>{{ c.name }}</strong>{{ c.message ? ': ' + clean(c.message) : '' }}</span>
                        </li>
                        @if (!c.ok && fixCode(c.message)) {
                          <!-- 0134: problema conhecido → o PRMake sugere e o executor desta máquina corrige. -->
                          <li class="ex__doctor-fix"><app-fix-suggestion [message]="c.message" [compact]="true" [workerId]="w.id"
                              [machineName]="w.name" retryLabel="Rodar o diagnóstico de novo" (retry)="requestDoctor(w)"></app-fix-suggestion></li>
                        }
                      }
                    }
                  </ul>
                }
              }
            </div>
          }
        </section>

        <section class="ex__section">
          <div class="ex__section-title">Orçamento e regra automática</div>
          @if (settings(); as st) {
            <div class="ex__row">
              <label class="ex__field">
                <span>Orçamento por dia (US$)</span>
                <input type="number" min="0" step="1" [(ngModel)]="budget" placeholder="sem limite" />
              </label>
              <span class="ex__note">Gasto hoje: US$ {{ st.spentTodayUsd.toFixed(2) }}. Estourou: os pedidos ficam na fila até você liberar ("Rodar mesmo assim").</span>
            </div>
            <mat-slide-toggle [(ngModel)]="autoEnabled">Pedir a análise sozinho quando um card meu entrar na regra do Azure DevOps</mat-slide-toggle>
            @if (autoEnabled) {
              <div class="ex__grid">
                <label class="ex__field"><span>Tipos de item</span><input [(ngModel)]="autoTypes" placeholder="Bug, Issue" /></label>
                <label class="ex__field"><span>Estados</span><input [(ngModel)]="autoStates" placeholder="Active, New" /></label>
                <label class="ex__field"><span>Áreas (opcional)</span><input [(ngModel)]="autoAreas" placeholder="Projeto\\Suporte" /></label>
                <label class="ex__field"><span>Atribuído a</span><input [(ngModel)]="autoAssigned" placeholder="@Me ou seu e-mail no DevOps" /></label>
                <label class="ex__field"><span>Máximo por dia</span><input type="number" min="1" max="50" [(ngModel)]="autoMax" /></label>
              </div>
              <p class="ex__note">Avaliada a cada 5 min enquanto uma máquina sua está online. Cards que já têm plano ou pedido nos últimos 30 dias
                não entram de novo. <strong>&#64;Me</strong> é o dono do PAT do Azure DevOps — se a integração for compartilhada, use o seu e-mail.
                @if (st.autoLastCheckAt) { Última avaliação: {{ ago(st.autoLastCheckAt) }}. }
              </p>
              @if (st.autoLastError) { <p class="ex__error">Último erro: {{ clean(st.autoLastError) }}</p> }
            }
            <div class="ex__actions">
              <button mat-flat-button color="primary" (click)="saveSettings()" [disabled]="busy() === 'settings'">Salvar</button>
            </div>
          }
        </section>

        <section class="ex__section">
          <div class="ex__section-title ex__row-title">
            <span>Consumo por plano — MCP × script</span>
            <span class="ex__spacer"></span>
            <select [ngModel]="usageDays()" (ngModelChange)="usageDays.set($event); loadUsage()" aria-label="Período">
              <option [ngValue]="7">7 dias</option><option [ngValue]="30">30 dias</option><option [ngValue]="90">90 dias</option>
            </select>
            @if (isAdmin) {
              <mat-slide-toggle [ngModel]="usageAll()" (ngModelChange)="usageAll.set($event); loadUsage()">todos</mat-slide-toggle>
            }
          </div>
          @if (usage(); as u) {
            @if (!usageHasData()) {
              <div class="ex__state">Sem planos com custo registrado no período. O custo vai quando a skill conclui o plano.</div>
            } @else {
              <table class="ex__usage">
                <thead><tr><th></th><th>Planos</th><th>Turnos</th><th>Entrada</th><th>Saída</th><th>Total</th><th>MCP / script</th><th>Base / buscas</th><th>Lido da ER</th></tr></thead>
                <tbody>
                  @for (r of usageRows(); track r.channel + r.phase) {
                    <tr [class.ex__usage-sub]="r.phase !== 'all'">
                      <td>{{ r.phase === 'all' ? (r.channel === 'mcp' ? 'Com MCP' : 'Sem MCP') : (r.phase === 'analysis' ? '· análise' : '· correção') }}</td>
                      <td>{{ r.plans }}</td>
                      <td>{{ r.plans ? r.avgTurns : '—' }}</td>
                      <td>{{ r.plans ? tokens(r.avgInputTokens) : '—' }}</td>
                      <td>{{ r.plans ? tokens(r.avgOutputTokens) : '—' }}</td>
                      <td>@if (r.plans) { <app-token-usage [usage]="reportUsage(r)" xPosition="before" /> } @else { — }</td>
                      <td>{{ r.plans ? r.avgMcpCalls + ' / ' + r.avgScriptCalls : '—' }}</td>
                      <td>{{ r.plans && r.avgKbCalls != null ? r.avgKbCalls + ' / ' + r.avgSearchCalls : '—' }}</td>
                      <td>{{ r.avgReverseShare != null ? pct(r.avgReverseShare) : '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              @if (usageDiff(); as d) { <p class="ex__note">{{ d }}</p> }
              <p class="ex__note">Médias por plano. "Com MCP" = a maioria das chamadas ao PRMake pelas ferramentas MCP. Entrada = nova +
                cache lido (o contexto relido a cada resposta, com desconto) + cache escrito — toque no total para ver as partes e o custo.
                A correção não soma o que a mesma sessão gastou na análise. "Base / buscas" = consultas à Base Solvace × buscas no código
                (grep/find) — a base vem primeiro e encurta a investigação. "Lido da ER" = quanto do que a análise leu veio da engenharia
                reversa (o resto: base antiga, código e buscas) — o detalhe por origem está no popover do total.</p>
            }
          }
        </section>

        <section class="ex__section">
          <div class="ex__section-title">Últimos pedidos</div>
          @if (!history().length) {
            <div class="ex__state">Nenhum pedido ainda.</div>
          }
          @for (r of history(); track r.id) {
            <div class="ex__req">
              <span class="ex__req-status ex__req-status--{{ r.status }}">{{ statusLabel[r.status] }}</span>
              <span class="ex__req-card">#{{ r.cardNumber }}</span>
              <span class="ex__req-text">{{ kindLabel(r.kind) }} · {{ sourceLabel[r.source] || r.source }}
                @if (r.workerName) { · {{ r.workerName }} }
                · {{ ago(r.createdAt) }}
                @if (requestUsage(r); as u) { · <app-token-usage [usage]="u" xPosition="before" /> }
                @if (r.lastError && (r.status === 'failed' || r.status === 'expired')) { <span class="ex__error"> — {{ r.lastError }}</span> }
                @else if (r.waitReason && r.status === 'queued') { <span class="ex__note"> — {{ r.waitReason }}</span> }
              </span>
            </div>
          }
        </section>
      </div>
    </div>
  `,
  styles: [`
    .ex { display: flex; flex-direction: column; max-height: 90vh; color: var(--mat-sys-on-surface); }
    .ex__header { display: flex; align-items: center; gap: 10px; padding: 14px 10px 14px 20px; background: var(--surface-2, var(--lt-323232, #323232));
      border-bottom: 1px solid rgb(var(--ink-rgb) / .06); }
    .ex__lead { color: var(--mat-sys-primary); }
    .ex__titles { flex: 1; display: flex; flex-direction: column; }
    .ex__title { font-weight: 600; font-size: 16px; }
    .ex__sub, .ex__note { font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .ex__body { overflow-y: auto; padding: 8px 20px 20px; }
    .ex__section { padding: 12px 0; border-bottom: 1px solid rgb(var(--ink-rgb) / .06); font-size: 13px; }
    .ex__section-title { font-weight: 600; margin-bottom: 8px; }
    .ex__section-title--row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .ex__section-title--row mat-icon { font-size: 16px; width: 16px; height: 16px; vertical-align: -3px; }
    .ex__section p { margin: 6px 0; line-height: 1.45; }
    .ex__cmd { display: flex; align-items: center; gap: 6px; padding: 4px 4px 4px 12px; border-radius: 8px; background: rgb(var(--shade-rgb, 0 0 0) / calc(.3 * var(--shade-k, 1))); }
    .ex__cmd code { flex: 1; font-family: 'Courier New', monospace; font-size: 12px; overflow-x: auto; white-space: nowrap; }
    code { font-family: 'Courier New', monospace; }
    .ex__state { padding: 10px 0; color: color-mix(in srgb, var(--mat-sys-on-surface) 55%, transparent); display: flex; justify-content: center; }
    .ex__worker { padding: 10px 12px; border-radius: 10px; background: rgb(var(--ink-rgb) / .04); margin-bottom: 8px; }
    .ex__worker--off { opacity: .8; }
    .ex__worker-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .ex__worker-name { font-weight: 600; }
    .ex__worker-meta { font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .ex__spacer { flex: 1; }
    .ex__dot { width: 10px; height: 10px; border-radius: 50%; background: var(--lt-8b949e, #8b949e); flex: none; }
    .ex__dot--on { background: var(--lt-3fb950, #3fb950); box-shadow: 0 0 0 3px rgba(63,185,80,.2); }
    .ex__dot--paused { background: var(--lt-d29922, #d29922); }
    .ex__conc { display: flex; align-items: center; gap: 6px; font-size: 12px; }
    .ex__conc select, .ex__field input { padding: 5px 8px; border-radius: 6px; border: 1px solid rgb(var(--ink-rgb) / .14);
      background: var(--surface-input, var(--lt-1f1f1f, #1f1f1f)); color: var(--mat-sys-on-surface); font-size: 13px; }
    .ex__worker-info { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; font-size: 12px;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 65%, transparent); }
    .ex__worker-info span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ex__warn { color: var(--lt-d29922, #d29922); }
    .ex__doctor-toggle { margin-top: 8px; display: inline-flex; align-items: center; gap: 6px; border: none; background: none; padding: 0;
      color: var(--lt-3fb950, #3fb950); font: inherit; font-size: 12px; cursor: pointer; }
    .ex__doctor-toggle .mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .ex__doctor-fix { list-style: none; display: block !important; padding-left: 0; }
    .ex__doctor-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .ex__doctor-run { margin-top: 8px; display: inline-flex; align-items: center; gap: 4px; border: none; background: none; padding: 0;
      color: var(--mat-sys-primary); font: inherit; font-size: 12px; cursor: pointer; }
    .ex__doctor-run .mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .ex__doctor-pending { margin-top: 8px; display: inline-flex; align-items: center; gap: 6px; font-size: 12px;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 65%, transparent); }
    .ex__doctor-toggle--bad { color: var(--lt-f0716a, #f0716a); }
    .ex__doctor-toggle--warn { color: var(--lt-d29922, #d29922); }
    .ex__repos { margin-top: 6px; font-size: 12px; }
    .ex__repos-warn { display: flex; gap: 6px; align-items: flex-start; margin: 4px 0; color: var(--lt-d29922, #d29922); }
    .ex__repos-warn span { color: var(--mat-sys-on-surface); min-width: 0; overflow-wrap: anywhere; }
    .ex__repos-warn .mat-icon { font-size: 15px; width: 15px; height: 15px; flex: none; }
    .ex__repos-scroll { overflow-x: auto; margin: 6px 0; }
    .ex__repos-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .ex__repos-table th { text-align: left; font-weight: 500; padding: 3px 6px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .ex__repos-table td { padding: 3px 6px; border-top: 1px solid rgb(var(--ink-rgb) / .05); white-space: nowrap; }
    .ex__repos-path { max-width: 360px; overflow: hidden; text-overflow: ellipsis; direction: rtl; text-align: left; }
    .ex__repos-gone td { color: var(--lt-f0716a, #f0716a); }
    .ex__cmd--small { margin: 6px 0; }
    .ex__local { margin: 6px 0; padding: 8px 10px; border-radius: 8px; background: rgb(var(--ink-rgb) / .04); }
    .ex__local-title { display: flex; gap: 6px; align-items: flex-start; margin: 0 0 6px; }
    .ex__local-title .mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--mat-sys-primary); flex: none; }
    .ex__local-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .ex__clone-input { padding: 5px 8px; border-radius: 6px; border: 1px solid rgb(var(--ink-rgb) / .14); background: var(--surface-input, var(--lt-1f1f1f, #1f1f1f));
      color: var(--mat-sys-on-surface); font-size: 12px; min-width: 220px; flex: 1; }
    .ex__link { border: none; background: none; padding: 0 0 0 8px; color: var(--mat-sys-primary); font: inherit; font-size: 12px; cursor: pointer; }
    .ex__inline-spin { display: inline-block; vertical-align: middle; }
    .ex__managed { color: var(--lt-58a6ff, #58a6ff); }
    .ex__err-icon { font-size: 13px; width: 13px; height: 13px; color: var(--lt-f0716a, #f0716a); vertical-align: middle; }
    .ex__mini { width: 28px; height: 28px; padding: 2px; }
    .ex__mini .mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .ex__doctor { list-style: none; margin: 6px 0 0; padding: 0; font-size: 12px; }
    .ex__doctor li { display: flex; gap: 6px; align-items: flex-start; padding: 2px 0; }
    .ex__doctor .mat-icon { font-size: 15px; width: 15px; height: 15px; color: var(--lt-3fb950, #3fb950); flex: none; }
    .ex__doctor--bad .mat-icon { color: var(--lt-f0716a, #f0716a); }
    .ex__doctor--warn .mat-icon { color: var(--lt-d29922, #d29922); }
    .ex__doctor--skip { opacity: .6; }
    .ex__doctor--skip .mat-icon { color: var(--lt-8b949e, #8b949e); }
    .ex__row { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
    .ex__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; margin: 10px 0 4px; }
    .ex__field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
    .ex__actions { display: flex; justify-content: flex-end; margin-top: 8px; }
    .ex__error { color: var(--lt-f0716a, #f0716a); font-size: 12px; }
    .ex__row-title { display: flex; align-items: center; gap: 10px; }
    .ex__row-title select { padding: 3px 6px; border-radius: 6px; border: 1px solid rgb(var(--ink-rgb) / .14);
      background: var(--surface-input, var(--lt-1f1f1f, #1f1f1f)); color: var(--mat-sys-on-surface); font-size: 12px; }
    .ex__usage { width: 100%; border-collapse: collapse; font-size: 12px; }
    .ex__usage th { text-align: right; font-weight: 500; padding: 4px 6px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .ex__usage td { text-align: right; padding: 4px 6px; border-top: 1px solid rgb(var(--ink-rgb) / .05); }
    .ex__usage th:first-child, .ex__usage td:first-child { text-align: left; }
    .ex__usage-sub td { color: color-mix(in srgb, var(--mat-sys-on-surface) 65%, transparent); }
    .ex__req { display: flex; align-items: baseline; gap: 8px; padding: 5px 0; font-size: 12px; border-bottom: 1px dashed rgb(var(--ink-rgb) / .05); }
    .ex__req-card { font-weight: 600; }
    .ex__req-text { flex: 1; min-width: 0; }
    .ex__req-status { flex: none; padding: 1px 8px; border-radius: 10px; font-size: 11px; background: rgb(var(--ink-rgb) / .08); }
    .ex__req-status--running, .ex__req-status--claimed { background: color-mix(in srgb, var(--mat-sys-primary) 25%, transparent); }
    .ex__req-status--queued { background: rgba(210,153,34,.25); }
    .ex__req-status--done { background: rgba(63,185,80,.2); }
    .ex__req-status--failed, .ex__req-status--expired { background: rgba(240,113,106,.2); }
  `]
})
export class ExecutorsDialogComponent implements OnInit, OnDestroy {
  private api = inject(ExecutionQueueService);
  private ref = inject(MatDialogRef<ExecutorsDialogComponent>);
  private setupGuide = inject(SetupGuideService);
  private clipboard = inject(CliipboardService);
  private snackBar = inject(MatSnackBar);
  private ws = inject(WsService);
  private userId: string | null = inject(StorageService).getAccess()?.user?.externalId ?? null;
  private localExecutor = inject(LocalExecutorService);
  private reposLocal = inject(ReposLocalService);

  readonly reposCommand = REPOS_COMMAND;
  readonly statusLabel = REQUEST_STATUS_LABEL;
  readonly sourceLabel = REQUEST_SOURCE_LABEL;
  readonly kindLabel = requestKindLabel;

  readonly loading = signal(true);
  readonly workers = signal<ExecutionWorker[]>([]);
  readonly history = signal<ExecutionRequest[]>([]);
  readonly settings = signal<ExecutionUserSettings | null>(null);
  readonly latestVersion = signal<string | null>(null);
  readonly busy = signal<string | null>(null);
  readonly openDoctor = signal<string | null>(null);
  readonly openRepos = signal<string | null>(null);
  /** 0110: tela Repositórios pelo executor desta máquina (canal local): estado, lista, mensagem e o nome a clonar. */
  readonly localState = signal<'idle' | 'loading' | 'ok' | 'missing' | 'denied' | 'old' | 'other'>('idle');
  readonly localRepos = signal<LocalReposList | null>(null);
  private localWorkerId: string | null = null;
  readonly localMsg = signal<string | null>(null);
  readonly reposBusy = signal(false);
  cloneName = '';
  private localPoll?: ReturnType<typeof setTimeout>;
  readonly now = signal(Date.now());
  readonly usage = signal<ExecutionUsageReport | null>(null);
  readonly usageDays = signal(30);
  readonly usageAll = signal(false);
  private readonly roles = inject(RoleService);
  readonly isAdmin = this.roles.isAdmin;
  readonly notNeededText = NOT_NEEDED_TEXT;
  /** 0134: texto do executor sem o código de correção (o código vira botão). */
  clean(message: string | null | undefined): string { return stripFix(message); }
  fixCode(message: string | null | undefined): string | null { return parseFix(message).code; }

  /** 0099 (ajustes 2): perfil da máquina (o servidor diz; senão, pelos papéis de quem vê). */
  profileOf(w: ExecutionWorker): SetupProfile {
    return effectiveProfile(w, this.roles.setupProfile);
  }

  /** Check fora do perfil (Gestão: repositórios, bancos, git, AWS, NuGet) — "não necessário", nunca erro. */
  notNeeded(c: ExecutionDoctorCheck, w: ExecutionWorker): boolean {
    return !checkApplies(c, this.profileOf(w), w.doctorRequiredFor);
  }

  /** Problemas do diagnóstico que contam para o perfil (`profileDoctorProblems` do servidor; senão a regra da tela). */
  problemCount(w: ExecutionWorker): number {
    return workerProblemCount(w, this.profileOf(w));
  }

  budget: number | null = null;
  autoEnabled = false;
  autoTypes = '';
  autoStates = '';
  autoAreas = '';
  autoAssigned = '@Me';
  autoMax = 5;

  private poll?: ReturnType<typeof setInterval>;
  private debounce?: ReturnType<typeof setTimeout>;

  /** Só quando a versão publicada é MAIS NOVA que a da máquina (1.0.10 > 1.0.9). */
  readonly outdated = (w: ExecutionWorker) => {
    if (!w.latestAgentVersion || !w.agentVersion) return false;
    const a = w.latestAgentVersion.split('.').map(Number), b = w.agentVersion.split('.').map(Number);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (a[i] || 0) - (b[i] || 0);
      if (d !== 0) return d > 0;
    }
    return false;
  };

  ngOnInit(): void {
    this.load(true);
    this.loadUsage();
    this.api.agent().subscribe({ next: (a) => this.latestVersion.set(a.version ?? null), error: () => {} });
    this.ws.on(EXECUTION_WORKERS_EVENT, this.onChanged);
    this.poll = setInterval(() => { this.now.set(Date.now()); if (!document.hidden) this.load(false); }, POLL_MS);
  }

  ngOnDestroy(): void {
    clearInterval(this.poll);
    clearTimeout(this.debounce);
    clearTimeout(this.localPoll);
    this.ws.off(EXECUTION_WORKERS_EVENT, this.onChanged);
  }

  loadUsage(): void {
    this.api.usageReport(this.usageDays(), this.usageAll()).subscribe({ next: (u) => this.usage.set(u), error: () => this.usage.set(null) });
  }

  /** Média do grupo com as partes da entrada (0044) — popover do total. */
  pct(v: number): string {
    return `${Math.round(v * 100)}%`;
  }

  reportUsage(r: ExecutionUsageReportRow): TokenUsage {
    const hasParts = r.avgCacheReadTokens != null;
    const group = r.phase === 'all' ? (r.channel === 'mcp' ? 'Com MCP' : 'Sem MCP') : `${r.channel === 'mcp' ? 'Com MCP' : 'Sem MCP'} · ${r.phase === 'analysis' ? 'análise' : 'correção'}`;
    return {
      freshInput: hasParts ? r.avgFreshInputTokens : null,
      cacheRead: hasParts ? r.avgCacheReadTokens : null,
      cacheWrite: hasParts ? r.avgCacheWriteTokens : null,
      input: r.avgInputTokens,
      output: r.avgOutputTokens,
      model: r.model,
      models: (r.models ?? []).map((m) => ({
        model: m.model, turns: m.avgTurns, freshInput: m.avgInputTokens, cacheRead: m.avgCacheReadTokens,
        cacheWrite: m.avgCacheWriteTokens, output: m.avgOutputTokens,
      })),
      average: true,
      // 0055: média por origem de leitura (só os planos que mediram)
      reads: r.sources?.length ? {
        sources: r.sources.map((s) => ({ key: s.key, calls: s.avgCalls, tokens: s.avgTokens })),
        reverseShare: r.avgReverseShare, plans: r.readPlans,
      } : null,
      title: `Média por plano — ${group}`,
      subtitle: `${r.plans} ${r.plans === 1 ? 'plano' : 'planos'} · ${r.avgTurns} respostas em média`,
    };
  }

  /** Consumo do pedido (0044): custo do pedido (não o acumulado da sessão) e as partes, quando o executor manda. */
  requestUsage(r: ExecutionRequest): TokenUsage | null {
    if (!r.inputTokens && !r.outputTokens && r.costUsd == null) return null;
    const hasParts = r.cacheReadTokens != null;
    return {
      freshInput: hasParts ? r.freshInputTokens : null,
      cacheRead: hasParts ? r.cacheReadTokens : null,
      cacheWrite: hasParts ? r.cacheWriteTokens : null,
      input: r.inputTokens,
      output: r.outputTokens,
      model: r.model,
      reportedCostUsd: r.costUsd,
      reportedBy: 'Claude Code',
      turns: r.turns,
      title: `Pedido #${r.cardNumber} — ${requestKindLabel(r.kind)}`,
      subtitle: r.finishedAt ? `terminou ${this.ago(r.finishedAt)}` : null,
      notes: [
        r.sessionCostUsd != null && r.costUsd != null && r.sessionCostUsd > r.costUsd + 0.005
          ? `A sessão é retomada a cada "continuar": acumulado dela até aqui ${formatUsd(r.sessionCostUsd)} — este pedido custou só a diferença.`
          : null,
        hasParts ? null : 'Executor antigo: só a entrada total (as partes chegam no executor 1.0.3).',
      ],
    };
  }

  usageRows(): ExecutionUsageReportRow[] {
    return this.usage()?.rows ?? [];
  }

  usageHasData(): boolean {
    return this.usageRows().some((r) => r.phase === 'all' && r.plans > 0);
  }

  /** "Com MCP, X% menos tokens de entrada por plano" — só com os dois grupos preenchidos. */
  usageDiff(): string | null {
    const mcp = this.usageRows().find((r) => r.channel === 'mcp' && r.phase === 'all');
    const script = this.usageRows().find((r) => r.channel === 'script' && r.phase === 'all');
    if (!mcp?.plans || !script?.plans || !script.avgInputTokens) return null;
    const pct = Math.round((1 - mcp.avgInputTokens / script.avgInputTokens) * 100);
    const base = `Com MCP: ${Math.abs(pct)}% ${pct >= 0 ? 'menos' : 'mais'} tokens de entrada por plano`;
    return `${base} (${mcp.plans} × ${script.plans} planos — compare casos parecidos antes de concluir).`;
  }

  tokens(n: number): string {
    return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} M` : n >= 1000 ? `${Math.round(n / 1000)} mil` : `${Math.round(n)}`;
  }

  time(value: string): string {
    const d = new Date(value);
    const sameDay = d.toDateString() === new Date().toDateString();
    return d.toLocaleString('pt-BR', sameDay ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }


  private onChanged = (payload: { userId?: string }) => {
    if (payload?.userId && this.userId && payload.userId !== this.userId) return;
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.load(false), 800);
  };

  private load(withSettings: boolean): void {
    forkJoin({ workers: this.api.myWorkers(), history: this.api.myRequests() }).subscribe({
      next: ({ workers, history }) => {
        this.loading.set(false);
        this.workers.set(workers);
        this.history.set(history.slice(0, 25));
        this.now.set(Date.now());
      },
      error: () => this.loading.set(false)
    });
    if (withSettings) {
      this.api.settings().subscribe({ next: (s) => this.applySettings(s), error: () => {} });
    }
  }

  private applySettings(s: ExecutionUserSettings): void {
    this.settings.set(s);
    this.budget = s.dailyBudgetUsd ?? null;
    this.autoEnabled = s.autoAnalyzeEnabled;
    this.autoTypes = s.autoWorkItemTypes.join(', ');
    this.autoStates = s.autoStates.join(', ');
    this.autoAreas = s.autoAreaPaths.join(', ');
    this.autoAssigned = s.autoAssignedTo || '@Me';
    this.autoMax = s.autoMaxPerDay || 5;
  }

  saveSettings(): void {
    const list = (v: string) => v.split(',').map((x) => x.trim()).filter((x) => x.length > 0);
    this.busy.set('settings');
    this.api.saveSettings({
      dailyBudgetUsd: this.budget === null || `${this.budget}` === '' ? null : Number(this.budget),
      autoAnalyzeEnabled: this.autoEnabled,
      autoWorkItemTypes: list(this.autoTypes),
      autoStates: list(this.autoStates),
      autoAreaPaths: list(this.autoAreas),
      autoAssignedTo: this.autoAssigned.trim() || '@Me',
      autoMaxPerDay: Number(this.autoMax) || 5
    }).subscribe({
      next: (s) => { this.busy.set(null); this.applySettings(s); this.snackBar.open('Configurações salvas.', 'Ok', { duration: 4000 }); },
      error: (err) => { this.busy.set(null); this.snackBar.open(planApiError(err, 'Não foi possível salvar.'), 'Fechar', { duration: 8000 }); }
    });
  }

  setConcurrency(w: ExecutionWorker, value: number): void {
    this.mutate(w, this.api.configureWorker(w.id, { maxConcurrency: value }));
  }

  pause(w: ExecutionWorker): void { this.mutate(w, this.api.pauseWorker(w.id)); }
  requestDoctor(w: ExecutionWorker): void { this.mutate(w, this.api.requestDoctor(w.id)); }
  resume(w: ExecutionWorker): void { this.mutate(w, this.api.resumeWorker(w.id)); }

  revoke(w: ExecutionWorker): void {
    if (!confirm(`Revogar a máquina "${w.name}"? A credencial dela deixa de valer e o que estiver rodando volta para a fila. Para usar de novo: prmake-agent register.`)) return;
    this.busy.set(w.id);
    this.api.revokeWorker(w.id).subscribe({
      next: () => { this.busy.set(null); this.workers.set(this.workers().filter((x) => x.id !== w.id)); },
      error: (err) => { this.busy.set(null); this.snackBar.open(planApiError(err, 'Não foi possível revogar.'), 'Fechar', { duration: 8000 }); }
    });
  }

  private mutate(w: ExecutionWorker, request: ReturnType<ExecutionQueueService['pauseWorker']>): void {
    this.busy.set(w.id);
    request.subscribe({
      next: (updated) => { this.busy.set(null); this.workers.set(this.workers().map((x) => (x.id === updated.id ? updated : x))); },
      error: (err) => { this.busy.set(null); this.snackBar.open(planApiError(err, 'Não foi possível alterar a máquina.'), 'Fechar', { duration: 8000 }); this.load(false); }
    });
  }

  toggleDoctor(id: string): void {
    this.openDoctor.set(this.openDoctor() === id ? null : id);
  }

  toggleRepos(id: string): void {
    this.openRepos.set(this.openRepos() === id ? null : id);
    const w = this.workers().find((x) => x.id === id);
    if (this.openRepos() === id && w) void this.loadLocal(w);
  }

  /** 0110: o executor que responde em 127.0.0.1 é o desta linha? Então clonar/atualizar/escolher vão pela tela. */
  private async loadLocal(w: ExecutionWorker): Promise<void> {
    clearTimeout(this.localPoll);
    this.localWorkerId = null;
    this.localRepos.set(null);
    this.localState.set('loading');
    const { hello, reason } = await this.localExecutor.hello();
    if (!hello) return void this.localState.set(reason === 'denied' ? 'denied' : 'missing');
    if (!isThisMachine(w.name, hello.worker)) return void this.localState.set(hello.worker ? 'other' : 'old');
    if (!hello.features.includes(REPOS_PURPOSE)) return void this.localState.set('old');
    this.localWorkerId = w.id;
    await this.refreshLocal();
  }

  private async refreshLocal(): Promise<void> {
    clearTimeout(this.localPoll);
    try {
      const list = await this.reposLocal.list();
      this.localRepos.set(list);
      this.localState.set('ok');
      // clonando: a lista se atualiza sozinha até terminar
      if (list.cloning.length && this.openRepos() === this.localWorkerId) this.localPoll = setTimeout(() => void this.refreshLocal(), 5000);
    } catch (err) {
      this.localState.set('missing');
      this.localMsg.set((err as Error)?.message ?? 'O executor desta máquina não respondeu.');
    }
  }

  /** Lista local quando a linha é desta máquina (mais nova que o sinal de vida). */
  localFor(w: ExecutionWorker): LocalReposList | null {
    return this.localState() === 'ok' && this.localWorkerId === w.id ? this.localRepos() : null;
  }

  rows(map: ExecutionRepoMap, local: LocalReposList | null): (ExecutionRepoMap['items'][number])[] {
    if (!local) return map.items;
    return local.items.map((i: LocalRepoItem) => ({
      name: i.name, path: i.path, kind: i.kind, branch: i.branch, source: i.source, confirmed: true, gone: !i.exists,
      managed: i.managed, fetchedAt: i.fetchedAt, error: i.error,
    }));
  }

  validName(name: string): boolean {
    return validRepoName(name);
  }

  async cloneNow(name: string): Promise<void> {
    const repo = (name ?? '').trim();
    if (!validRepoName(repo)) return;
    this.reposBusy.set(true);
    try {
      const r = await this.reposLocal.clone(repo);
      this.localMsg.set(cloneMessage(r, repo));
      if (r.state === 'cloning' || r.state === 'done') this.cloneName = '';
    } catch (err) {
      this.localMsg.set((err as Error)?.message ?? `Não deu para clonar ${repo}.`);
    } finally {
      this.reposBusy.set(false);
      await this.refreshLocal();
    }
  }

  async fetchNow(repo: string): Promise<void> {
    this.reposBusy.set(true);
    try {
      const r = await this.reposLocal.fetch(repo);
      this.localMsg.set(`${repo}: ${r.message}`);
    } catch (err) {
      this.localMsg.set(`${repo}: ${(err as Error)?.message ?? 'não atualizou'}`);
    } finally {
      this.reposBusy.set(false);
      await this.refreshLocal();
    }
  }

  async choose(repo: string, path: string): Promise<void> {
    this.reposBusy.set(true);
    try {
      await this.reposLocal.choose(repo, path);
      this.localMsg.set(`${repo}: clone de trabalho = ${path}.`);
    } catch (err) {
      this.localMsg.set((err as Error)?.message ?? 'Não deu para escolher.');
    } finally {
      this.reposBusy.set(false);
      await this.refreshLocal();
    }
  }

  /** Mapa com algo para resolver: clone repetido, padrão sem clone ou pasta que sumiu (0048). */
  repoPending(map: ExecutionRepoMap): boolean {
    return Object.keys(map.ambiguous ?? {}).length > 0 || (map.missing?.length ?? 0) > 0 || map.items.some((r) => r.gone);
  }

  repoPendingText(map: ExecutionRepoMap): string {
    const parts: string[] = [];
    const amb = Object.keys(map.ambiguous ?? {}).length;
    if (amb) parts.push(`${amb} com mais de um clone`);
    if (map.missing?.length) parts.push(`${map.missing.length} sem clone`);
    const gone = map.items.filter((r) => r.gone).length;
    if (gone) parts.push(`${gone} pasta${gone === 1 ? '' : 's'} sumiu`);
    return parts.length ? ` · ${parts.join(', ')}` : '';
  }

  ambiguousList(map: ExecutionRepoMap): { name: string; paths: string[] }[] {
    return Object.entries(map.ambiguous ?? {}).map(([name, paths]) => ({ name, paths }));
  }

  sourceText(source?: string | null, confirmed?: boolean): string {
    return originText(source, confirmed);
  }

  /** 0132: Primeiros passos na etapa do executor (a linha de instalação e a preparação ao vivo desta máquina). */
  addMachine(): void {
    this.ref.close();
    void this.setupGuide.open('executor');
  }

  copy(text: string): void {
    this.clipboard.copyFullDescriptionToClipboard(text);
  }

  ago(value?: string | null): string {
    if (!value) return '—';
    const diff = Math.max(0, this.now() - Date.parse(value));
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'agora';
    if (min < 60) return `há ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `há ${h} h`;
    return new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  close(): void {
    this.ref.close();
  }
}
