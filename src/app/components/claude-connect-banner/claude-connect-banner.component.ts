import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { LocalExecutorError, LocalExecutorService } from '../../services/local-executor.service';
import { KeyBannersState } from '../../services/session/key-banners.state';
import { CLAUDE_SVG_ICON, registerClaudeIcon } from '../../helpers/claude-icon';
import { dayKey, legacyBannerDismissed } from '../access-keys-dialog/access-keys.logic';
import { ClaudeLocalStatus, agentAtLeast, CLAUDE_CONNECT_FROM, claudeBannerView, connectProgress } from './claude-connect.logic';

const DISMISS_KEY = 'prmake.claudeConnectBanner.dismissed';
const CHECK_EVERY_MS = 30 * 60 * 1000;
const POLL_MS = 2000;
/** O executor desiste em 5 min sem o Permitir; a tela para de acompanhar um pouco depois. */
const WAIT_LIMIT_MS = 6 * 60 * 1000;
const DONE_VISIBLE_MS = 5000;

/**
 * 0131: "Autorizar o Claude Code desta máquina" — o executor desta máquina (canal local) cadastra o PRMake no Claude Code
 * e abre a página do PRMake no navegador; a pessoa só clica em **Permitir**. Aparece só com executor 1.21+ respondendo
 * aqui, Claude Code instalado e o MCP do PRMake ainda sem a autorização pelo navegador. O aviso da chave antiga (0130)
 * tem prioridade. "Agora não" esconde até o fim do dia.
 */
@Component({
  selector: 'app-claude-connect-banner',
  standalone: true,
  imports: [MatIconModule],
  template: `
    @if (view() !== 'hidden') {
      <div class="ccb" role="status" [attr.data-view]="view()">
        <mat-icon class="ccb__icon" [svgIcon]="claudeIcon"></mat-icon>
        @switch (view()) {
          @case ('ask') {
            <span class="ccb__text">Falta autorizar o Claude Code desta máquina no PRMake. É só clicar em Autorizar e depois em
              <strong>Permitir</strong> na aba que abrir.</span>
            <button class="ds-btn ds-btn--sm ds-btn--primary" (click)="authorize()">Autorizar</button>
            <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="dismiss()">Agora não</button>
          }
          @case ('waiting') {
            <span class="ccb__text">Abrimos uma aba no navegador: clique em <strong>Permitir</strong>.</span>
            <span class="ccb__spin" aria-hidden="true"></span>
          }
          @case ('done') {
            <span class="ccb__text">Pronto! O Claude Code desta máquina já está ligado ao PRMake.</span>
          }
          @case ('error') {
            <span class="ccb__text">Não deu certo: {{ error() || 'a autorização não terminou.' }}</span>
            <button class="ds-btn ds-btn--sm ds-btn--primary" (click)="authorize()">Tentar de novo</button>
            <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="dismiss()">Agora não</button>
          }
        }
      </div>
    }
  `,
  styles: [`
    .ccb { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin: 6px 12px 0; padding: 8px 12px;
      border-radius: var(--ds-r-md); font-size: var(--ds-fs-sm); color: var(--ds-text-1);
      background: color-mix(in srgb, var(--ds-accent) 10%, var(--ds-surface-1));
      border: 1px solid color-mix(in srgb, var(--ds-accent) 35%, transparent); }
    .ccb[data-view="done"] { background: color-mix(in srgb, var(--ds-green) 12%, var(--ds-surface-1));
      border-color: color-mix(in srgb, var(--ds-green) 40%, transparent); }
    .ccb[data-view="error"] { background: color-mix(in srgb, var(--ds-red) 10%, var(--ds-surface-1));
      border-color: color-mix(in srgb, var(--ds-red) 35%, transparent); }
    .ccb__icon { flex: none; width: 22px; height: 22px; }
    .ccb__text { flex: 1; min-width: 220px; }
    .ccb__spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--ds-border);
      border-top-color: var(--ds-accent); animation: ccb-spin .9s linear infinite; }
    @keyframes ccb-spin { to { transform: rotate(360deg); } }
  `],
})
export class ClaudeConnectBannerComponent implements OnInit {
  private readonly local = inject(LocalExecutorService);
  private readonly banners = inject(KeyBannersState);
  private readonly destroyRef = inject(DestroyRef);
  readonly claudeIcon = CLAUDE_SVG_ICON;

  private readonly agentVersion = signal<string | null>(null);
  private readonly status = signal<ClaudeLocalStatus | null>(null);
  private readonly dismissed = signal(false);
  /** Depois do clique: o andamento manda na tela. */
  private readonly progress = signal<'waiting' | 'done' | 'error' | null>(null);
  readonly error = signal<string | null>(null);
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  readonly view = computed(() => {
    const p = this.progress();
    if (p) return this.banners.legacyVisible() && p !== 'waiting' ? 'hidden' : p;
    return claudeBannerView({
      agentVersion: this.agentVersion(),
      status: this.status(),
      dismissedToday: this.dismissed(),
      legacyBannerVisible: this.banners.legacyVisible(),
    });
  });

  constructor() {
    registerClaudeIcon(inject(MatIconRegistry), inject(DomSanitizer));
  }

  ngOnInit(): void {
    this.dismissed.set(legacyBannerDismissed(readDismissed(), Date.now()));
    void this.check();
    const timer = setInterval(() => { if (!this.progress()) void this.check(); }, CHECK_EVERY_MS);
    this.destroyRef.onDestroy(() => { clearInterval(timer); this.stopPolling(); });
  }

  /** Executor desta máquina (1.21+) e o estado do Claude Code dele; sem executor/permissão de rede local: sem aviso. */
  private async check(): Promise<void> {
    try {
      const { hello } = await this.local.hello();
      // 0132: executor 1.22+ tem a preparação da máquina — o aviso "Preparando esta máquina" cobre o Autorizar.
      if (!hello?.version || !agentAtLeast(hello.version, CLAUDE_CONNECT_FROM) || agentAtLeast(hello.version, '1.22.0')) {
        this.agentVersion.set(hello?.version ?? null);
        this.status.set(null);
        return;
      }
      this.agentVersion.set(hello.version);
      this.status.set(await this.local.call<ClaudeLocalStatus>('claude', 'GET', 'status'));
    } catch {
      this.status.set(null);
    }
  }

  async authorize(): Promise<void> {
    this.error.set(null);
    this.progress.set('waiting');
    try {
      await this.local.call('claude', 'POST', 'connect', {});
    } catch (e) {
      this.fail(e instanceof LocalExecutorError ? e.message : 'o executor desta máquina não respondeu.');
      return;
    }
    const started = Date.now();
    const poll = async () => {
      let status: ClaudeLocalStatus | null = null;
      try {
        status = await this.local.call<ClaudeLocalStatus>('claude', 'GET', 'status');
      } catch { /* tenta de novo no próximo ciclo */ }
      const p = connectProgress(status);
      if (p === 'done') {
        this.status.set(status);
        this.progress.set('done');
        this.pollTimer = setTimeout(() => this.progress.set(null), DONE_VISIBLE_MS);
        return;
      }
      if (p === 'error') { this.fail(status?.error ?? null); return; }
      if (Date.now() - started > WAIT_LIMIT_MS) { this.fail('o tempo para clicar em Permitir acabou.'); return; }
      this.pollTimer = setTimeout(poll, POLL_MS);
    };
    this.pollTimer = setTimeout(poll, POLL_MS);
  }

  dismiss(): void {
    try { localStorage.setItem(DISMISS_KEY, dayKey(Date.now())); } catch { /* sem storage */ }
    this.stopPolling();
    this.progress.set(null);
    this.dismissed.set(true);
  }

  private fail(message: string | null): void {
    this.stopPolling();
    this.error.set(message);
    this.progress.set('error');
  }

  private stopPolling(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }
}

function readDismissed(): string | null {
  try { return localStorage.getItem(DISMISS_KEY); } catch { return null; }
}
