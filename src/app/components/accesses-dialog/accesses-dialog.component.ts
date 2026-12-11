import { NgTemplateOutlet } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CliipboardService } from '../../services/cliipboard.service';
import { LocalExecutorError, LocalExecutorService, LocalHello } from '../../services/local-executor.service';
import { AccessesService } from './accesses.service';
import { FixSuggestionComponent } from '../fix-suggestion/fix-suggestion.component';
import { parseFix, stripFix } from '../fix-suggestion/fix-suggestion.logic';
import {
  AccessTest,
  AccessesList,
  CREDENTIALS_PURPOSE,
  DB_TERMINAL_COMMAND,
  DatabaseAccess,
  DatabaseDraft,
  EMPTY_KNOWN,
  ENV_TERMINAL_COMMAND,
  EnvironmentAccess,
  EnvironmentDraft,
  KnownAccesses,
  KnownEnvironment,
  databaseDraftError,
  environmentDraftError,
  hostOf,
  keyFromUrl,
  knownEnvironment,
  permissionWarning,
  suggestedUsers,
  testTitle,
  testTone,
} from './accesses.logic';

type Phase = 'searching' | 'missing' | 'denied' | 'old' | 'ready' | 'error';
const OTHER_ENV = '__other';

/**
 * 0109 — "Meus acessos": bancos dos clientes e usuários dos ambientes Solvace desta máquina — listar, cadastrar, editar,
 * remover e testar. As senhas ficam SÓ na máquina: a tela fala com o executor local (canal da 0108); nada vai para a
 * API, banco ou log. A senha é só de escrita (a lista diz apenas se há senha) e editar com o campo vazio mantém a atual.
 * Os mesmos arquivos do terminal (prmake-skills.sh db-credentials / env-credentials), que continua valendo.
 */
@Component({
  selector: 'app-accesses-dialog',
  standalone: true,
  imports: [NgTemplateOutlet, FormsModule, MatButtonModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule,
    FixSuggestionComponent],
  template: `
    <div class="ac">
      <div class="ac__header">
        <mat-icon class="ac__lead">key</mat-icon>
        <div class="ac__titles">
          <span class="ac__title">Meus acessos</span>
          <span class="ac__sub">Bancos dos clientes e usuários dos ambientes — as senhas ficam só nesta máquina, gravadas pelo executor do PRMake. Nunca passam pelo servidor.</span>
        </div>
        @if (phase() === 'ready') {
          <button mat-icon-button (click)="reload()" [disabled]="busy()" matTooltip="Recarregar" aria-label="Recarregar"><mat-icon>refresh</mat-icon></button>
        }
        <button mat-icon-button (click)="close()" aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </div>

      <div class="ac__body">
        @switch (phase()) {
          @case ('searching') {
            <div class="ac__state"><mat-spinner diameter="22"></mat-spinner><span>Procurando o executor desta máquina…</span></div>
          }
          @case ('missing') {
            <div class="ac__box">
              <div class="ac__box-title"><mat-icon>computer</mat-icon> Executor do PRMake não encontrado nesta máquina</div>
              <p>Os acessos ficam guardados <strong>na máquina</strong> (nunca no PRMake) — por isso só dá para ver e editar por aqui
                quando o executor desta máquina está ligado.</p>
              <ol>
                <li>Instale e ligue o executor nesta máquina: menu do perfil → <strong>Meus executores</strong> (um comando no terminal).</li>
                <li>Com ele ligado, clique em <strong>Tentar de novo</strong>.</li>
              </ol>
              <p class="ac__note">Sem o executor, continue pelo terminal (no Windows, Git Bash) — grava os mesmos arquivos:</p>
              <div class="ac__cmd"><code>{{ dbCommand }}</code><button mat-icon-button (click)="copy(dbCommand)" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button></div>
              <div class="ac__cmd"><code>{{ envCommand }}</code><button mat-icon-button (click)="copy(envCommand)" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button></div>
              <div class="ac__row"><button mat-flat-button color="primary" (click)="start()"><mat-icon>refresh</mat-icon> Tentar de novo</button></div>
            </div>
          }
          @case ('denied') {
            <div class="ac__box ac__box--warn">
              <div class="ac__box-title"><mat-icon>block</mat-icon> O navegador bloqueou o acesso ao executor desta máquina</div>
              <p>O Chrome pede uma permissão para esta página falar com programas do próprio computador. Clique no <strong>cadeado</strong>
                ao lado do endereço → <strong>Configurações do site</strong> → permita <strong>"Apps e serviços neste dispositivo"</strong>
                (rede local) e clique em Tentar de novo.</p>
              <div class="ac__row"><button mat-flat-button color="primary" (click)="start()"><mat-icon>refresh</mat-icon> Tentar de novo</button></div>
            </div>
          }
          @case ('old') {
            <div class="ac__box ac__box--warn">
              <div class="ac__box-title"><mat-icon>update</mat-icon> O executor desta máquina ({{ hello()?.version || 'versão antiga' }}) ainda não tem Meus acessos</div>
              <p>Ele se atualiza sozinho em alguns minutos. Enquanto isso, o terminal continua valendo:</p>
              <div class="ac__cmd"><code>{{ dbCommand }}</code><button mat-icon-button (click)="copy(dbCommand)" matTooltip="Copiar"><mat-icon>content_copy</mat-icon></button></div>
              <div class="ac__row"><button mat-stroked-button (click)="start()"><mat-icon>refresh</mat-icon> Tentar de novo</button></div>
            </div>
          }
          @case ('error') {
            <div class="ac__box ac__box--bad">
              <div class="ac__box-title"><mat-icon>error_outline</mat-icon> Não deu para falar com o executor desta máquina</div>
              <p>{{ error() }}</p>
              <div class="ac__row"><button mat-stroked-button (click)="start()"><mat-icon>refresh</mat-icon> Tentar de novo</button></div>
            </div>
          }
          @case ('ready') {
            <div class="ac__machine">
              <mat-icon>computer</mat-icon>
              <span>Nesta máquina: <strong>{{ hello()?.worker || list()?.machine || 'esta máquina' }}</strong>
                @if (hello()?.version) { <span class="ac__muted">&nbsp;· executor {{ hello()?.version }}</span> }</span>
            </div>
            @if (message(); as m) {
              <div class="ac__alert" [class.ac__alert--bad]="m.error"><mat-icon>{{ m.error ? 'error_outline' : 'check_circle' }}</mat-icon><span>{{ m.text }}</span></div>
            }

            <!-- ── Bancos ─────────────────────────────────────────────────────── -->
            <section class="ac__section">
              <div class="ac__section-head">
                <span class="ac__section-title">Bancos dos clientes <span class="ac__muted">(somente leitura)</span></span>
                <span class="ac__spacer"></span>
                @if (!dbDraft()) {
                  <button mat-stroked-button (click)="newDatabase()" [disabled]="!dbFileOk()"><mat-icon>add</mat-icon> Cadastrar banco</button>
                }
              </div>
              @if (fileProblem(list()?.databases); as p) { <div class="ac__alert ac__alert--warn"><mat-icon>warning</mat-icon><span>{{ p }}</span></div> }

              @if (dbDraft() && !dbDraft()!.originalAlias) { <ng-container [ngTemplateOutlet]="dbForm"></ng-container> }
              @for (d of list()?.databases?.items ?? []; track d.alias) {
                <div class="ac__item">
                  <div class="ac__item-head">
                    <span class="ac__item-name">{{ d.alias }}</span>
                    @if (dbLabel(d.alias); as label) { <span class="ac__muted ac__ellipsis">{{ label }}</span> }
                    <span class="ac__chip" [class.ac__chip--ok]="d.hasPassword" [class.ac__chip--warn]="!d.hasPassword">
                      <mat-icon>{{ d.hasPassword ? 'lock' : 'lock_open' }}</mat-icon>{{ d.hasPassword ? 'senha guardada' : 'sem senha' }}</span>
                    <span class="ac__spacer"></span>
                    <button mat-button (click)="testDatabase(d)" [disabled]="isTesting('db:' + d.alias) || !list()?.tools?.databaseTest"
                            [matTooltip]="list()?.tools?.databaseTest ? 'Conecta e roda SELECT 1 (precisa da VPN)' : 'Falta a skill analisar-bug nesta máquina'">
                      @if (isTesting('db:' + d.alias)) { <mat-spinner diameter="14"></mat-spinner> } @else { <mat-icon>network_check</mat-icon> } Testar
                    </button>
                    <button mat-icon-button (click)="editDatabase(d)" matTooltip="Editar" [disabled]="busy()"><mat-icon>edit</mat-icon></button>
                    <button mat-icon-button class="ac__danger" (click)="removeDatabase(d)" matTooltip="Remover desta máquina" [disabled]="busy()"><mat-icon>delete</mat-icon></button>
                  </div>
                  <div class="ac__item-info">
                    <span>{{ d.hosts.join(', ') || 'sem host' }}</span><span>usuário: {{ d.user || '—' }}</span>
                  </div>
                  @if (testOf('db:' + d.alias); as t) { <ng-container [ngTemplateOutlet]="testView" [ngTemplateOutletContext]="{ $implicit: t, retry: retryDb(d) }"></ng-container> }
                  @if (dbDraft()?.originalAlias === d.alias) { <ng-container [ngTemplateOutlet]="dbForm"></ng-container> }
                </div>
              } @empty {
                @if (!dbDraft()) { <div class="ac__empty">Nenhum banco cadastrado nesta máquina — o Claude não consegue ler os bancos dos clientes até você cadastrar.</div> }
              }
            </section>

            <!-- ── Ambientes ──────────────────────────────────────────────────── -->
            <section class="ac__section">
              <div class="ac__section-head">
                <span class="ac__section-title">Ambientes Solvace <span class="ac__muted">(validação e reprodução com prints)</span></span>
                <span class="ac__spacer"></span>
                @if (!envDraft()) {
                  <button mat-stroked-button (click)="newEnvironment()" [disabled]="!envFileOk()"><mat-icon>add</mat-icon> Cadastrar ambiente</button>
                }
              </div>
              @if (fileProblem(list()?.environments); as p) { <div class="ac__alert ac__alert--warn"><mat-icon>warning</mat-icon><span>{{ p }}</span></div> }

              @if (envDraft() && !envDraft()!.originalEnv) { <ng-container [ngTemplateOutlet]="envForm"></ng-container> }
              @for (e of list()?.environments?.items ?? []; track e.env + '|' + e.user) {
                <div class="ac__item">
                  <div class="ac__item-head">
                    <span class="ac__item-name">{{ envLabel(e) }}</span>
                    @if (envKnown(e)?.readOnly) {
                      <span class="ac__chip ac__chip--info" matTooltip="DEMO/produção: a validação só navega e consulta — o teste de login não grava nada">somente leitura</span>
                    }
                    <span class="ac__chip" [class.ac__chip--ok]="e.hasPassword" [class.ac__chip--warn]="!e.hasPassword">
                      <mat-icon>{{ e.hasPassword ? 'lock' : 'lock_open' }}</mat-icon>{{ e.hasPassword ? 'senha guardada' : 'sem senha' }}</span>
                    <span class="ac__spacer"></span>
                    <button mat-button (click)="testEnvironment(e)" [disabled]="isTesting(envTestKey(e)) || !list()?.tools?.environmentTest"
                            [matTooltip]="list()?.tools?.environmentTest ? 'Tenta o login no ambiente (navegador sem janela, ~20 s)' : 'Falta a skill validar-ambiente nesta máquina'">
                      @if (isTesting(envTestKey(e))) { <mat-spinner diameter="14"></mat-spinner> } @else { <mat-icon>login</mat-icon> } Testar
                    </button>
                    <button mat-icon-button (click)="editEnvironment(e)" matTooltip="Editar" [disabled]="busy()"><mat-icon>edit</mat-icon></button>
                    <button mat-icon-button class="ac__danger" (click)="removeEnvironment(e)" matTooltip="Remover desta máquina" [disabled]="busy()"><mat-icon>delete</mat-icon></button>
                  </div>
                  <div class="ac__item-info">
                    <span>{{ e.user || '—' }}</span><span>{{ hostOf(e.url) }}</span>
                    @if (e.savedAt) { <span>senha gravada em {{ e.savedAt }}</span> }
                  </div>
                  @if (isTesting(envTestKey(e))) { <div class="ac__note">Entrando no ambiente… na primeira vez pode demorar (prepara o navegador da validação).</div> }
                  @if (testOf(envTestKey(e)); as t) { <ng-container [ngTemplateOutlet]="testView" [ngTemplateOutletContext]="{ $implicit: t, retry: retryEnv(e) }"></ng-container> }
                  @if (envDraft()?.originalEnv === e.env && envDraft()?.originalUser === e.user) { <ng-container [ngTemplateOutlet]="envForm"></ng-container> }
                </div>
              } @empty {
                @if (!envDraft()) { <div class="ac__empty">Nenhum ambiente cadastrado — a validação/reprodução em ambiente pede a senha quando precisar.</div> }
              }
            </section>

            <p class="ac__note ac__foot">
              <mat-icon>verified_user</mat-icon>
              <span>A senha vai desta tela direto para o executor desta máquina e fica em arquivos só seus
                (<code>{{ list()?.databases?.file }}</code> e <code>{{ list()?.environments?.file }}</code>, permissão 600). O PRMake nunca recebe
                nem mostra a senha — ela é só de escrita. O terminal continua valendo: <code>prmake-skills.sh db-credentials</code> /
                <code>env-credentials set</code>.</span>
            </p>
          }
        }
      </div>
    </div>

    <!-- ── formulários e resultado do teste ─────────────────────────────────── -->
    <ng-template #dbForm>
      @if (dbDraft(); as d) {
        <form class="ac__form" (ngSubmit)="saveDatabase(false)" autocomplete="off">
          <div class="ac__form-title">{{ d.originalAlias ? 'Editar ' + d.originalAlias : 'Novo banco' }}</div>
          <div class="ac__grid">
            <label class="ac__field">Nome curto (alias)
              <input name="alias" [(ngModel)]="d.alias" (ngModelChange)="aliasChanged()" list="ac-db-aliases" placeholder="prod, prod3…" required>
              <datalist id="ac-db-aliases">
                @for (k of known().databases; track k.alias) { <option [value]="k.alias">{{ k.label }}</option> }
              </datalist>
            </label>
            <label class="ac__field ac__field--wide">Host (mais de um: separe por vírgula)
              <input name="hosts" [(ngModel)]="d.hosts" placeholder="servidor.xxxx.rds.amazonaws.com">
            </label>
            <label class="ac__field">Usuário
              <input name="user" [(ngModel)]="d.user" autocomplete="off">
            </label>
            <label class="ac__field">Senha
              <input name="password" type="password" [(ngModel)]="d.password" autocomplete="new-password"
                     [placeholder]="d.originalAlias ? 'vazio = mantém a atual' : 'obrigatória'">
            </label>
          </div>
          <p class="ac__note">Use a credencial de leitura recebida pelo canal oficial (gestor/infra, cofre de senhas). Nunca cole senha no chat do Claude, no Teams ou num comentário.</p>
          @if (dbDraftError(); as err) { <div class="ac__error">{{ err }}</div> }
          <div class="ac__row ac__row--end">
            <button mat-button type="button" (click)="cancelDatabase()">Cancelar</button>
            <button mat-stroked-button type="submit" [disabled]="busy() || !!dbDraftError()">Salvar</button>
            <button mat-flat-button color="primary" type="button" (click)="saveDatabase(true)" [disabled]="busy() || !!dbDraftError()">
              @if (busy()) { <mat-spinner diameter="14"></mat-spinner> } Salvar e testar
            </button>
          </div>
        </form>
      }
    </ng-template>

    <ng-template #envForm>
      @if (envDraft(); as d) {
        <form class="ac__form" (ngSubmit)="saveEnvironment(false)" autocomplete="off">
          <div class="ac__form-title">{{ d.originalEnv ? 'Editar ' + d.originalUser + ' em ' + d.originalEnv : 'Novo ambiente' }}</div>
          <div class="ac__grid">
            <label class="ac__field">Ambiente
              <select name="envChoice" [ngModel]="envChoice()" (ngModelChange)="chooseEnvironment($event)">
                @for (k of known().environments; track k.key) {
                  <option [value]="k.key">{{ k.label }} · {{ hostOf(k.url) }}{{ k.readOnly ? ' · somente leitura' : '' }}</option>
                }
                <option [value]="otherEnv">Outro (informe a URL)</option>
              </select>
            </label>
            <label class="ac__field ac__field--wide">URL
              <input name="url" [(ngModel)]="d.url" (ngModelChange)="urlChanged()" placeholder="https://cliente.solvacelabs.com/" [readonly]="envChoice() !== otherEnv">
            </label>
            <label class="ac__field ac__field--wide">Usuário (e-mail)
              <input name="user" [(ngModel)]="d.user" list="ac-env-users" placeholder="admin@ewcm.com.br ou admin<planta>@solvacelabs.com" autocomplete="off">
              <datalist id="ac-env-users">
                @for (u of userSuggestions(); track u) { <option [value]="u"></option> }
              </datalist>
            </label>
            <label class="ac__field">Senha
              <input name="password" type="password" [(ngModel)]="d.password" autocomplete="new-password"
                     [placeholder]="d.originalEnv ? 'vazio = mantém a atual' : 'obrigatória'">
            </label>
          </div>
          @if (chosenKnown()?.readOnly) {
            <p class="ac__note">Ambiente somente leitura: a validação e o teste só entram e navegam — nada é gravado no ambiente.</p>
          }
          <p class="ac__note">Use o usuário de teste/admin recebido pelo canal oficial. Nunca cole a senha no chat do Claude, no Teams ou num comentário.</p>
          @if (envDraftError(); as err) { <div class="ac__error">{{ err }}</div> }
          <div class="ac__row ac__row--end">
            <button mat-button type="button" (click)="cancelEnvironment()">Cancelar</button>
            <button mat-stroked-button type="submit" [disabled]="busy() || !!envDraftError()">Salvar</button>
            <button mat-flat-button color="primary" type="button" (click)="saveEnvironment(true)" [disabled]="busy() || !!envDraftError()">
              @if (busy()) { <mat-spinner diameter="14"></mat-spinner> } Salvar e testar
            </button>
          </div>
        </form>
      }
    </ng-template>

    <ng-template #testView let-t let-retry="retry">
      <div [class]="'ac__test ac__test--' + tone(t.result)">
        <mat-icon>{{ tone(t.result) === 'ok' ? 'check_circle' : tone(t.result) === 'bad' ? 'error_outline' : 'warning' }}</mat-icon>
        <div class="ac__test-text">
          <strong>{{ title(t.result) }}</strong> — {{ clean(t.message) }}
          @if (hasFix(t.message)) {
            <!-- 0134: problema conhecido da máquina → o PRMake corrige pelo executor (ex.: componente de banco). -->
            <app-fix-suggestion [message]="t.message" retryLabel="Testar de novo" [compact]="true" (retry)="retry?.()"></app-fix-suggestion>
          } @else if (t.detail) { <pre class="ac__detail">{{ t.detail }}</pre> }
        </div>
      </div>
    </ng-template>
  `,
  styles: [`
    .ac { display: flex; flex-direction: column; max-height: 90vh; color: var(--mat-sys-on-surface); }
    .ac__header { display: flex; align-items: center; gap: 10px; padding: 14px 10px 14px 20px; background: var(--surface-2, var(--lt-323232, #323232));
      border-bottom: 1px solid rgb(var(--ink-rgb) / .06); }
    .ac__lead { color: var(--mat-sys-primary); }
    .ac__titles { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .ac__title { font-weight: 600; font-size: 16px; }
    .ac__sub, .ac__note, .ac__muted { font-size: 12px; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .ac__body { overflow-y: auto; padding: 8px 20px 20px; font-size: 13px; }
    .ac__state { padding: 28px 0; display: flex; gap: 10px; align-items: center; justify-content: center;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .ac__box { margin: 12px 0; padding: 12px 14px; border-radius: 10px; border: 1px dashed rgb(var(--ink-rgb) / .15); line-height: 1.45; }
    .ac__box--warn { border-color: rgba(210,153,34,.5); }
    .ac__box--bad { border-color: rgba(248,81,73,.5); }
    .ac__box-title { display: flex; align-items: center; gap: 8px; font-weight: 600; }
    .ac__box ol { margin: 6px 0 6px 18px; padding: 0; }
    .ac__box p { margin: 6px 0; }
    .ac__cmd { display: flex; align-items: center; gap: 6px; padding: 2px 2px 2px 12px; margin: 4px 0; border-radius: 8px; background: rgb(var(--shade-rgb, 0 0 0) / calc(.3 * var(--shade-k, 1))); }
    .ac__cmd code { flex: 1; font-family: 'Courier New', monospace; font-size: 12px; overflow-x: auto; white-space: nowrap; }
    code { font-family: 'Courier New', monospace; font-size: 12px; overflow-wrap: anywhere; }
    .ac__row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 8px; }
    .ac__row--end { justify-content: flex-end; }
    .ac__row mat-spinner, .ac__item-head mat-spinner { display: inline-block; margin-right: 6px; }
    .ac__machine { display: flex; align-items: center; gap: 8px; padding: 10px 0 4px; }
    .ac__machine mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--lt-3fb950, #3fb950); }
    .ac__alert { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; padding: 8px 10px; margin: 6px 0; border-radius: 8px;
      background: rgba(63,185,80,.12); }
    .ac__alert mat-icon { font-size: 18px; width: 18px; height: 18px; flex: none; }
    .ac__alert--warn { background: rgba(210,153,34,.15); }
    .ac__alert--bad { background: rgba(248,81,73,.15); }
    .ac__section { padding: 12px 0; border-bottom: 1px solid rgb(var(--ink-rgb) / .06); }
    .ac__section-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
    .ac__section-title { font-weight: 600; }
    .ac__spacer { flex: 1; }
    .ac__item { padding: 8px 10px 8px 12px; border-radius: 10px; background: rgb(var(--ink-rgb) / .04); margin-bottom: 8px; }
    .ac__item-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
    .ac__item-name { font-weight: 600; }
    .ac__ellipsis { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ac__item-info { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 12px; margin-top: 2px;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 65%, transparent); }
    .ac__item-info span { max-width: 100%; overflow-wrap: anywhere; }
    .ac__chip { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; padding: 2px 9px 2px 6px; border-radius: 999px; }
    .ac__chip mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .ac__chip--ok { color: var(--lt-3fb950, #3fb950); background: rgba(63,185,80,.15); }
    .ac__chip--warn { color: var(--lt-d29922, #d29922); background: rgba(210,153,34,.15); }
    .ac__chip--info { color: var(--lt-79c0ff, #79c0ff); background: rgba(56,139,253,.15); padding: 2px 9px; }
    .ac__danger { color: var(--lt-ff8a8e, #ff8a8e); }
    .ac__empty { padding: 6px 0; color: color-mix(in srgb, var(--mat-sys-on-surface) 60%, transparent); }
    .ac__form { margin: 8px 0; padding: 10px 12px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--mat-sys-primary) 45%, transparent); }
    .ac__form-title { font-weight: 600; margin-bottom: 6px; }
    .ac__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
    .ac__field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; min-width: 0; }
    .ac__field--wide { grid-column: span 2; }
    @media (max-width: 560px) { .ac__field--wide { grid-column: auto; } }
    .ac__field input, .ac__field select { padding: 6px 8px; border-radius: 6px; border: 1px solid rgb(var(--ink-rgb) / .14); min-width: 0;
      background: var(--surface-input, var(--lt-1f1f1f, #1f1f1f)); color: var(--mat-sys-on-surface); font-size: 13px; }
    .ac__field input[readonly] { opacity: .75; }
    .ac__error { color: var(--lt-f0716a, #f0716a); font-size: 12px; margin-top: 6px; }
    .ac__test { display: flex; gap: 8px; align-items: flex-start; margin-top: 6px; padding: 6px 8px; border-radius: 8px; font-size: 12.5px; }
    .ac__test mat-icon { font-size: 18px; width: 18px; height: 18px; flex: none; }
    .ac__test--ok { background: rgba(63,185,80,.12); } .ac__test--ok mat-icon { color: var(--lt-3fb950, #3fb950); }
    .ac__test--warn { background: rgba(210,153,34,.15); } .ac__test--warn mat-icon { color: var(--lt-d29922, #d29922); }
    .ac__test--bad { background: rgba(248,81,73,.15); } .ac__test--bad mat-icon { color: var(--lt-f0716a, #f0716a); }
    .ac__test-text { min-width: 0; }
    .ac__detail { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11px; opacity: .8; font-family: 'Courier New', monospace; }
    .ac__foot { display: flex; gap: 8px; align-items: flex-start; margin-top: 12px; line-height: 1.45; }
    .ac__foot mat-icon { font-size: 18px; width: 18px; height: 18px; flex: none; color: var(--lt-3fb950, #3fb950); }
  `],
})
export class AccessesDialogComponent implements OnInit {
  private ref = inject<MatDialogRef<AccessesDialogComponent>>(MatDialogRef);
  private service = inject(AccessesService);
  private local = inject(LocalExecutorService);
  private clipboard = inject(CliipboardService);

  readonly dbCommand = DB_TERMINAL_COMMAND;
  readonly envCommand = ENV_TERMINAL_COMMAND;
  readonly otherEnv = OTHER_ENV;
  readonly hostOf = hostOf;
  readonly tone = testTone;
  readonly title = testTitle;

  readonly phase = signal<Phase>('searching');
  readonly hello = signal<LocalHello | null>(null);
  readonly error = signal('');
  readonly list = signal<AccessesList | null>(null);
  readonly known = signal<KnownAccesses>(EMPTY_KNOWN);
  readonly busy = signal(false);
  readonly message = signal<{ text: string; error: boolean } | null>(null);
  readonly dbDraft = signal<DatabaseDraft | null>(null);
  readonly envDraft = signal<EnvironmentDraft | null>(null);
  readonly envChoice = signal<string>(OTHER_ENV);
  private readonly tests = signal<Record<string, AccessTest | 'running'>>({});

  readonly dbFileOk = computed(() => this.list()?.databases?.valid !== false);
  readonly envFileOk = computed(() => this.list()?.environments?.valid !== false);
  readonly chosenKnown = computed<KnownEnvironment | null>(() => this.known().environments.find(k => k.key === this.envChoice()) ?? null);
  readonly userSuggestions = computed(() => suggestedUsers(this.chosenKnown(), this.known().plantAdminPattern));

  /** Validação a cada ciclo (o ngModel muda o objeto do rascunho, não o signal). */
  dbDraftError(): string | null {
    const d = this.dbDraft();
    return d ? databaseDraftError(d) : null;
  }

  envDraftError(): string | null {
    const d = this.envDraft();
    return d ? environmentDraftError(d) : null;
  }

  ngOnInit(): void {
    void this.loadKnown();
    void this.start();
  }

  close(): void {
    this.ref.close();
  }

  /** Acha o executor desta máquina e carrega a lista (sem senha). */
  async start(): Promise<void> {
    this.phase.set('searching');
    this.message.set(null);
    const { hello, reason } = await this.local.hello();
    this.hello.set(hello);
    if (!hello) return void this.phase.set(reason === 'denied' ? 'denied' : 'missing');
    if (!hello.features.includes(CREDENTIALS_PURPOSE)) return void this.phase.set('old');
    await this.reload(true);
  }

  async reload(first = false): Promise<void> {
    if (!first) this.busy.set(true);
    try {
      this.list.set(await this.service.list());
      this.phase.set('ready');
    } catch (e) {
      if (first || this.phase() !== 'ready') {
        this.error.set(this.localError(e));
        this.phase.set('error');
      } else {
        this.message.set({ text: this.localError(e), error: true });
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async loadKnown(): Promise<void> {
    try {
      this.known.set(await this.service.known());
    } catch {
      this.known.set(EMPTY_KNOWN); // servidor sem a 0109: só valores livres
    }
  }

  // ── bancos ──────────────────────────────────────────────────────────────────────────────────────

  dbLabel(alias: string): string | null {
    return this.known().databases.find(k => k.alias.toLowerCase() === alias.toLowerCase())?.label ?? null;
  }

  newDatabase(): void {
    this.envDraft.set(null);
    this.message.set(null);
    this.dbDraft.set({ originalAlias: null, alias: '', hosts: '', user: '', password: '' });
  }

  editDatabase(d: DatabaseAccess): void {
    this.envDraft.set(null);
    this.message.set(null);
    this.dbDraft.set({ originalAlias: d.alias, alias: d.alias, hosts: d.hosts.join(', '), user: d.user ?? '', password: '' });
  }

  cancelDatabase(): void {
    this.dbDraft.set(null);
  }

  /** Alias conhecido com host na configuração: preenche o host (se a pessoa ainda não digitou). */
  aliasChanged(): void {
    const d = this.dbDraft();
    if (!d || d.hosts.trim()) return;
    const k = this.known().databases.find(x => x.alias.toLowerCase() === d.alias.trim().toLowerCase());
    if (k?.hosts.length) d.hosts = k.hosts.join(', ');
  }

  async saveDatabase(andTest: boolean): Promise<void> {
    const d = this.dbDraft();
    if (!d || databaseDraftError(d)) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      await this.service.saveDatabase(d);
      const alias = d.alias.trim();
      d.password = '';
      this.dbDraft.set(null);
      this.message.set({ text: `Acesso ao banco ${alias} gravado nesta máquina.`, error: false });
      await this.reload();
      if (andTest) await this.testDatabase({ alias, hosts: [], user: null, hasPassword: true });
    } catch (e) {
      this.message.set({ text: this.localError(e), error: true });
    } finally {
      this.busy.set(false);
    }
  }

  async removeDatabase(d: DatabaseAccess): Promise<void> {
    if (!confirm(`Remover o acesso ao banco ${d.alias} desta máquina? (a senha é apagada daqui; o Claude deixa de ler esse banco nesta máquina)`)) return;
    await this.mutate(() => this.service.removeDatabase(d.alias), `Acesso ao banco ${d.alias} removido desta máquina.`);
  }

  /** 0134: texto sem o código de correção; o código vira os botões da correção sugerida. */
  clean(message: string | null | undefined): string { return stripFix(message ?? ''); }
  hasFix(message: string | null | undefined): boolean { return !!parseFix(message ?? '').code; }
  retryDb(d: DatabaseAccess): () => void { return () => void this.testDatabase(d); }
  retryEnv(e: EnvironmentAccess): () => void { return () => void this.testEnvironment(e); }

  async testDatabase(d: DatabaseAccess): Promise<void> {
    await this.runTest(`db:${d.alias}`, () => this.service.testDatabase(d.alias));
  }

  // ── ambientes ───────────────────────────────────────────────────────────────────────────────────

  envKnown(e: EnvironmentAccess): KnownEnvironment | null {
    return knownEnvironment(this.known().environments, e.env, e.url);
  }

  envLabel(e: EnvironmentAccess): string {
    const k = this.envKnown(e);
    return k ? `${k.label} (${e.env})` : e.env;
  }

  envTestKey(e: EnvironmentAccess): string {
    return `env:${e.env}|${e.user}`;
  }

  newEnvironment(): void {
    this.dbDraft.set(null);
    this.message.set(null);
    const first = this.known().environments[0] ?? null;
    this.envChoice.set(first ? first.key : OTHER_ENV);
    this.envDraft.set({ originalEnv: null, originalUser: null, env: first?.key ?? '', url: first?.url ?? '', user: first?.user ?? '', password: '' });
  }

  editEnvironment(e: EnvironmentAccess): void {
    this.dbDraft.set(null);
    this.message.set(null);
    const k = this.envKnown(e);
    this.envChoice.set(k && k.key === e.env ? k.key : OTHER_ENV);
    this.envDraft.set({ originalEnv: e.env, originalUser: e.user, env: e.env, url: e.url ?? k?.url ?? '', user: e.user ?? '', password: '' });
  }

  cancelEnvironment(): void {
    this.envDraft.set(null);
  }

  chooseEnvironment(key: string): void {
    this.envChoice.set(key);
    const d = this.envDraft();
    if (!d) return;
    const k = this.known().environments.find(x => x.key === key);
    if (k) {
      d.env = k.key;
      d.url = k.url;
      if (!d.user.trim() && k.user) d.user = k.user;
    } else {
      d.env = '';
    }
  }

  urlChanged(): void {
    const d = this.envDraft();
    if (d && this.envChoice() === OTHER_ENV && !d.originalEnv) d.env = '';
  }

  async saveEnvironment(andTest: boolean): Promise<void> {
    const d = this.envDraft();
    if (!d || environmentDraftError(d)) return;
    this.busy.set(true);
    this.message.set(null);
    try {
      await this.service.saveEnvironment(d);
      const env = d.env.trim() || keyFromUrl(d.url) || '';
      const user = d.user.trim().toLowerCase();
      d.password = '';
      this.envDraft.set(null);
      this.message.set({ text: `Senha de ${user} em ${env} gravada nesta máquina.`, error: false });
      await this.reload();
      if (andTest) await this.testEnvironment({ env, user, url: d.url, hasPassword: true, savedAt: null });
    } catch (e) {
      this.message.set({ text: this.localError(e), error: true });
    } finally {
      this.busy.set(false);
    }
  }

  async removeEnvironment(e: EnvironmentAccess): Promise<void> {
    if (!confirm(`Remover a senha de ${e.user} em ${e.env} desta máquina?`)) return;
    await this.mutate(() => this.service.removeEnvironment(e.env, e.user ?? ''), `Senha de ${e.user} em ${e.env} removida desta máquina.`);
  }

  async testEnvironment(e: EnvironmentAccess): Promise<void> {
    await this.runTest(this.envTestKey(e), () => this.service.testEnvironment(e.env, e.user ?? ''));
  }

  // ── comum ───────────────────────────────────────────────────────────────────────────────────────

  isTesting(key: string): boolean {
    return this.tests()[key] === 'running';
  }

  testOf(key: string): AccessTest | null {
    const t = this.tests()[key];
    return t && t !== 'running' ? t : null;
  }

  fileProblem(info: AccessesList['databases'] | AccessesList['environments'] | undefined): string | null {
    if (!info) return null;
    if (info.valid === false) return `${info.error ?? 'O arquivo não é um JSON válido.'} Os acessos dele não aparecem e nada é gravado até corrigir.`;
    return permissionWarning(info);
  }

  copy(text: string): void {
    this.clipboard.copyFullDescriptionToClipboard(text);
  }

  private async runTest(key: string, run: () => Promise<AccessTest>): Promise<void> {
    this.tests.update(t => ({ ...t, [key]: 'running' }));
    try {
      const result = await run();
      this.tests.update(t => ({ ...t, [key]: result }));
    } catch (e) {
      this.tests.update(t => ({ ...t, [key]: { ok: false, result: 'error', message: this.localError(e) } }));
    }
  }

  private async mutate(action: () => Promise<unknown>, success: string): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      await action();
      this.message.set({ text: success, error: false });
      await this.reload();
    } catch (e) {
      this.message.set({ text: this.localError(e), error: true });
    } finally {
      this.busy.set(false);
    }
  }

  private localError(e: unknown): string {
    if (e instanceof LocalExecutorError) return e.status === 0 ? 'O executor desta máquina não respondeu (desligado ou reiniciando?).' : e.message;
    return (e as any)?.error?.error ?? 'Não foi possível falar com o executor desta máquina.';
  }
}
