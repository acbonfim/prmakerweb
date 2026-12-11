import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { StorageService } from '../../../services/storage.service';
import { AccessKeysService } from '../../../services/access-keys.service';
import { CLAUDE_SVG_ICON, registerClaudeIcon } from '../../../helpers/claude-icon';
import { AccessKeyScopeOption, toggleScope } from '../../../components/access-keys-dialog/access-keys.logic';
import {
  ConsentInfo,
  ConsentPhase,
  consentErrorPhase,
  defaultConsentScopes,
  isLoopbackRedirect,
  readConsentRequest,
} from './oauth-consent.logic';

/** Permissões quando a auth não responde as opções (mesmos textos de Minhas chaves). */
const FALLBACK_SCOPES: AccessKeyScopeOption[] = [
  { id: 'full', label: 'Tudo o que você faz na tela', description: 'Pode fazer tudo o que você pode fazer no PRMake. Use só se precisar.' },
  { id: 'skills', label: 'Skills e executor', description: 'Plano de execução, cards, DevOps, Timeline, Base Solvace e as ferramentas do Claude. Sem administração nem configurações.' },
  { id: 'read', label: 'Somente leitura', description: 'Só consulta: não grava, não move card e não publica nada.' },
  { id: 'base', label: 'Base Solvace', description: 'Só busca e leitura da Base Solvace.' },
];

/**
 * 0131: o Claude Code desta máquina pede para acessar o PRMake (OAuth do MCP). A API manda para cá com o pedido assinado
 * (`req`); a pessoa (logada) escolhe as permissões e clica em **Permitir** — a API devolve o endereço de retorno do Claude
 * Code (`http://localhost:<porta>/callback?code=…`) e o navegador vai para lá. Tela cheia, fora do layout (sem guia,
 * tour nem menus que atrapalhem).
 */
@Component({
  selector: 'app-oauth-consent',
  standalone: true,
  imports: [MatIconModule],
  template: `
    <main class="oc">
      <section class="oc__card ds-card">
        <div class="oc__marks">
          <span class="oc__mark oc__mark--claude"><mat-icon [svgIcon]="claudeIcon"></mat-icon></span>
          <mat-icon class="oc__arrow">sync_alt</mat-icon>
          <span class="oc__mark oc__mark--prmake">PR</span>
        </div>

        @switch (phase()) {
          @case ('loading') {
            <p class="oc__muted oc__center">Carregando o pedido…</p>
          }
          @case ('expired') {
            <h1 class="oc__title">Pedido expirado</h1>
            <p class="oc__text">Este pedido de acesso expirou. Volte ao PRMake e clique em <strong>Autorizar</strong> de novo.</p>
          }
          @case ('error') {
            <h1 class="oc__title">Não deu certo</h1>
            <p class="oc__text">{{ error() || 'Não consegui falar com o PRMake agora. Tente de novo em instantes.' }}</p>
            <button class="ds-btn ds-btn--primary" (click)="load()">Tentar de novo</button>
          }
          @case ('approved') {
            <h1 class="oc__title">Pronto!</h1>
            <p class="oc__text">Pode voltar ao Claude Code (esta aba pode ser fechada).</p>
          }
          @case ('denied') {
            <h1 class="oc__title">Acesso negado</h1>
            <p class="oc__text">O Claude Code não recebeu acesso ao PRMake. Se mudar de ideia, clique em Autorizar de novo no PRMake.</p>
          }
          @default {
            <h1 class="oc__title">O Claude Code desta máquina quer acessar o PRMake</h1>
            <p class="oc__text">Ele vai agir como você{{ userName() ? ' (' + userName() + ')' : '' }} — só com as permissões abaixo.
              Dá para revogar quando quiser em <strong>Minhas chaves</strong>.</p>
            @if (info(); as i) {
              <p class="oc__muted">{{ i.clientName || 'Claude Code' }} · retorno em {{ i.redirectHost }}</p>
            }
            <div class="oc__scopes" role="group" aria-label="Permissões">
              @for (o of scopeOptions(); track o.id) {
                <label class="oc__scope" [class.oc__scope--on]="scopes().includes(o.id)">
                  <input type="checkbox" [checked]="scopes().includes(o.id)" (change)="toggle(o.id)" [disabled]="phase() === 'sending'">
                  <span class="oc__scope-body">
                    <span class="oc__scope-label">{{ o.label }}</span>
                    <span class="oc__scope-desc">{{ o.description }}</span>
                  </span>
                </label>
              }
            </div>
            @if (!scopes().length) { <p class="oc__warn">Escolha ao menos uma permissão.</p> }
            <div class="oc__actions">
              <button class="ds-btn" (click)="decide(false)" [disabled]="phase() === 'sending'">Negar</button>
              <button class="ds-btn ds-btn--primary" (click)="decide(true)" [disabled]="phase() === 'sending' || !scopes().length">
                {{ phase() === 'sending' ? 'Enviando…' : 'Permitir' }}
              </button>
            </div>
          }
        }
      </section>
    </main>
  `,
  styles: [`
    :host { display: block; height: 100vh; overflow: auto; background: var(--ds-bg); color: var(--ds-text-1); font-family: var(--ds-font); }
    .oc { min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 24px 16px; box-sizing: border-box; }
    .oc__card { width: 100%; max-width: 520px; padding: 28px 24px; border-radius: var(--ds-r-xl); display: flex; flex-direction: column; gap: 14px; }
    .oc__marks { display: flex; align-items: center; justify-content: center; gap: 14px; }
    .oc__mark { width: 52px; height: 52px; border-radius: var(--ds-r-lg); display: grid; place-items: center;
      background: var(--ds-surface-2); border: 1px solid var(--ds-border); }
    .oc__mark--claude mat-icon { width: 32px; height: 32px; }
    .oc__mark--prmake { font-weight: 800; font-size: 18px; color: #fff; background: var(--ds-grad-accent); border: none; }
    .oc__arrow { color: var(--ds-text-3); }
    .oc__title { margin: 4px 0 0; font-size: var(--ds-fs-xl); font-weight: 750; text-align: center; line-height: 1.25; }
    .oc__text { margin: 0; color: var(--ds-text-2); text-align: center; line-height: 1.5; }
    .oc__muted { margin: 0; color: var(--ds-text-3); font-size: var(--ds-fs-sm); text-align: center; }
    .oc__center { text-align: center; }
    .oc__warn { margin: 0; color: var(--ds-amber); font-size: var(--ds-fs-sm); }
    .oc__scopes { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
    .oc__scope { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: var(--ds-r-md);
      border: 1px solid var(--ds-border); background: var(--ds-surface-1); cursor: pointer; }
    .oc__scope--on { border-color: color-mix(in srgb, var(--ds-accent) 55%, transparent);
      background: color-mix(in srgb, var(--ds-accent) 8%, var(--ds-surface-1)); }
    .oc__scope input { margin-top: 3px; accent-color: var(--ds-accent); }
    .oc__scope-body { display: flex; flex-direction: column; gap: 2px; }
    .oc__scope-label { font-weight: 650; }
    .oc__scope-desc { color: var(--ds-text-3); font-size: var(--ds-fs-sm); }
    .oc__actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
  `],
})
export class OAuthConsentComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly storage = inject(StorageService);
  private readonly keys = inject(AccessKeysService);
  readonly claudeIcon = CLAUDE_SVG_ICON;

  readonly phase = signal<ConsentPhase>('loading');
  readonly info = signal<ConsentInfo | null>(null);
  readonly error = signal<string | null>(null);
  readonly scopes = signal<string[]>(['skills']);
  readonly scopeOptions = signal<AccessKeyScopeOption[]>(FALLBACK_SCOPES);
  readonly userName = computed(() => {
    const u = (this.storage.getAccess() as any)?.user;
    return (u?.fullName || [u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.userName || '') as string;
  });
  private readonly req = readConsentRequest(typeof window !== 'undefined' ? window.location.search : '');

  constructor() {
    registerClaudeIcon(inject(MatIconRegistry), inject(DomSanitizer));
  }

  ngOnInit(): void {
    void this.load();
    this.keys.options().subscribe({
      next: (o) => { if (o?.scopes?.length) this.scopeOptions.set(o.scopes); },
      error: () => { /* fica com os textos padrão */ },
    });
  }

  /** O pedido vem da query `req`; a API diz quem pede, para onde volta e as permissões pedidas. */
  async load(): Promise<void> {
    if (!this.req) { this.phase.set('expired'); return; }
    this.phase.set('loading');
    this.error.set(null);
    try {
      const info = await firstValueFrom(this.http.get<ConsentInfo>(`${environment.apiUrl}OAuth/consent`,
        { params: { req: this.req }, headers: this.headers() }));
      this.info.set(info);
      this.scopes.set(defaultConsentScopes(info?.scopes));
      this.phase.set('ask');
    } catch (e: any) {
      this.phase.set(consentErrorPhase(e?.status));
      this.error.set(e?.error?.message ?? null);
    }
  }

  toggle(scope: string): void {
    const current = this.scopes();
    this.scopes.set(current.includes(scope) ? current.filter((s) => s !== scope) : toggleScope(current, scope));
  }

  async decide(approve: boolean): Promise<void> {
    if (!this.req) return;
    this.phase.set('sending');
    try {
      const res = await firstValueFrom(this.http.post<{ redirectUrl: string }>(`${environment.apiUrl}OAuth/consent`,
        { req: this.req, approve, scopes: approve ? this.scopes() : [] }, { headers: this.headers() }));
      this.phase.set(approve ? 'approved' : 'denied');
      // Só volta para o Claude Code local (loopback) — nunca para outro site.
      if (isLoopbackRedirect(res?.redirectUrl)) window.location.href = res.redirectUrl;
    } catch (e: any) {
      this.phase.set(consentErrorPhase(e?.status));
      this.error.set(e?.error?.message ?? null);
    }
  }

  /** A chave da sessão do navegador (a página fica fora de /auth, onde o interceptador põe a chave sozinho). */
  private headers(): HttpHeaders {
    const apiKey = this.storage.getItem('apiKey');
    return new HttpHeaders(typeof apiKey === 'string' && apiKey ? { 'x-api-key': apiKey } : {});
  }
}
