import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { registerClaudeIcon } from '../../helpers/claude-icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { AccessKeysService } from '../../services/access-keys.service';
import { GlobalService } from '../../services/global.service';
import { RoleService } from '../../services/role.service';
import { StorageService } from '../../services/storage.service';
import { keyIdOf } from '../../services/session/session-key.logic';
import { ConfirmDialogComponent } from '../confirmDialog/confirmDialog.component';
import {
  AccessKeyDto,
  AccessKeyOptions,
  KeyDraft,
  LegacyUsage,
  SecuritySettings,
  StatusFilter,
  dayKey,
  dayLabel,
  expiresSoon,
  filterKeys,
  keyDraftError,
  keyStatus,
  kindInfo,
  lastUseWhere,
  originLabel,
  scopeLabel,
  settingsError,
  toggleScope,
} from './access-keys.logic';

type Tab = 'mine' | 'all' | 'legacy' | 'security';

/**
 * 0130 — Minhas chaves (no lugar de "Minha API Key"): as chaves de acesso da pessoa (navegador, máquinas, Claude Code,
 * criadas por ela), com validade, permissões e último uso; criar (nome → permissões → validade → mostra uma vez) e
 * revogar. Admin: todas as chaves, chaves antigas em uso e as configurações de segurança (data de corte das antigas).
 */
@Component({
  selector: 'app-access-keys-dialog',
  standalone: true,
  imports: [DatePipe, FormsModule, MatDialogModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  template: `
    <div class="ak">
      <header class="ak__head">
        <span class="ds-tile ds-tile--sm" data-tone="amber"><mat-icon>vpn_key</mat-icon></span>
        <div class="ak__titles">
          <h2 class="ak__title">Minhas chaves</h2>
          <span class="ak__sub">Acessos ao PRMake deste navegador, das suas máquinas e do Claude Code. Cada chave tem validade e pode ser revogada.</span>
        </div>
        <button class="ds-iconbtn" (click)="close()" aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      @if (isAdmin) {
        <nav class="ds-seg ak__tabs" role="tablist">
          <button class="ds-seg__tab" [class.on]="tab() === 'mine'" (click)="setTab('mine')"><mat-icon>person</mat-icon> Minhas chaves</button>
          <button class="ds-seg__tab" [class.on]="tab() === 'all'" (click)="setTab('all')"><mat-icon>groups</mat-icon> Todas as chaves</button>
          <button class="ds-seg__tab" [class.on]="tab() === 'legacy'" (click)="setTab('legacy')"><mat-icon>history</mat-icon> Chaves antigas em uso</button>
          <button class="ds-seg__tab" [class.on]="tab() === 'security'" (click)="setTab('security')"><mat-icon>shield</mat-icon> Segurança</button>
        </nav>
      }

      <div class="ak__body">
        @switch (tab()) {
          @case ('mine') {
            @if (creating()) {
              <section class="ds-card ak__create">
                @if (created(); as c) {
                  <div class="ak__step-title"><mat-icon>check_circle</mat-icon> Chave criada</div>
                  <p class="ak__warn"><mat-icon>warning</mat-icon> Copie agora: esta chave não aparece de novo. Se perder, revogue e crie outra.</p>
                  <div class="ak__token">
                    <code>{{ c.token }}</code>
                    <button class="ds-btn ds-btn--sm" (click)="copy(c.token)"><mat-icon>content_copy</mat-icon> Copiar</button>
                  </div>
                  <p class="ak__muted">Vale até {{ c.key.expiresAt | date:'dd/MM/yyyy HH:mm' }}.</p>
                  <div class="ak__actions"><button class="ds-btn ds-btn--primary" (click)="finishCreate()">Concluir</button></div>
                } @else {
                  <ol class="ak__steps">
                    <li [class.on]="step() === 1" [class.done]="step() > 1">Nome</li>
                    <li [class.on]="step() === 2" [class.done]="step() > 2">Permissões</li>
                    <li [class.on]="step() === 3">Validade</li>
                  </ol>
                  @switch (step()) {
                    @case (1) {
                      <label class="ak__label" for="ak-name">Onde a chave vai ser usada?</label>
                      <input id="ak-name" class="ak__input" maxlength="80" [(ngModel)]="draftName" placeholder="Ex.: Script de relatório no meu notebook" (keyup.enter)="next()">
                    }
                    @case (2) {
                      <p class="ak__label">O que a chave pode fazer? Nunca passa do que o seu papel permite.</p>
                      @if (!options()) { <mat-spinner diameter="22"></mat-spinner> }
                      <div class="ak__scopes">
                        @for (o of options()?.scopes ?? []; track o.id) {
                          <button class="ds-card ak__scope" [class.on]="draftScopes().includes(o.id)" (click)="toggle(o.id)" type="button">
                            <mat-icon>{{ draftScopes().includes(o.id) ? 'check_box' : 'check_box_outline_blank' }}</mat-icon>
                            <span><strong>{{ o.label }}</strong><small>{{ o.description }}</small></span>
                          </button>
                        }
                      </div>
                      @if (draftScopes().includes('full')) {
                        <p class="ak__warn"><mat-icon>warning</mat-icon> Com "Tudo", quem tiver a chave faz no PRMake tudo o que você faz. Prefira a permissão mínima.</p>
                      }
                    }
                    @case (3) {
                      <p class="ak__label">Por quanto tempo a chave vale?</p>
                      <div class="ak__days">
                        @for (d of options()?.dayOptions ?? []; track d) {
                          <button class="ds-chip" [attr.data-tone]="draftDays() === d ? 'accent' : 'gray'" (click)="draftDays.set(d)" type="button">{{ dayLabel(d) }}</button>
                        }
                      </div>
                      <p class="ak__muted">Você recebe um aviso perto do vencimento. Para continuar depois disso, crie outra.</p>
                    }
                  }
                  @if (draftError()) { <p class="ak__error">{{ draftError() }}</p> }
                  <div class="ak__actions">
                    <button class="ds-btn ds-btn--ghost" (click)="cancelCreate()">Cancelar</button>
                    @if (step() > 1) { <button class="ds-btn" (click)="back()">Voltar</button> }
                    @if (step() < 3) {
                      <button class="ds-btn ds-btn--primary" (click)="next()">Continuar</button>
                    } @else {
                      <button class="ds-btn ds-btn--primary" (click)="create()" [disabled]="busy()">
                        @if (busy()) { <mat-spinner diameter="16"></mat-spinner> } Criar chave
                      </button>
                    }
                  </div>
                }
              </section>
            } @else {
              <div class="ak__toolbar">
                <div class="ds-seg">
                  @for (f of filters; track f.id) {
                    <button class="ds-seg__tab" [class.on]="filter() === f.id" (click)="filter.set(f.id)">{{ f.label }}</button>
                  }
                </div>
                <span class="ak__grow"></span>
                <button class="ds-btn ds-btn--sm" (click)="revokeOthers()" [disabled]="busy() || !otherActive()"
                        matTooltip="Encerra as outras sessões e desconecta as máquinas (menos este navegador)">
                  <mat-icon>block</mat-icon> Revogar todas as outras
                </button>
                <button class="ds-btn ds-btn--primary ds-btn--sm" (click)="startCreate()"><mat-icon>add</mat-icon> Criar chave</button>
              </div>
              @if (loading()) {
                <div class="ak__center"><mat-spinner diameter="28"></mat-spinner></div>
              } @else if (loadError()) {
                <p class="ak__error">{{ loadError() }}</p>
              } @else {
                <div class="ak__list">
                  @for (k of visible(); track k.id) {
                    <article class="ds-card ak__key" [class.off]="statusOf(k) !== 'active'">
                      <span class="ds-tile ds-tile--sm" [attr.data-tone]="kind(k).tone">@if (kind(k).svgIcon; as svg) { <mat-icon [svgIcon]="svg"></mat-icon> } @else { <mat-icon>{{ kind(k).icon }}</mat-icon> }</span>
                      <div class="ak__key-main">
                        <div class="ak__key-title">
                          <strong>{{ k.name || kind(k).label }}</strong>
                          @if (k.id === currentId) { <span class="ds-chip ds-chip--sm" data-tone="blue">Este navegador</span> }
                          <span class="ds-chip ds-chip--sm" [attr.data-tone]="statusTone(k)">{{ statusLabel(k) }}</span>
                        </div>
                        <div class="ak__meta">
                          <span>{{ kind(k).label }}@if (k.machine) { · {{ k.machine }} }</span>
                          @for (s of k.scopes; track s) { <span class="ds-chip ds-chip--sm" data-tone="gray">{{ scope(s) }}</span> }
                        </div>
                        <div class="ak__meta ak__muted">
                          <span>Criada em {{ k.createdAt | date:'dd/MM/yyyy' }}</span>
                          @if (k.revokedAt) {
                            <span>Revogada em {{ k.revokedAt | date:'dd/MM/yyyy HH:mm' }}@if (k.revokedBy) { por {{ k.revokedBy }} }</span>
                          } @else if (k.expiresAt) {
                            <span [class.ak__soon]="soon(k)">@if (soon(k)) { <mat-icon>schedule</mat-icon> }{{ statusOf(k) === 'expired' ? 'Venceu' : 'Vence' }} em {{ k.expiresAt | date:'dd/MM/yyyy HH:mm' }}</span>
                          }
                          <span>Último uso: @if (k.lastUsedAt) { {{ k.lastUsedAt | date:'dd/MM HH:mm' }}@if (where(k)) { · {{ where(k) }} } } @else { nunca }</span>
                        </div>
                      </div>
                      @if (statusOf(k) === 'active' && k.id !== currentId) {
                        <button class="ds-btn ds-btn--sm" (click)="revoke(k)" [disabled]="busy()"><mat-icon>block</mat-icon> Revogar</button>
                      }
                    </article>
                  } @empty {
                    <p class="ak__muted ak__center">Nenhuma chave aqui.</p>
                  }
                </div>
              }
            }
          }

          @case ('all') {
            <div class="ak__toolbar">
              <input class="ak__input ak__search" [(ngModel)]="adminSearch" placeholder="Buscar por pessoa ou nome da chave" (keyup.enter)="loadAll(1)">
              <select class="ak__input ak__select" [(ngModel)]="adminKind" (ngModelChange)="loadAll(1)">
                <option value="">Todos os tipos</option>
                @for (t of kindsForFilter; track t) { <option [value]="t">{{ kindLabel(t) }}</option> }
              </select>
              <select class="ak__input ak__select" [(ngModel)]="adminStatus" (ngModelChange)="loadAll(1)">
                @for (f of filters; track f.id) { <option [value]="f.id">{{ f.label }}</option> }
              </select>
              <button class="ds-btn ds-btn--sm" (click)="loadAll(1)"><mat-icon>search</mat-icon> Buscar</button>
            </div>
            @if (allLoading()) {
              <div class="ak__center"><mat-spinner diameter="28"></mat-spinner></div>
            } @else {
              <div class="ak__list">
                @for (k of allItems(); track k.id) {
                  <article class="ds-card ak__key" [class.off]="statusOf(k) !== 'active'">
                    <span class="ds-tile ds-tile--sm" [attr.data-tone]="kind(k).tone">@if (kind(k).svgIcon; as svg) { <mat-icon [svgIcon]="svg"></mat-icon> } @else { <mat-icon>{{ kind(k).icon }}</mat-icon> }</span>
                    <div class="ak__key-main">
                      <div class="ak__key-title">
                        <strong>{{ k.fullName || k.userName }}</strong>
                        <span class="ak__muted">{{ k.name || kind(k).label }}</span>
                        <span class="ds-chip ds-chip--sm" [attr.data-tone]="statusTone(k)">{{ statusLabel(k) }}</span>
                      </div>
                      <div class="ak__meta ak__muted">
                        <span>{{ kind(k).label }}@if (k.machine) { · {{ k.machine }} }</span>
                        <span>Criada em {{ k.createdAt | date:'dd/MM/yyyy' }}</span>
                        @if (k.expiresAt) { <span>Vence em {{ k.expiresAt | date:'dd/MM/yyyy' }}</span> }
                        <span>Último uso: @if (k.lastUsedAt) { {{ k.lastUsedAt | date:'dd/MM HH:mm' }} } @else { nunca }</span>
                      </div>
                    </div>
                    @if (statusOf(k) === 'active') {
                      <button class="ds-btn ds-btn--sm" (click)="revoke(k, true)" [disabled]="busy()"><mat-icon>block</mat-icon> Revogar</button>
                    }
                  </article>
                } @empty {
                  <p class="ak__muted ak__center">Nenhuma chave encontrada.</p>
                }
              </div>
              @if (allTotal() > pageSize) {
                <div class="ak__pager">
                  <button class="ds-btn ds-btn--sm" [disabled]="allPage() <= 1" (click)="loadAll(allPage() - 1)"><mat-icon>chevron_left</mat-icon></button>
                  <span>Página {{ allPage() }} de {{ allPages() }} · {{ allTotal() }} chaves</span>
                  <button class="ds-btn ds-btn--sm" [disabled]="allPage() >= allPages()" (click)="loadAll(allPage() + 1)"><mat-icon>chevron_right</mat-icon></button>
                </div>
              }
            }
          }

          @case ('legacy') {
            <p class="ak__muted">Quem ainda usa chave antiga (sem validade) nos últimos 14 dias. Quando esta lista ficar vazia, dá para
              marcar a data de corte em <strong>Segurança</strong> sem atrapalhar ninguém.</p>
            @if (legacyLoading()) {
              <div class="ak__center"><mat-spinner diameter="28"></mat-spinner></div>
            } @else {
              <div class="ak__list">
                @for (u of legacy(); track $index) {
                  <article class="ds-card ak__key">
                    <span class="ds-tile ds-tile--sm" data-tone="orange"><mat-icon>history</mat-icon></span>
                    <div class="ak__key-main">
                      <div class="ak__key-title">
                        <strong>{{ u.fullName || u.userName }}</strong>
                        <span class="ds-chip ds-chip--sm" data-tone="gray">{{ legacyKind(u.kind) }}</span>
                        <span class="ds-chip ds-chip--sm" data-tone="gray">{{ origin(u.origin) }}</span>
                      </div>
                      <div class="ak__meta ak__muted">
                        <span>Último uso {{ u.lastSeenAt | date:'dd/MM HH:mm' }}</span>
                        <span>{{ u.count }} {{ u.count === 1 ? 'vez' : 'vezes' }}</span>
                        @if (u.lastIp) { <span>{{ u.lastIp }}</span> }
                        @if (u.userAgent) { <span class="ak__ua" [matTooltip]="u.userAgent">{{ u.userAgent }}</span> }
                      </div>
                    </div>
                  </article>
                } @empty {
                  <p class="ak__muted ak__center"><mat-icon>check_circle</mat-icon> Ninguém usou chave antiga nos últimos 14 dias.</p>
                }
              </div>
            }
          }

          @case ('security') {
            @if (settings(); as s) {
              <section class="ds-card ak__form">
                <h3>Data de corte das chaves antigas</h3>
                <p class="ak__muted">Depois desta data, as chaves antigas (as que nunca vencem) deixam de funcionar. Quem ainda usar uma
                  precisa entrar de novo no PRMake (no navegador) ou atualizar a máquina. Confira antes a aba
                  <strong>Chaves antigas em uso</strong>. Deixe em branco para não cortar.</p>
                <input class="ak__input" type="date" [ngModel]="legacyDate()" (ngModelChange)="legacyDate.set($event)">

                <h3>Validades</h3>
                <div class="ak__grid">
                  <label>Sessão do navegador (horas)<input class="ak__input" type="number" min="1" [(ngModel)]="s.sessionKeyHours"></label>
                  <label>Chave criada pela pessoa — padrão (dias)<input class="ak__input" type="number" min="1" [(ngModel)]="s.personalKeyDefaultDays"></label>
                  <label>Chave criada pela pessoa — máximo (dias)<input class="ak__input" type="number" min="1" [(ngModel)]="s.personalKeyMaxDays"></label>
                  <label>Máquina / executor (dias)<input class="ak__input" type="number" min="1" [(ngModel)]="s.executorKeyDays"></label>
                  <label>Execução de um pedido — máximo (horas)<input class="ak__input" type="number" min="1" [(ngModel)]="s.jobKeyMaxHours"></label>
                </div>
                @if (settingsMsg()) { <p class="ak__error">{{ settingsMsg() }}</p> }
                <div class="ak__actions">
                  <button class="ds-btn ds-btn--primary" (click)="saveSettings(s)" [disabled]="busy()">
                    @if (busy()) { <mat-spinner diameter="16"></mat-spinner> } Salvar
                  </button>
                </div>
              </section>
            } @else {
              <div class="ak__center"><mat-spinner diameter="28"></mat-spinner></div>
            }
          }
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .ak { display: flex; flex-direction: column; max-height: 92vh; color: var(--ds-text-1); font-family: var(--ds-font); }
    .ak__head { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; padding: 16px 18px 10px; }
    .ak__titles { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .ak__title { margin: 0; font-size: var(--ds-fs-lg); font-weight: 750; }
    .ak__sub, .ak__muted { color: var(--ds-text-3); font-size: var(--ds-fs-sm); }
    /* Cabeçalho e abas não encolhem com a lista longa: só o corpo rola. */
    .ak__tabs { flex: 0 0 auto; margin: 0 18px 6px; }
    .ak__body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 8px 18px 18px; display: flex; flex-direction: column; gap: 10px; }
    .ak__toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .ak__grow { flex: 1; }
    .ak__list { display: flex; flex-direction: column; gap: 8px; }
    .ak__key { display: flex; align-items: center; gap: 12px; padding: 12px 14px; }
    .ak__key.off { opacity: .66; }
    .ak__key-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
    .ak__key-title { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .ak__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 12.5px; color: var(--ds-text-2); }
    .ak__soon { color: var(--ds-amber); display: inline-flex; align-items: center; gap: 3px; }
    .ak__soon mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .ak__ua { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ak__center { display: flex; justify-content: center; align-items: center; gap: 6px; padding: 20px 0; }
    .ak__error { color: var(--ds-red); font-size: var(--ds-fs-sm); margin: 4px 0; }
    .ak__warn { display: flex; gap: 8px; align-items: flex-start; font-size: var(--ds-fs-sm); color: var(--ds-text-1);
      padding: 8px 10px; border-radius: var(--ds-r-sm); background: color-mix(in srgb, var(--ds-amber) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--ds-amber) 35%, transparent); margin: 6px 0; }
    .ak__warn mat-icon { color: var(--ds-amber); flex: none; font-size: 19px; width: 19px; height: 19px; }
    .ak__create, .ak__form { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
    .ak__form h3 { margin: 6px 0 0; font-size: var(--ds-fs-md); }
    .ak__steps { display: flex; gap: 8px; list-style: none; margin: 0; padding: 0; counter-reset: s; }
    .ak__steps li { counter-increment: s; font-size: 12.5px; color: var(--ds-text-3); display: flex; align-items: center; gap: 6px; }
    .ak__steps li::before { content: counter(s); display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%;
      background: rgb(var(--ink-rgb) / .08); font-weight: 700; font-size: 11px; }
    .ak__steps li.on { color: var(--ds-text-1); font-weight: 650; }
    .ak__steps li.on::before { background: var(--ds-accent-strong); color: var(--ds-accent-ink); }
    .ak__steps li.done::before { background: color-mix(in srgb, var(--ds-green) 40%, transparent); }
    .ak__step-title { display: flex; align-items: center; gap: 8px; font-weight: 700; }
    .ak__step-title mat-icon { color: var(--ds-green); }
    .ak__label { font-size: var(--ds-fs-sm); color: var(--ds-text-2); margin: 0; }
    .ak__input { height: 36px; padding: 0 10px; border-radius: var(--ds-r-sm); border: 1px solid var(--ds-border-2);
      background: var(--ds-surface-input); color: var(--ds-text-1); font: inherit; font-size: var(--ds-fs-sm); }
    .ak__search { flex: 1; min-width: 200px; }
    .ak__select { min-width: 150px; }
    .ak__scopes { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
    .ak__scope { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    .ak__scope.on { border-color: color-mix(in srgb, var(--ds-accent) 60%, transparent); }
    .ak__scope mat-icon { color: var(--ds-accent); flex: none; }
    .ak__scope span { display: flex; flex-direction: column; gap: 3px; }
    .ak__scope small { color: var(--ds-text-3); font-size: 12px; line-height: 1.35; }
    .ak__days { display: flex; flex-wrap: wrap; gap: 8px; }
    .ak__days .ds-chip { cursor: pointer; font: inherit; font-size: 12.5px; }
    .ak__token { display: flex; gap: 8px; align-items: center; padding: 8px 10px; border-radius: var(--ds-r-sm);
      background: var(--ds-surface-input); border: 1px solid var(--ds-border-2); }
    .ak__token code { flex: 1; min-width: 0; overflow-wrap: anywhere; font-family: var(--ds-mono); font-size: 11.5px; max-height: 96px; overflow: auto; }
    .ak__actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
    .ak__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
    .ak__grid label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--ds-text-2); }
    .ak__pager { display: flex; justify-content: center; align-items: center; gap: 10px; font-size: var(--ds-fs-sm); color: var(--ds-text-2); }
    @media (max-width: 600px) { .ak__key { flex-wrap: wrap; } }
  `],
})
export class AccessKeysDialogComponent implements OnInit {
  /** 0131: a marca do Claude nas chaves do Claude Code. */
  private readonly _claudeIcon = registerClaudeIcon(inject(MatIconRegistry), inject(DomSanitizer));
  private readonly api = inject(AccessKeysService);
  private readonly global = inject(GlobalService);
  private readonly dialog = inject(MatDialog);
  private readonly storage = inject(StorageService);
  private readonly ref = inject(MatDialogRef<AccessKeysDialogComponent>);
  readonly isAdmin = inject(RoleService).isAdmin;

  readonly filters: { id: StatusFilter; label: string }[] = [
    { id: 'active', label: 'Ativas' }, { id: 'expired', label: 'Vencidas' }, { id: 'revoked', label: 'Revogadas' }, { id: 'all', label: 'Todas' },
  ];
  readonly kindsForFilter = ['session', 'personal', 'executor', 'claude', 'job'];
  readonly pageSize = 20;

  /** A chave desta sessão (o "Revogar todas as outras" mantém ela). */
  readonly currentId: string | null = (() => {
    try { return keyIdOf(this.storage.getItem('apiKey')); } catch { return null; }
  })();

  readonly tab = signal<Tab>('mine');
  readonly keys = signal<AccessKeyDto[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly filter = signal<StatusFilter>('active');
  readonly busy = signal(false);
  readonly now = signal(Date.now());

  readonly visible = computed(() => filterKeys(this.keys(), this.filter(), this.now()));
  readonly otherActive = computed(() => this.keys().some((k) => k.id !== this.currentId && keyStatus(k, this.now()) === 'active'));

  // Criar chave
  readonly creating = signal(false);
  readonly step = signal(1);
  readonly options = signal<AccessKeyOptions | null>(null);
  draftName = '';
  readonly draftScopes = signal<string[]>([]);
  readonly draftDays = signal<number | null>(null);
  readonly draftError = signal<string | null>(null);
  readonly created = signal<{ token: string; key: AccessKeyDto } | null>(null);

  // Admin
  adminSearch = '';
  adminKind = '';
  adminStatus: StatusFilter = 'active';
  readonly allItems = signal<AccessKeyDto[]>([]);
  readonly allTotal = signal(0);
  readonly allPage = signal(1);
  readonly allLoading = signal(false);
  readonly allPages = computed(() => Math.max(1, Math.ceil(this.allTotal() / this.pageSize)));
  readonly legacy = signal<LegacyUsage[]>([]);
  readonly legacyLoading = signal(false);
  readonly settings = signal<SecuritySettings | null>(null);
  readonly legacyDate = signal<string>('');
  readonly settingsMsg = signal<string | null>(null);

  ngOnInit(): void {
    this.loadMine();
  }

  setTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'all' && !this.allItems().length) this.loadAll(1);
    if (t === 'legacy') this.loadLegacy();
    if (t === 'security' && !this.settings()) this.loadSettings();
  }

  loadMine(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api.mine().subscribe({
      next: (items) => { this.keys.set(items); this.now.set(Date.now()); this.loading.set(false); },
      error: (err) => {
        this.loading.set(false);
        this.loadError.set(err?.status === 404
          ? 'As chaves com validade ainda estão chegando ao PRMake. Tente de novo em alguns minutos.'
          : 'Não foi possível carregar as chaves. Tente de novo.');
      },
    });
  }

  // ---------------------------------------------------------------- exibição
  kind(k: AccessKeyDto) { return kindInfo(k.kind); }
  kindLabel(kind: string) { return kindInfo(kind).label; }
  scope(s: string) { return scopeLabel(s, this.options()?.scopes); }
  dayLabel(days: number) { return dayLabel(days); }
  statusOf(k: AccessKeyDto) { return keyStatus(k, this.now()); }
  soon(k: AccessKeyDto) { return expiresSoon(k, this.now()); }
  where(k: AccessKeyDto) { return lastUseWhere(k); }
  origin(o: string) { return originLabel(o) || 'Outro'; }
  legacyKind(kind: string): string {
    return kind === 'executor' ? 'Máquina (executor)' : kind === 'case' || kind === 'base' ? 'Execução' : 'Chave pessoal';
  }
  statusLabel(k: AccessKeyDto): string {
    return { active: 'Ativa', expired: 'Vencida', revoked: 'Revogada' }[this.statusOf(k)];
  }
  statusTone(k: AccessKeyDto): string {
    const s = this.statusOf(k);
    return s === 'active' ? (this.soon(k) ? 'amber' : 'green') : s === 'expired' ? 'gray' : 'red';
  }

  copy(text: string): void { this.global.copyToClipBoard(text); }
  close(): void { this.ref.close(); }

  // ---------------------------------------------------------------- criar
  startCreate(): void {
    this.creating.set(true);
    this.step.set(1);
    this.draftName = '';
    this.draftScopes.set([]);
    this.draftDays.set(null);
    this.draftError.set(null);
    this.created.set(null);
    if (!this.options()) {
      this.api.options().subscribe({
        next: (o) => { this.options.set(o); if (this.draftDays() === null) this.draftDays.set(o.defaultDays); },
        error: () => this.draftError.set('Não foi possível carregar as permissões. Tente de novo.'),
      });
    } else {
      this.draftDays.set(this.options()!.defaultDays);
    }
  }

  toggle(scope: string): void { this.draftScopes.set(toggleScope(this.draftScopes(), scope)); }

  private draft(): KeyDraft { return { name: this.draftName, scopes: this.draftScopes(), days: this.draftDays() }; }

  next(): void {
    const d = this.draft();
    if (this.step() === 1 && (!d.name.trim() || d.name.trim().length > 80)) { this.draftError.set(keyDraftError(d, null)); return; }
    if (this.step() === 2 && !d.scopes.length) { this.draftError.set('Escolha ao menos uma permissão.'); return; }
    this.draftError.set(null);
    this.step.update((s) => Math.min(3, s + 1));
  }

  back(): void { this.draftError.set(null); this.step.update((s) => Math.max(1, s - 1)); }
  cancelCreate(): void { this.creating.set(false); }

  create(): void {
    const d = this.draft();
    const err = keyDraftError(d, this.options());
    if (err) { this.draftError.set(err); return; }
    this.busy.set(true);
    this.api.create({ name: d.name.trim(), scopes: d.scopes, days: d.days! }).subscribe({
      next: (c) => {
        this.busy.set(false);
        this.created.set(c);
        this.keys.update((list) => [c.key, ...list.filter((k) => k.id !== c.key.id)]);
      },
      error: (e) => {
        this.busy.set(false);
        this.draftError.set(e?.error?.message || 'Não foi possível criar a chave. Tente de novo.');
      },
    });
  }

  finishCreate(): void { this.created.set(null); this.creating.set(false); }

  // ---------------------------------------------------------------- revogar
  async revoke(k: AccessKeyDto, admin = false): Promise<void> {
    const who = admin && (k.fullName || k.userName) ? ` de ${k.fullName || k.userName}` : '';
    const ok = await this.confirm('Revogar a chave?',
      `"${k.name || kindInfo(k.kind).label}"${who} para de funcionar em até 1 minuto. Não dá para desfazer.`, 'Revogar');
    if (!ok) return;
    this.busy.set(true);
    this.api.revoke(k.id).subscribe({
      next: (updated) => {
        this.busy.set(false);
        const merge = (list: AccessKeyDto[]) => list.map((x) => x.id === k.id ? { ...x, ...updated, fullName: x.fullName, userName: x.userName } : x);
        this.keys.update(merge);
        this.allItems.update(merge);
        this.now.set(Date.now());
        this.global.sendAlert('Chave revogada.', 'OK');
      },
      error: () => { this.busy.set(false); this.global.sendAlertError('Não foi possível revogar. Tente de novo.', 'OK'); },
    });
  }

  async revokeOthers(): Promise<void> {
    const ok = await this.confirm('Revogar todas as outras?',
      'Encerra as outras sessões do navegador, desconecta as suas máquinas (o executor precisa ser conectado de novo) e revoga as chaves que você criou. Este navegador continua.',
      'Revogar todas');
    if (!ok) return;
    this.busy.set(true);
    this.api.revokeOthers(this.currentId).subscribe({
      next: (n) => {
        this.busy.set(false);
        this.global.sendAlert(n === 1 ? '1 chave revogada.' : `${n} chaves revogadas.`, 'OK');
        this.loadMine();
      },
      error: () => { this.busy.set(false); this.global.sendAlertError('Não foi possível revogar. Tente de novo.', 'OK'); },
    });
  }

  private confirm(title: string, description: string, labelConfirm: string): Promise<boolean> {
    return firstValueFrom(this.dialog.open(ConfirmDialogComponent, {
      data: { title, description, labelCancel: 'Cancelar', labelConfirm },
    }).afterClosed()).then((ok) => !!ok);
  }

  // ---------------------------------------------------------------- admin
  loadAll(page: number): void {
    this.allLoading.set(true);
    this.allPage.set(page);
    this.api.all({ search: this.adminSearch, kind: this.adminKind, status: this.adminStatus, page, pageSize: this.pageSize }).subscribe({
      next: (r) => { this.allItems.set(r.items); this.allTotal.set(r.total); this.now.set(Date.now()); this.allLoading.set(false); },
      error: () => { this.allLoading.set(false); this.global.sendAlertError('Não foi possível carregar as chaves.', 'OK'); },
    });
  }

  loadLegacy(): void {
    this.legacyLoading.set(true);
    this.api.legacyAll(14).subscribe({
      next: (items) => { this.legacy.set(items); this.legacyLoading.set(false); },
      error: () => { this.legacyLoading.set(false); this.global.sendAlertError('Não foi possível carregar o uso das chaves antigas.', 'OK'); },
    });
  }

  loadSettings(): void {
    this.api.settings().subscribe({
      next: (s) => { this.settings.set({ ...s }); this.legacyDate.set(s.legacyKeysUntil ? dayKey(Date.parse(s.legacyKeysUntil)) : ''); },
      error: () => this.global.sendAlertError('Não foi possível carregar as configurações de segurança.', 'OK'),
    });
  }

  saveSettings(s: SecuritySettings): void {
    const body: SecuritySettings = {
      ...s,
      sessionKeyHours: Number(s.sessionKeyHours),
      personalKeyDefaultDays: Number(s.personalKeyDefaultDays),
      personalKeyMaxDays: Number(s.personalKeyMaxDays),
      executorKeyDays: Number(s.executorKeyDays),
      jobKeyMaxHours: Number(s.jobKeyMaxHours),
      // Data escolhida = vale até o fim desse dia (horário local).
      legacyKeysUntil: this.legacyDate() ? new Date(`${this.legacyDate()}T23:59:59`).toISOString() : null,
    };
    const err = settingsError(body);
    this.settingsMsg.set(err);
    if (err) return;
    this.busy.set(true);
    this.api.saveSettings(body).subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.settings.set({ ...saved });
        this.legacyDate.set(saved.legacyKeysUntil ? dayKey(Date.parse(saved.legacyKeysUntil)) : '');
        this.global.sendAlert('Configurações de segurança salvas.', 'OK');
      },
      error: (e) => { this.busy.set(false); this.settingsMsg.set(e?.error?.message || 'Não foi possível salvar. Tente de novo.'); },
    });
  }
}
