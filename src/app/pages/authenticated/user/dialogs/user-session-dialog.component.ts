import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { UserAvatarComponent } from '../../../../components/user-avatar/user-avatar.component';
import { PresenceBadgeComponent } from '../../../../components/presence-badge/presence-badge.component';
import { PresenceService } from '../../../../services/usage/presence.service';
import { UsageApiService } from '../../../../services/usage/usage-api.service';
import {
  EVENT_KIND_LABEL, EXTERNAL_CHANNEL_HINT, KEY_KIND_LABEL, LOGIN_REASON_LABEL, PRESENCE_LABEL, PresenceEntry, UsageUserDetail,
  channelLabel, formatAgo, formatDateTime, formatDuration, parseApiDate,
} from '../../../../services/usage/usage.model';

export interface UserSessionDialogData {
  user: { externalId: string; fullName?: string; userName?: string; imagemUrlUser?: string | null; email?: string };
  lastSeen?: string | null;
  lastSeenWhat?: string | null;
  /** 0135: "Executor há 5 min" — último uso por fora da tela. */
  lastExternal?: string | null;
}

/**
 * Sessão do usuário (0079): abas abertas ao vivo + últimos logins, sessões e o caminho recente. 0135: duas abas — "Em
 * tela" (uso real na aplicação) e "Por fora" (executor, Claude pelo MCP, skills e scripts, que não contam como acesso).
 */
@Component({
  selector: 'app-user-session-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule, UserAvatarComponent, PresenceBadgeComponent],
  template: `
    <h2 mat-dialog-title class="sd-title">
      <app-user-avatar [name]="data.user.fullName || data.user.userName || ''" [imageUrl]="data.user.imagemUrlUser" [size]="36"></app-user-avatar>
      <span class="sd-title__text">
        <span>{{ data.user.fullName || data.user.userName }}</span>
        <app-presence-badge [presence]="presence()" [lastSeen]="data.lastSeen ?? null" [lastSeenWhat]="data.lastSeenWhat ?? null"></app-presence-badge>
        @if (externalLast(); as ext) { <span class="ext-note"><mat-icon>smart_toy</mat-icon>Por fora: {{ ext }}</span> }
      </span>
    </h2>

    <mat-dialog-content class="sd">
      <div class="seg" role="tablist" aria-label="Onde a pessoa usou">
        <button type="button" role="tab" class="seg__item" [class.on]="view() === 'screen'" [attr.aria-selected]="view() === 'screen'"
                (click)="view.set('screen')">Em tela</button>
        <button type="button" role="tab" class="seg__item" [class.on]="view() === 'external'" [attr.aria-selected]="view() === 'external'"
                (click)="view.set('external')">Por fora @if (externalTotal(); as n) { <span class="seg__count">{{ n }}</span> }</button>
      </div>

      @if (view() === 'external') {
        <p class="muted hint">Uso pelo executor, pelo Claude (MCP), pelas skills ou por scripts com chave pessoal. Não conta como
          online nem como último acesso.</p>
        @if (loading()) {
          <div class="center"><mat-spinner diameter="28"></mat-spinner></div>
        } @else if (error()) {
          <p class="muted">{{ error() }}</p>
        } @else if (detail()?.external; as x) {
          <section>
            <h3>Últimos 30 dias</h3>
            <div class="totals">
              <div><b>{{ x.totals.requests }}</b><span>chamadas</span></div>
              <div><b>{{ x.totals.errors }}</b><span>com erro</span></div>
              <div><b>{{ x.lastAt ? ago(x.lastAt) : '—' }}</b><span>último uso</span></div>
              @for (c of x.channels; track c.channel) {
                <div [matTooltip]="channelHint(c.channel)"><b>{{ c.requests }}</b><span>{{ channel(c.channel) }} · {{ ago(c.lastAt) }}</span></div>
              }
            </div>
          </section>
          <section>
            <h3>Recentes <span class="muted">· por hora e área</span></h3>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Último uso</th><th>Canal</th><th>Área</th><th>Chamadas</th><th>Erros</th><th>Chave</th><th>Cliente</th><th>IP</th></tr></thead>
                <tbody>
                  @for (r of x.recent; track r.id) {
                    <tr>
                      <td [matTooltip]="'Desde ' + dt(r.firstAt)">{{ dt(r.lastAt) }}</td>
                      <td>{{ channel(r.channel) }}</td>
                      <td class="mono" [matTooltip]="r.lastPath || ''">{{ r.area }}</td>
                      <td class="num">{{ r.requests }}</td>
                      <td class="num" [class.bad]="r.errors > 0">{{ r.errors }}</td>
                      <td>{{ keyKind(r.keyKind) }}</td>
                      <td class="ua-cell" [matTooltip]="r.lastUserAgent || ''">{{ r.lastUserAgent || '—' }}</td>
                      <td class="mono">{{ r.lastIp || '—' }}</td>
                    </tr>
                  } @empty { <tr><td colspan="8" class="muted">Nenhum uso por fora nos últimos 30 dias.</td></tr> }
                </tbody>
              </table>
            </div>
          </section>
        } @else {
          <p class="muted">Nenhum uso por fora nos últimos 30 dias.</p>
        }
      } @else {
      <section>
        <h3>Agora <span class="muted">· ao vivo</span></h3>
        @if (!presence()) {
          <p class="muted">Sem abas abertas no momento{{ data.lastSeen ? ' · visto ' + ago(data.lastSeen) + (data.lastSeenWhat ? ' (' + data.lastSeenWhat + ')' : '') : '' }}.</p>
        } @else {
          <div class="tabs">
            @for (e of presence()!.entries; track e.connectionId; let i = $index) {
              <div class="tab">
                <div class="tab__head">
                  <span class="state state--{{ stateOf(e) }}">{{ stateLabel(e) }}</span>
                  <strong>{{ e.screen || 'Tela desconhecida' }}</strong>
                  @if (e.card) { <span class="chip">card {{ e.card }}</span> }
                  <span class="muted ms-auto">aba {{ i + 1 }}</span>
                </div>
                @if (e.busy) { <div class="busy"><mat-icon>autorenew</mat-icon>{{ e.busy }}</div> }
                <dl class="facts">
                  <div><dt>Última interação</dt><dd>{{ ago(e.lastInputAt) }}</dd></div>
                  <div><dt>No estado desde</dt><dd>{{ ago(e.since) }}</dd></div>
                  <div><dt>Conectado desde</dt><dd>{{ dt(e.connectedAt) }}</dd></div>
                  <div><dt>Sessão iniciada</dt><dd>{{ dt(e.startedAt) }}</dd></div>
                  <div><dt>Aba</dt><dd>{{ e.visible ? 'Visível' : 'Oculta' }}{{ e.focused ? ' · com foco' : '' }}</dd></div>
                  <div><dt>IP</dt><dd class="mono">{{ e.ip || '—' }}</dd></div>
                  <div><dt>Navegador</dt><dd>{{ e.client?.browser || '—' }}</dd></div>
                  <div><dt>Sistema</dt><dd>{{ e.client?.os || '—' }}</dd></div>
                  <div><dt>Dispositivo</dt><dd>{{ e.client?.device || '—' }}</dd></div>
                  <div><dt>Tela</dt><dd>{{ e.client?.screenSize || '—' }}</dd></div>
                  <div><dt>Idioma</dt><dd>{{ e.client?.language || '—' }}</dd></div>
                  <div><dt>Fuso</dt><dd>{{ e.client?.timeZone || '—' }}</dd></div>
                  <div><dt>Versão do app</dt><dd class="mono">{{ e.client?.appVersion || '—' }}</dd></div>
                  <div><dt>Rota</dt><dd class="mono">{{ e.route || '—' }}</dd></div>
                </dl>
                @if (e.userAgent) { <div class="ua mono" [matTooltip]="e.userAgent">{{ e.userAgent }}</div> }
              </div>
            }
          </div>
        }
      </section>

      @if (loading()) {
        <div class="center"><mat-spinner diameter="28"></mat-spinner></div>
      } @else if (error()) {
        <p class="muted">{{ error() }}</p>
      } @else if (detail(); as d) {
        <section>
          <h3>Últimos 30 dias</h3>
          <div class="totals">
            <div><b>{{ d.totals?.sessions ?? (d.sessions?.length ?? 0) }}</b><span>sessões</span></div>
            <div><b>{{ d.totals?.logins ?? (d.logins?.length ?? 0) }}</b><span>{{ d.totals?.logins == null ? 'logins recentes' : 'logins' }}</span></div>
            <div><b>{{ dur(d.totals?.foregroundMs) }}</b><span>em primeiro plano</span></div>
            <div><b>{{ d.totals?.views ?? 0 }}</b><span>telas</span></div>
            <div><b>{{ d.totals?.actions ?? 0 }}</b><span>ações</span></div>
            <div><b>{{ d.totals?.errors ?? errorCount() }}</b><span>erros{{ d.totals?.errors == null ? ' recentes' : '' }}</span></div>
          </div>
        </section>

        <section>
          <h3>Últimos logins</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Quando</th><th>Resultado</th><th>IP</th><th>Navegador</th></tr></thead>
              <tbody>
                @for (l of d.logins ?? []; track l.id) {
                  <tr>
                    <td>{{ dt(l.at) }}</td>
                    <td><span class="res" [class.res--fail]="!l.success">{{ l.success ? '✓' : '✕' }} {{ reason(l.reason, l.success) }}</span></td>
                    <td class="mono">{{ l.ip || '—' }}</td>
                    <td class="ua-cell" [matTooltip]="l.userAgent || ''">{{ l.userAgent || '—' }}</td>
                  </tr>
                } @empty { <tr><td colspan="4" class="muted">Nenhum login no período.</td></tr> }
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3>Sessões</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Início</th><th>Última atividade</th><th>1º plano</th><th>2º plano</th><th>Ausente</th><th>Telas</th><th>Ações</th><th>IP</th><th>Navegador / sistema</th></tr></thead>
              <tbody>
                @for (s of d.sessions ?? []; track s.id) {
                  <tr [class.sel]="selectedSession() === s.id" (click)="toggleSession(s.id)" class="clickable">
                    <td>{{ dt(s.startedAt) }}</td>
                    <td [matTooltip]="s.lastInputAt ? 'Última interação real na tela' : ''">{{ ago(s.lastInputAt || s.lastSeenAt) }}</td>
                    <td>{{ dur(s.foregroundMs) }}</td>
                    <td>{{ dur(s.backgroundMs) }}</td>
                    <td>{{ dur(s.awayMs) }}</td>
                    <td class="num">{{ s.views }}</td>
                    <td class="num">{{ s.actions }}</td>
                    <td class="mono">{{ s.ip || '—' }}</td>
                    <td>{{ s.browser || '—' }} · {{ s.os || '—' }} · {{ s.device || '—' }}</td>
                  </tr>
                } @empty { <tr><td colspan="9" class="muted">Nenhuma sessão no período.</td></tr> }
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3>Caminho recente {{ selectedSession() ? '· sessão selecionada' : '' }}</h3>
          <ol class="path">
            @for (e of pathEvents(); track e.id) {
              <li class="path__item path__item--{{ e.kind }}">
                <span class="path__time">{{ dt(e.at) }}</span>
                <span class="path__kind">{{ kind(e.kind) }}</span>
                <span class="path__name">{{ e.name }}</span>
                @if (e.screen && e.kind !== 'view') { <span class="muted">· {{ e.screen }}</span> }
                @if (e.card) { <span class="chip">card {{ e.card }}</span> }
                @if (e.durationMs) { <span class="muted">· {{ dur(e.durationMs) }}</span> }
                @if (e.status) { <span class="muted">· {{ e.status }}</span> }
              </li>
            } @empty { <li class="muted">Sem eventos.</li> }
          </ol>
        </section>
      }
      }
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Fechar</button>
    </mat-dialog-actions>
  `,
  styles: [`
    .sd-title { display: flex; align-items: center; gap: 12px; }
    .sd-title__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 18px; }
    .ext-note { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--cc-text-3); }
    .ext-note mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .seg { display: inline-flex; align-self: flex-start; gap: 2px; padding: 2px; border-radius: 9px; background: var(--surface-2); }
    .seg__item { border: 0; background: transparent; color: var(--cc-text-2); font: inherit; font-size: 13px; padding: 5px 14px;
      border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
    .seg__item.on { background: var(--surface-1, var(--mat-sys-surface)); color: var(--cc-text-1); font-weight: 600;
      box-shadow: 0 1px 2px rgba(0,0,0,.12); }
    .seg__count { font-size: 11px; padding: 0 6px; border-radius: 8px; background: color-mix(in srgb, var(--mat-sys-primary) 18%, transparent); }
    .hint { margin: -8px 0 0; }
    td.bad { color: var(--lt-f85149, #f85149); }
    .sd { display: flex; flex-direction: column; gap: 18px; color: var(--cc-text-1); }
    h3 { font-size: 14px; font-weight: 600; margin: 0 0 8px; }
    .muted { color: var(--cc-text-3); font-size: 12px; }
    .ms-auto { margin-left: auto; }
    .center { display: flex; justify-content: center; padding: 16px; }
    .tabs { display: flex; flex-direction: column; gap: 10px; }
    .tab { border: 1px solid var(--cc-surface-border); border-radius: 10px; padding: 10px 12px; background: var(--surface-2); }
    .tab__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .state { font-size: 11px; padding: 1px 8px; border-radius: 10px; border: 1px solid currentColor; }
    .state--active { color: var(--lt-3fb950, #3fb950); } .state--busy { color: var(--lt-58a6ff, #58a6ff); } .state--background { color: var(--lt-8b949e, #8b949e); } .state--away { color: var(--lt-d29922, #d29922); }
    .busy { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--lt-58a6ff, #58a6ff); margin-top: 6px; }
    .busy mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px 14px; margin: 10px 0 0; }
    .facts div { min-width: 0; }
    dt { font-size: 11px; color: var(--cc-text-3); }
    dd { margin: 0; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .ua { margin-top: 8px; color: var(--cc-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip { font-size: 11px; padding: 1px 7px; border-radius: 9px; background: color-mix(in srgb, var(--mat-sys-primary) 18%, transparent); }
    .totals { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px; }
    .totals div { display: flex; flex-direction: column; padding: 8px 10px; border-radius: 8px; background: var(--surface-2); }
    .totals b { font-size: 18px; font-weight: 600; }
    .totals span { font-size: 11px; color: var(--cc-text-3); }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th { text-align: left; font-weight: 500; color: var(--cc-text-3); font-size: 11px; padding: 4px 8px; border-bottom: 1px solid var(--cc-surface-border); white-space: nowrap; }
    td { padding: 5px 8px; border-bottom: 1px solid var(--cc-surface-border); white-space: nowrap; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .ua-cell { max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
    tr.clickable { cursor: pointer; }
    tr.clickable:hover td { background: color-mix(in srgb, var(--mat-sys-on-surface) 5%, transparent); }
    tr.sel td { background: color-mix(in srgb, var(--mat-sys-primary) 14%, transparent); }
    .res { color: var(--lt-3fb950, #3fb950); } .res--fail { color: var(--lt-f85149, #f85149); }
    .path { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; max-height: 320px; overflow: auto; }
    .path__item { display: flex; gap: 8px; align-items: baseline; font-size: 12.5px; padding: 3px 0; border-bottom: 1px dashed transparent; flex-wrap: wrap; }
    .path__time { color: var(--cc-text-3); font-size: 11px; min-width: 104px; font-variant-numeric: tabular-nums; }
    .path__kind { font-size: 11px; min-width: 48px; color: var(--cc-text-2); }
    .path__item--error .path__kind { color: var(--lt-f85149, #f85149); }
    .path__item--view .path__name { font-weight: 600; }
  `],
})
export class UserSessionDialogComponent implements OnDestroy {
  readonly data = inject<UserSessionDialogData>(MAT_DIALOG_DATA);
  private readonly presenceService = inject(PresenceService);
  private readonly api = inject(UsageApiService);
  private readonly unwatch = this.presenceService.watch();

  readonly presence = computed(() => this.presenceService.for(this.data.user.externalId));
  readonly detail = signal<UsageUserDetail | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly selectedSession = signal<string | null>(null);
  readonly view = signal<'screen' | 'external'>('screen');
  readonly externalTotal = computed(() => this.detail()?.external?.totals?.requests ?? 0);
  /** Do cartão (last-seen) ou, sem ele, do histórico carregado. */
  readonly externalLast = computed(() => {
    if (this.data.lastExternal) return this.data.lastExternal;
    const x = this.detail()?.external;
    const last = x?.channels?.[0];
    return x?.lastAt && last ? `${channelLabel(last.channel)} ${this.ago(x.lastAt)}` : null;
  });

  readonly errorCount = computed(() => (this.detail()?.events ?? []).filter((e) => e.kind === 'error').length);

  readonly pathEvents = computed(() => {
    const events = this.detail()?.events ?? [];
    const s = this.selectedSession();
    return s ? events.filter((e) => e.sessionId === s) : events;
  });

  constructor() {
    this.api.user(this.data.user.externalId).subscribe({
      next: (d) => {
        this.detail.set(d);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Não consegui carregar o histórico de uso.');
        this.loading.set(false);
      },
    });
  }

  ngOnDestroy(): void {
    this.unwatch();
  }

  toggleSession(id: string): void {
    this.selectedSession.update((s) => (s === id ? null : id));
  }

  /** 0135: estado efetivo — aba parada há mais de 5 min é ausente, mesmo "executando". */
  stateOf(e: PresenceEntry): string {
    return this.presenceService.stateOf(e);
  }

  stateLabel(e: PresenceEntry): string {
    return PRESENCE_LABEL[this.presenceService.stateOf(e)];
  }

  channel(c: string): string {
    return channelLabel(c);
  }

  channelHint(c: string): string {
    return EXTERNAL_CHANNEL_HINT[c] ?? '';
  }

  keyKind(k: string): string {
    return KEY_KIND_LABEL[k] ?? k;
  }

  reason(r: string | null, ok: boolean): string {
    return LOGIN_REASON_LABEL[r ?? (ok ? 'ok' : 'error')] ?? r ?? '';
  }

  kind(k: string): string {
    return (EVENT_KIND_LABEL as Record<string, string>)[k] ?? k;
  }

  ago(iso: string | null | undefined): string {
    return parseApiDate(iso) ? formatAgo(iso, this.presenceService.now()) : '—';
  }

  dt = formatDateTime;
  dur = formatDuration;
}
