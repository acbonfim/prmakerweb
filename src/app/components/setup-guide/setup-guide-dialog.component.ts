import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { GlobalService } from '../../services/global.service';
import { UserIntegration } from '../../services/user-integration.service';
import { AGENT_INSTALL_COMMAND } from '../execution-plan/execution-queue.model';
import { ExecutorsDialogComponent } from '../executors-dialog/executors-dialog.component';
import { AccessesDialogComponent } from '../accesses-dialog/accesses-dialog.component';
import { MyIntegrationsDialogComponent, MyIntegrationsDialogData } from '../my-integrations-dialog/my-integrations-dialog.component';
import { SkillsDialogComponent } from '../skills-dialog/skills-dialog.component';
import { IntegrationGuide, devOpsContext, devOpsProfileGuide, guideFor } from './integration-guides';
import { SetupGuideService, SetupStepId, SetupStepStatus } from './setup-guide.service';
import { NOT_NEEDED_TEXT, isAiIntegration, profileProblems } from './setup-profile.logic';
import { AZURE_PLUGIN, essentialErrors, isRequiredToStart } from './setup-steps.logic';
import { ConfigureNowService } from '../configure-now/configure-now.service';

type Os = 'unix' | 'windows';
type Section = SetupStepId | 'later' | 'card';

interface IntegrationRow {
  key: string;
  guide: IntegrationGuide;
  integration?: UserIntegration;
}

const POLL_MS = 30_000;
/** Ordem do passo a passo: primeiro o que bloqueia, depois o opcional. */
const ORDER = ['AzureDevOps Configurations', 'devops-profile', 'Github Configurations', 'AI Configurations', 'Claude Plugin', 'Gemini Plugin', 'Teams Configurations'];

/**
 * 0083: "Primeiros passos no PRMake" — o caminho completo para o Claude analisar os cards pela tela: integrações
 * pessoais (com o passo a passo de cada token/chave), Claude Code, skills, bancos e executor. Cada etapa mostra o status
 * real (integrações pelo plugin; máquina pelo diagnóstico do executor) e abre a tela de configuração no ponto certo.
 * 0111: só o necessário para começar (PAT do Azure DevOps + executor); GitHub, IA, Teams e Meus acessos em "Quando precisar".
 */
@Component({
  selector: 'app-setup-guide-dialog',
  standalone: true,
  imports: [NgTemplateOutlet, MatButtonModule, MatButtonToggleModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  template: `
    <div class="sg">
      <header class="sg__head">
        <mat-icon class="sg__lead">rocket_launch</mat-icon>
        <div class="sg__titles">
          <span class="sg__title">Primeiros passos no PRMake</span>
          @if (setup.isManagement()) {
            <span class="sg__sub">O mínimo para usar a Mesa de gestão com o Claude — uns 5 minutos, uma vez só.</span>
          } @else {
            <span class="sg__sub">O mínimo para o Claude analisar os seus cards pela tela — uns 5 minutos, uma vez só; o resto a tela pede quando precisar.</span>
          }
        </div>
        <button mat-icon-button (click)="ref.close()" aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="sg__progress" role="status">
        <div class="sg__bar" aria-hidden="true"><span [style.width.%]="percent()"></span></div>
        <span class="sg__progress-text">
          @if (setup.complete()) {
            <mat-icon class="ok">check_circle</mat-icon> Tudo pronto: o PRMake já pode analisar os seus cards.
          } @else {
            {{ setup.requiredDone() }} de {{ setup.requiredTotal() }} etapas obrigatórias prontas
          }
        </span>
        <button mat-button class="sg__refresh" (click)="refresh()" [disabled]="setup.loading()" matTooltip="Ler o status de novo (integrações e máquinas)">
          @if (setup.loading()) { <mat-spinner diameter="16"></mat-spinner> } @else { <mat-icon>refresh</mat-icon> }
          Verificar
        </button>
      </div>

      <div class="sg__body">
        <div class="sg__need">
          <!-- 0111: para começar, só o token do Azure DevOps e o executor; o resto a tela pede na hora do uso -->
          <b>Para começar:</b> o token do Azure DevOps{{ org() ? ' (' + org() + ')' : '' }} e o executor na sua máquina — um comando instala
          o Claude Code, as skills e o executor (deixe a máquina ligada, com o Claude Code logado).
          @if (setup.isManagement()) {
            Chave de API de IA não é preciso: com o executor, a IA da tela roda pelo Claude Code da sua máquina.
          } @else {
            GitHub, Teams, chave de IA e acessos de banco ficam para <b>quando precisar</b> — a tela pede na hora e volta para o que você estava fazendo.
          }
        </div>

        <!-- 1. Azure DevOps -->
        <section class="st" [class.st--open]="open() === 'integrations'">
          <button type="button" class="st__head" (click)="toggle('integrations')" [attr.aria-expanded]="open() === 'integrations'">
            <ng-container *ngTemplateOutlet="num; context: { n: 1, s: status('integrations') }"></ng-container>
            <span class="st__titles">
              <span class="st__title">Azure DevOps — seu token (PAT)</span>
              <span class="st__detail">{{ status('integrations').detail }}</span>
            </span>
            <ng-container *ngTemplateOutlet="chip; context: { s: status('integrations') }"></ng-container>
            <mat-icon class="st__chevron">expand_more</mat-icon>
          </button>
          @if (open() === 'integrations') {
            <div class="st__body">
              <p>O PRMake lê, comenta e move os cards no Azure DevOps <b>em seu nome</b>. Gere o token pelo passo a passo e cole em
                <b>Minhas integrações</b>.</p>
              @if (setup.integrationsError()) {
                <p class="err"><mat-icon>error_outline</mat-icon> Não consegui ler as suas integrações. Tente "Verificar" ou abra Minhas integrações.</p>
              }
              @for (row of rows(); track row.key) {
                <ng-container *ngTemplateOutlet="integrationRow; context: { row: row }"></ng-container>
              }
              <div class="st__actions">
                <button mat-flat-button color="primary" (click)="fill(azure())"><mat-icon>hub</mat-icon>Abrir Minhas integrações</button>
              </div>
            </div>
          }
        </section>

        <!-- 2. Executor (Claude Code + skills + executor num comando — 0110) -->
        <section class="st" [class.st--open]="open() === 'executor'">
          <button type="button" class="st__head" (click)="toggle('executor')" [attr.aria-expanded]="open() === 'executor'">
            <ng-container *ngTemplateOutlet="num; context: { n: 2, s: status('executor') }"></ng-container>
            <span class="st__titles">
              <span class="st__title">Executor — o Claude Code da sua máquina pela tela</span>
              <span class="st__detail">{{ status('executor').detail }}</span>
            </span>
            <ng-container *ngTemplateOutlet="chip; context: { s: status('executor') }"></ng-container>
            <mat-icon class="st__chevron">expand_more</mat-icon>
          </button>
          @if (open() === 'executor') {
            <div class="st__body">
              <p>Quem analisa os cards — e roda as ações de IA da tela, sem chave de API — é o <b>Claude Code no seu computador</b>, com a sua conta
                do Claude. O executor deixa a máquina pegar o que você pede pela tela (<b>Analisar com Claude</b>, respostas, <b>Continuar</b>).</p>
              <mat-button-toggle-group class="os" [value]="os()" (change)="os.set($event.value)" hideSingleSelectionIndicator>
                <mat-button-toggle value="unix"><mat-icon>laptop_mac</mat-icon> macOS / Linux</mat-button-toggle>
                <mat-button-toggle value="windows"><mat-icon>desktop_windows</mat-icon> Windows</mat-button-toggle>
              </mat-button-toggle-group>
              <ol class="gd__steps">
                <li>Abra <b>Skills do Claude</b> e clique em <b>Gerar API Key e montar o comando</b>.
                  <div><button mat-stroked-button (click)="openSkills()"><mat-icon>smart_toy</mat-icon>Abrir Skills do Claude</button></div></li>
                <li>Copie o comando e rode {{ os() === 'windows' ? 'no PowerShell' : 'no terminal' }}: ele instala o que faltar (Claude Code, GitHub CLI),
                  as skills e o <b>executor</b>, e já o deixa ligado.</li>
                <li>Faça o login do Claude Code uma vez: rode <code>claude</code> num terminal novo e use <code>/login</code> com a sua conta.</li>
                @if (setup.isManagement()) {
                  <li>Deixe a máquina ligada. Os pedidos da Mesa rodam numa pasta neutra (<code>~/.prmake/desk</code>) — sem repositórios nem git.</li>
                } @else {
                  <li>Deixe a máquina ligada. Não precisa clonar nada: o executor clona sozinho o repositório que faltar (ou usa os seus clones).</li>
                }
              </ol>
              @if (setup.worker(); as w) {
                <div class="wk">
                  <span class="wk__dot" [class.wk__dot--on]="w.online && w.status === 'active'"></span>
                  <b>{{ w.name }}</b>
                  <span class="wk__meta">{{ w.status === 'paused' ? 'pausada' : w.online ? 'online' : 'offline' }}
                    {{ w.agentVersion ? ' · executor ' + w.agentVersion : '' }}{{ w.claudeVersion ? ' · Claude Code ' + w.claudeVersion : '' }}</span>
                </div>
                @if (problems().length) {
                  <ul class="dr">
                    @for (c of problems(); track c.name) {
                      @if (c.notNeeded) {
                        <li class="dr--skip"><mat-icon>remove_circle_outline</mat-icon><span><b>{{ c.name }}</b>: {{ notNeededText }}</span></li>
                      } @else {
                        <li [class.dr--warn]="!c.essential">
                          <mat-icon>{{ c.essential ? 'error' : 'warning' }}</mat-icon>
                          <span><b>{{ c.name }}</b>{{ c.message ? ': ' + c.message : '' }}{{ c.essential ? '' : ' (não impede começar)' }}</span>
                        </li>
                      }
                    }
                  </ul>
                }
              }
              <p class="gd__hint">Já instalou as skills antes? Só o executor: <ng-container *ngTemplateOutlet="cmd; context: { c: agentCommand }"></ng-container></p>
              <div class="st__actions">
                <button mat-flat-button color="primary" (click)="openExecutors()"><mat-icon>dns</mat-icon>Abrir Meus executores</button>
              </div>
            </div>
          }
        </section>

        <!-- 3. Quando precisar (0111): não bloqueia começar — a tela pede na hora do uso -->
        <section class="st" [class.st--open]="open() === 'later'">
          <button type="button" class="st__head" (click)="toggle('later')" [attr.aria-expanded]="open() === 'later'">
            <span class="num num--opt">@if (laterDone() === setup.later().length) { <mat-icon>check</mat-icon> } @else { <mat-icon>schedule</mat-icon> }</span>
            <span class="st__titles">
              <span class="st__title">Quando precisar — {{ laterTitles() }}</span>
              <span class="st__detail">{{ laterDone() }} de {{ setup.later().length }} prontos · não impede começar: a tela pede na hora</span>
            </span>
            <mat-icon class="st__chevron">expand_more</mat-icon>
          </button>
          @if (open() === 'later') {
            <div class="st__body">
              @for (item of setup.later(); track item.key) {
                <article class="it" [class.it--open]="guideOpen() === item.key">
                  <div class="it__head">
                    <mat-icon class="it__icon">{{ item.icon }}</mat-icon>
                    <span class="it__titles">
                      <span class="it__title">{{ item.title }}</span>
                      <span class="it__plugin">{{ item.detail }}</span>
                    </span>
                    @if (item.done) { <span class="chip chip--ok"><mat-icon>check_circle</mat-icon>Pronto</span> }
                    @else { <span class="chip chip--opt"><mat-icon>schedule</mat-icon>Quando precisar</span> }
                    <button mat-button class="it__how" (click)="toggleGuide(item.key)" [attr.aria-expanded]="guideOpen() === item.key">
                      <mat-icon>{{ guideOpen() === item.key ? 'expand_less' : 'help_outline' }}</mat-icon>Por quê
                    </button>
                    @if (item.key === 'accesses') {
                      <button mat-stroked-button class="it__fill" (click)="openAccesses()"><mat-icon>key</mat-icon>Abrir Meus acessos</button>
                    } @else if (item.plugin) {
                      <button mat-stroked-button class="it__fill" (click)="configureLater(item.key, item.plugin)">
                        <mat-icon>{{ item.done ? 'edit' : 'bolt' }}</mat-icon>{{ item.done ? 'Revisar' : 'Configurar agora' }}
                      </button>
                    }
                  </div>
                  @if (guideOpen() === item.key) {
                    <div class="gd">
                      <p class="gd__why" [innerHTML]="item.why"></p>
                      @if (item.key === 'ai' && !item.done) {
                        <div class="gd__links">
                          <button mat-stroked-button (click)="openExecutors()"><mat-icon>dns</mat-icon>Ligar o executor (sem chave)</button>
                        </div>
                      }
                    </div>
                  }
                </article>
              }
            </div>
          }
        </section>

        <!-- 6. Primeiro card -->
        <section class="st" [class.st--open]="open() === 'card'">
          <button type="button" class="st__head" (click)="toggle('card')" [attr.aria-expanded]="open() === 'card'">
            <span class="num" [class.num--done]="setup.complete()">@if (setup.complete()) { <mat-icon>flag</mat-icon> } @else { 3 }</span>
            <span class="st__titles">
              <span class="st__title">{{ setup.isManagement() ? 'Abra a Mesa de gestão' : 'Analise o primeiro card' }}</span>
              <span class="st__detail">{{ setup.complete() ? 'Tudo pronto — pode começar' : 'Depois das etapas obrigatórias' }}</span>
            </span>
            <mat-icon class="st__chevron">expand_more</mat-icon>
          </button>
          @if (open() === 'card') {
            <div class="st__body">
              @if (setup.isManagement()) {
                <ol class="gd__steps">
                  <li>Na <b>Mesa de gestão</b>, crie um épico para o tema que você acompanha (ou abra um que já existe).</li>
                  <li>Na aba <b>Cards</b>, o <b>Acompanhamento</b> mostra os PRs e em quais ambientes cada card já está.</li>
                  <li>Peça ao <b>Especialista</b> do épico: relatórios, duplicados, criar ou mover cards — ele usa a Base Solvace e as ferramentas do PRMake.</li>
                </ol>
                <div class="st__actions">
                  <button mat-flat-button color="primary" (click)="ref.close('card')"><mat-icon>arrow_forward</mat-icon>Ir para a Mesa de gestão</button>
                </div>
              } @else {
                <ol class="gd__steps">
                  <li>Na tela do card, digite o número do card do DevOps e aperte <b>Enter</b>.</li>
                  <li>Clique em <b>Analisar com Claude</b>: o plano aparece ao vivo, etapa por etapa.</li>
                  <li>Quando uma etapa perguntar algo, <b>responda nela</b>. Dúvidas vão para o <b>Especialista do caso</b>.</li>
                </ol>
                <div class="st__actions">
                  <button mat-flat-button color="primary" (click)="ref.close('card')"><mat-icon>arrow_forward</mat-icon>Ir para a tela do card</button>
                </div>
              }
            </div>
          }
        </section>
      </div>

      <footer class="sg__foot">
        <span class="sg__hint">Para voltar aqui: menu do usuário → <b>Primeiros passos</b>.</span>
        <span class="sg__spacer"></span>
        <button mat-button (click)="ref.close()">Fechar</button>
      </footer>
    </div>

    <ng-template #integrationRow let-row="row">
      <article class="it" [class.it--open]="guideOpen() === row.key">
        <div class="it__head">
          <mat-icon class="it__icon">{{ row.guide.icon }}</mat-icon>
          <span class="it__titles">
            <span class="it__title">{{ row.guide.title }}</span>
            @if (row.integration) { <span class="it__plugin">{{ row.integration.description }}</span> }
          </span>
          @if (row.integration; as i) {
            @if (i.configured) { <span class="chip chip--ok"><mat-icon>check_circle</mat-icon>Configurado</span> }
            @else { <span class="chip chip--pending"><mat-icon>warning</mat-icon>Pendente</span> }
          } @else {
            <span class="chip chip--muted">Consulta</span>
          }
          <button mat-button class="it__how" (click)="toggleGuide(row.key)" [attr.aria-expanded]="guideOpen() === row.key">
            <mat-icon>{{ guideOpen() === row.key ? 'expand_less' : 'help_outline' }}</mat-icon>{{ row.integration ? 'Como obter' : 'Ver' }}
          </button>
          @if (row.integration) {
            <button mat-stroked-button class="it__fill" (click)="fill(row.integration)">
              <mat-icon>edit</mat-icon>{{ row.integration.configured ? 'Revisar' : 'Preencher' }}
            </button>
          }
        </div>
        @if (guideOpen() === row.key) {
          <div class="gd">
            <p class="gd__why" [innerHTML]="row.guide.why"></p>
            <ol class="gd__steps">
              @for (s of row.guide.steps; track $index) { <li [innerHTML]="s"></li> }
            </ol>
            @if (row.guide.note) { <p class="gd__note"><mat-icon>shield</mat-icon><span [innerHTML]="row.guide.note"></span></p> }
            @if (row.guide.links.length) {
              <div class="gd__links">
                @for (l of row.guide.links; track l.url) {
                  <a mat-stroked-button [href]="l.url" target="_blank" rel="noopener"><mat-icon>open_in_new</mat-icon>{{ l.label }}</a>
                }
              </div>
            }
          </div>
        }
      </article>
    </ng-template>

    <ng-template #num let-n="n" let-s="s">
      <span class="num" [class.num--done]="s.state === 'done'" [class.num--opt]="!s.required && s.state !== 'done'">
        @if (s.state === 'done') { <mat-icon>check</mat-icon> } @else { {{ n }} }
      </span>
    </ng-template>

    <ng-template #chip let-s="s">
      @switch (s.state) {
        @case ('done') { <span class="chip chip--ok" [matTooltip]="s.verified ? 'Confirmado' : 'Marcado por você'"><mat-icon>{{ s.verified ? 'check_circle' : 'task_alt' }}</mat-icon>Pronto</span> }
        @case ('recommended') { <span class="chip chip--opt"><mat-icon>radio_button_unchecked</mat-icon>Recomendado</span> }
        @case ('manual') { <span class="chip chip--muted"><mat-icon>schedule</mat-icon>A fazer</span> }
        @default { <span class="chip chip--pending"><mat-icon>warning</mat-icon>Pendente</span> }
      }
    </ng-template>

    <ng-template #cmd let-c="c">
      <div class="cmd">
        <code>{{ c }}</code>
        <button mat-icon-button (click)="copy(c)" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button>
      </div>
    </ng-template>

  `,
  styles: [`
    .sg { display: flex; flex-direction: column; max-height: 90vh; color: var(--mat-sys-on-surface); background: var(--surface-1, var(--lt-2a2a2a, #2a2a2a)); }
    .sg__head { display: flex; align-items: center; gap: 10px; padding: 14px 10px 14px 20px; background: var(--surface-2, var(--lt-323232, #323232)); }
    .sg__lead { color: var(--mat-sys-primary); }
    .sg__titles { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .sg__title { font-weight: 600; font-size: 16px; }
    .sg__sub { font-size: 12px; opacity: .65; }
    .sg__progress { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 10px 20px; border-bottom: 1px solid rgb(var(--ink-rgb) / .06); }
    .sg__bar { flex: 1 1 160px; height: 6px; border-radius: 3px; background: rgb(var(--ink-rgb) / .08); overflow: hidden; }
    .sg__bar span { display: block; height: 100%; background: var(--mat-sys-primary); transition: width .3s; }
    .sg__progress-text { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; }
    .sg__progress-text .ok { color: var(--lt-3fb950, #3fb950); font-size: 18px; width: 18px; height: 18px; }
    .sg__refresh mat-spinner { display: inline-block; margin-right: 6px; }
    .sg__body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 20px 18px; display: flex; flex-direction: column; gap: 8px; }
    .sg__need { font-size: 12.5px; padding: 9px 12px; border-radius: 10px; background: rgba(142,108,240,.1); border: 1px solid rgba(196,167,255,.22); line-height: 1.5; }
    .sg__foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 16px; background: var(--surface-2, var(--lt-323232, #323232)); }
    .sg__hint { font-size: 12px; opacity: .65; }
    .sg__spacer { flex: 1; }

    .st { border: 1px solid rgb(var(--ink-rgb) / .08); border-radius: 12px; background: rgb(var(--ink-rgb) / .02); }
    .st--open { border-color: rgba(196,167,255,.3); }
    .st__head { width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px 12px; background: none; border: 0; color: inherit; text-align: left; cursor: pointer; font: inherit; border-radius: 12px; }
    .st__head:hover { background: rgb(var(--ink-rgb) / .03); }
    .st__titles { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .st__title { font-weight: 600; font-size: 13.5px; }
    .st__detail { font-size: 12px; opacity: .65; overflow: hidden; text-overflow: ellipsis; }
    .st__chevron { opacity: .6; transition: transform .2s; }
    .st--open .st__chevron { transform: rotate(180deg); }
    .st__body { padding: 0 14px 14px 52px; font-size: 13px; }
    .st__body > p { margin: 0 0 10px; line-height: 1.55; opacity: .85; }
    .st__actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }

    .num { flex: none; width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700;
      background: var(--mat-sys-primary); color: var(--mat-sys-on-primary); }
    .num .mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .num--done { background: var(--lt-2ea043, #2ea043); color: #fff; }
    .num--opt { background: rgb(var(--ink-rgb) / .12); color: inherit; }

    .chip { flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; white-space: nowrap; }
    .chip .mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .chip--ok { color: var(--lt-3fb950, #3fb950); background: rgba(63,185,80,.12); }
    .chip--pending { color: var(--lt-d29922, #d29922); background: rgba(210,153,34,.14); }
    .chip--opt { color: var(--lt-8b949e, #8b949e); background: rgba(139,148,158,.14); }
    .chip--muted { color: var(--lt-8b949e, #8b949e); background: rgba(139,148,158,.1); }

    .it { border-top: 1px solid rgb(var(--ink-rgb) / .06); padding: 8px 0; }
    .it__head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
    .it__icon { color: var(--mat-sys-primary); flex: none; }
    .it__titles { flex: 1 1 200px; min-width: 0; display: flex; flex-direction: column; }
    .it__title { font-weight: 600; font-size: 13px; }
    .it__plugin { font-size: 11.5px; opacity: .55; }
    .gd { margin: 8px 0 4px 34px; padding: 10px 12px; border-radius: 10px; background: rgb(var(--shade-rgb, 0 0 0) / calc(.18 * var(--shade-k, 1))); }
    .gd__why { margin: 0 0 6px; opacity: .85; }
    .gd__skip { display: flex; gap: 6px; align-items: center; margin: 0 0 6px; font-size: 12px; opacity: .75; }
    .gd__skip .mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .gd__steps { margin: 4px 0 8px; padding-left: 20px; line-height: 1.6; }
    .gd__steps li { margin-bottom: 4px; }
    .gd__note { display: flex; gap: 6px; align-items: flex-start; margin: 4px 0 8px; font-size: 12px; padding: 6px 10px; border-radius: 8px;
      background: rgba(210,153,34,.08); border: 1px solid rgba(210,153,34,.25); }
    .gd__note .mat-icon { flex: none; color: var(--lt-d29922, #d29922); font-size: 16px; width: 16px; height: 16px; margin-top: 1px; }
    .gd__links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .gd__links .mat-icon { font-size: 16px; width: 16px; height: 16px; }
    :host ::ng-deep .gd a:not(.mat-mdc-button-base), :host ::ng-deep .gd__steps a { color: var(--mat-sys-primary); }
    code { font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 11.5px; background: rgb(var(--ink-rgb) / .07); padding: 0 4px; border-radius: 4px; color: var(--lt-e6edf3, #e6edf3); }
    :host ::ng-deep .gd code, :host ::ng-deep .gd__steps code { font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 11.5px; background: rgb(var(--ink-rgb) / .07); padding: 0 4px; border-radius: 4px; color: var(--lt-e6edf3, #e6edf3); }

    .cmd { display: flex; align-items: center; gap: 6px; margin: 6px 0 2px; padding: 4px 4px 4px 12px; border-radius: 8px; background: rgb(var(--shade-rgb, 0 0 0) / calc(.35 * var(--shade-k, 1))); border: 1px solid rgb(var(--ink-rgb) / .08); }
    .cmd code { flex: 1; min-width: 0; background: none; padding: 0; word-break: break-all; white-space: pre-wrap; color: var(--lt-c9d1d9, #c9d1d9); font-size: 12px; }
    .os { margin: 0 0 8px; font-size: 12.5px; }
    .os .mat-icon { font-size: 17px; width: 17px; height: 17px; vertical-align: -3px; margin-right: 4px; }
    .gd__hint { margin: 10px 0 0; font-size: 12px; opacity: .75; }
    .err { display: flex; gap: 6px; align-items: center; color: var(--mat-sys-error, var(--lt-f2b8b5, #f2b8b5)); }

    .wk { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; font-size: 12.5px; }
    .wk__dot { width: 9px; height: 9px; border-radius: 50%; background: var(--lt-8b949e, #8b949e); }
    .wk__dot--on { background: var(--lt-3fb950, #3fb950); }
    .wk__meta { opacity: .65; }
    .dr { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
    .dr li { display: flex; gap: 6px; align-items: flex-start; }
    .dr .mat-icon { flex: none; font-size: 16px; width: 16px; height: 16px; color: var(--lt-f85149, #f85149); }
    .dr--warn .mat-icon { color: var(--lt-d29922, #d29922); }
    .dr--skip { opacity: .6; }
    .dr--skip .mat-icon { color: var(--lt-8b949e, #8b949e); }

    @media (max-width: 600px) {
      .st__body { padding-left: 14px; }
      .gd { margin-left: 0; }
      .st__head .chip { display: none; }
    }
  `]
})
export class SetupGuideDialogComponent implements OnInit, OnDestroy {
  readonly setup = inject(SetupGuideService);
  readonly ref = inject(MatDialogRef<SetupGuideDialogComponent, 'card' | undefined>);
  private readonly dialog = inject(MatDialog);
  private readonly global = inject(GlobalService);
  private readonly configureNow = inject(ConfigureNowService);

  readonly open = signal<Section | null>(null);
  readonly guideOpen = signal<string | null>(null);
  readonly os = signal<Os>(/win/i.test(navigator.userAgent) ? 'windows' : 'unix');

  readonly agentCommand = AGENT_INSTALL_COMMAND;
  readonly notNeededText = NOT_NEEDED_TEXT;

  readonly org = computed(() => devOpsContext(this.setup.integrations()).org);
  readonly percent = computed(() => {
    const total = this.setup.requiredTotal();
    return total ? Math.round((this.setup.requiredDone() / total) * 100) : 0;
  });

  /** 0111: só as integrações obrigatórias para começar (o Azure DevOps), com "Seus dados no Azure DevOps" logo depois do PAT. */
  readonly rows = computed<IntegrationRow[]>(() => {
    const list = this.setup.visibleIntegrations();
    const rows: IntegrationRow[] = list.filter(isRequiredToStart).map((i) => ({ key: i.description, integration: i, guide: guideFor(i, list) }));
    if (list.some((i) => i.description === AZURE_PLUGIN)) {
      rows.push({ key: 'devops-profile', guide: devOpsProfileGuide(list) });
    }
    const rank = (key: string) => {
      const index = ORDER.indexOf(key);
      return index < 0 ? ORDER.length : index;
    };
    return rows.sort((a, b) => rank(a.key) - rank(b.key));
  });

  readonly azure = computed(() => this.setup.visibleIntegrations().find((i) => i.description === AZURE_PLUGIN));
  readonly laterDone = computed(() => this.setup.later().filter((i) => i.done).length);
  readonly laterTitles = computed(() => this.setup.later().map((i) => i.key === 'accesses' ? 'Meus acessos' : i.title).join(', '));

  /** Problemas do diagnóstico da máquina: o essencial (bloqueia) primeiro; o resto é aviso. */
  readonly problems = computed(() => {
    const w = this.setup.worker();
    const essential = new Set(essentialErrors(w?.doctor).map((c) => c.name));
    return profileProblems(w?.doctor, this.setup.profile(), w?.doctorRequiredFor)
      .map((c) => ({ ...c, essential: essential.has(c.name) }))
      .sort((a, b) => Number(b.essential) - Number(a.essential));
  });

  private timer?: ReturnType<typeof setInterval>;

  async ngOnInit(): Promise<void> {
    if (!this.setup.loaded()) await this.setup.refresh();
    this.openFirstPending();
    this.timer = setInterval(() => { if (!this.setup.loading()) void this.setup.refresh(); }, POLL_MS);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  status(id: SetupStepId): SetupStepStatus {
    return this.setup.step(id);
  }

  toggle(section: Section): void {
    this.open.set(this.open() === section ? null : section);
  }

  toggleGuide(key: string): void {
    this.guideOpen.set(this.guideOpen() === key ? null : key);
  }

  async refresh(): Promise<void> {
    await this.setup.refresh();
  }

  copy(text: string): void {
    this.global.copyToClipBoard(text);
  }

  /** Abre Minhas integrações (na integração escolhida) e relê o status ao fechar. */
  fill(integration?: UserIntegration): void {
    const data: MyIntegrationsDialogData = { focus: integration?.description };
    this.dialog.open(MyIntegrationsDialogComponent, {
      width: '640px', maxWidth: '94vw', maxHeight: '90vh', panelClass: 'custom-dialog-container', data
    }).afterClosed().subscribe(() => void this.setup.refresh());
  }

  /** 0111: "Configurar agora" de um item "quando precisar" — o mesmo passo a passo que a tela abre na hora do uso. */
  async configureLater(key: string, plugin: string): Promise<void> {
    const reasons: Record<string, string> = {
      github: 'abrir e acompanhar os PRs no GitHub', teams: 'pedir a aprovação no Teams', ai: 'usar a IA da tela com uma chave sua',
      sentry: 'a análise e o especialista lerem os erros no Sentry'
    };
    const plugins = key === 'ai'
      ? this.setup.visibleIntegrations().filter((i) => isAiIntegration(i.description)).map((i) => i.description)
      : [plugin];
    await this.configureNow.integration(plugins.length ? plugins : [plugin], reasons[key] ?? 'continuar');
    void this.setup.refresh();
  }

  openSkills(): void {
    this.dialog.open(SkillsDialogComponent, {
      width: '680px', maxWidth: '94vw', maxHeight: '92vh', panelClass: 'custom-dialog-container', autoFocus: false
    }).afterClosed().subscribe(() => void this.setup.refresh());
  }

  /** 0109: bancos e ambientes desta máquina pela tela (senha só na máquina, pelo executor). */
  openAccesses(): void {
    this.dialog.open(AccessesDialogComponent, { width: '760px', maxWidth: '96vw', maxHeight: '92vh', panelClass: 'custom-dialog-container', autoFocus: false })
      .afterClosed().subscribe(() => void this.setup.refresh());
  }

  openExecutors(): void {
    this.dialog.open(ExecutorsDialogComponent, {
      width: '760px', maxWidth: '96vw', maxHeight: '92vh', panelClass: 'custom-dialog-container', autoFocus: false
    }).afterClosed().subscribe(() => void this.setup.refresh());
  }

  private openFirstPending(): void {
    const first = this.setup.steps().find((s) => s.required && s.state !== 'done');
    this.open.set(first?.id ?? 'card');
    // Nas integrações, já abre o passo a passo da primeira pendente.
    if (first?.id === 'integrations') {
      const pending = this.rows().find((r) => r.integration && !r.integration.configured);
      if (pending) this.guideOpen.set(pending.key);
    }
  }
}
