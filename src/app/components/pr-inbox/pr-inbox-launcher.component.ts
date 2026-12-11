import { Component, DestroyRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { CdkOverlayOrigin } from '@angular/cdk/overlay';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CcPopoverComponent } from '../popover/cc-popover.component';
import { GitDiffViewerComponent } from '../git-diff-viewer/git-diff-viewer';
import { ConfirmDialogComponent } from '../confirmDialog/confirmDialog.component';
import { openMakoExpanded } from '../mako/open-mako';
import { PrInboxItem, PrInboxService, reviewState, sortByArrival } from '../../services/pr-inbox.service';
import { MakoService, PrRef } from '../../services/mako.service';
import { CaseChatStore } from '../../services/case-chat-store.service';
import { RoleService } from '../../services/role.service';
import { ageText, fullDate } from '../../services/mako.logic';

/**
 * 0133: ícone de PRs na barra do topo (ao lado do tradutor) — os PRs abertos do time esperando aprovação ou merge, por ordem de
 * chegada, inclusive os abertos direto no GitHub. Segue os filtros do Mako (monitor "PRs para revisar": autores, repositórios).
 * Em cada PR: diff completo, revisar com IA (na conversa do Mako), aprovar, mesclar e ligar/desligar o auto-merge — tudo com a
 * integração do GitHub de quem clica. Aparece para quem desenvolve (user, support, admin).
 */
@Component({
  selector: 'app-pr-inbox-launcher',
  standalone: true,
  imports: [CdkOverlayOrigin, CcPopoverComponent, GitDiffViewerComponent, MatIconModule, MatButtonModule, MatTooltipModule, MatProgressSpinnerModule],
  template: `
    @if (visible()) {
      <button type="button" class="pil" [class.pil--open]="open()" [class.pil--news]="count() > 0"
              cdkOverlayOrigin #origin="cdkOverlayOrigin" (click)="toggle(origin)"
              [matTooltip]="open() ? '' : tip()" [attr.aria-label]="tip()" aria-haspopup="dialog" [attr.aria-expanded]="open()" data-tour="pr-inbox">
        <svg class="pil__icon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z"/></svg>
        @if (count() > 0) { <span class="pil__badge">{{ count() > 99 ? '99+' : count() }}</span> }
      </button>
    }
    <cc-popover #pop maxWidth="min(760px, calc(100vw - 24px))" (opened)="onOpened()" (closed)="open.set(false)">
      <div class="pip" role="dialog" aria-label="Pull requests">
        <header class="pip__head">
          <div class="pip__titles">
            <b>Pull requests</b>
            <small>{{ box()?.filters ? 'Filtros do Mako: ' + box()?.filters : 'Todo o time · ' + (box()?.repos?.length ?? 0) + ' repositório(s)' }}</small>
          </div>
          <button mat-icon-button type="button" (click)="filters()" matTooltip="De quem e de quais repositórios (filtros do Mako)" aria-label="Filtros"><mat-icon>tune</mat-icon></button>
          <button mat-icon-button type="button" (click)="reload()" [disabled]="inbox.loading()" matTooltip="Atualizar agora" aria-label="Atualizar">
            @if (inbox.loading()) { <mat-spinner diameter="18"></mat-spinner> } @else { <mat-icon>refresh</mat-icon> }
          </button>
        </header>

        <nav class="pip__tabs" role="tablist">
          <button type="button" role="tab" [class.on]="tab() === 'review'" [attr.aria-selected]="tab() === 'review'" (click)="tab.set('review')">
            Para revisar <span class="pip__n">{{ box()?.toReview?.length ?? 0 }}</span></button>
          <button type="button" role="tab" [class.on]="tab() === 'mine'" [attr.aria-selected]="tab() === 'mine'" (click)="tab.set('mine')">
            Meus <span class="pip__n">{{ box()?.mine?.length ?? 0 }}</span></button>
          <span class="pip__spacer"></span>
          <button type="button" class="pip__sort" (click)="oldestFirst.set(!oldestFirst())"
                  [matTooltip]="oldestFirst() ? 'Mais antigos primeiro (fila de revisão)' : 'Mais novos primeiro'">
            <mat-icon>{{ oldestFirst() ? 'arrow_upward' : 'arrow_downward' }}</mat-icon>{{ oldestFirst() ? 'Mais antigos' : 'Mais novos' }}</button>
        </nav>

        @if (inbox.error(); as e) { <div class="pip__note pip__note--warn"><mat-icon>error_outline</mat-icon><span>{{ e }}</span></div> }
        @if (box()?.errors?.length) {
          <div class="pip__note"><mat-icon>visibility_off</mat-icon><span>Sem acesso pelo seu GitHub: {{ box()?.errors?.join(', ') }}</span></div>
        }

        <div class="pip__list">
          @for (p of list(); track p.repository + p.number) {
            @let rs = state(p);
            <article class="pr" [attr.data-tone]="rs.tone">
              <div class="pr__top">
                @if (p.authorAvatar) { <img class="pr__avatar" [src]="p.authorAvatar" alt=""> } @else { <mat-icon class="pr__avatar">person</mat-icon> }
                <div class="pr__main">
                  <a class="pr__title" [href]="p.url" target="_blank" rel="noopener">{{ p.title }}</a>
                  <div class="pr__meta">
                    <span class="pr__repo">{{ short(p.repository) }} #{{ p.number }}</span>
                    <span class="pr__branch">{{ p.source }} → {{ p.target }}</span>
                    @if (p.card) { <button type="button" class="pr__card" (click)="openCard(p.card)">#{{ p.card }}</button> }
                    <span>por {{ p.authorName }}</span>
                    <span class="pr__age" tabindex="0" [matTooltip]="'Aberto ' + full(p.createdAt) + '\nÚltima mudança ' + full(p.updatedAt)" matTooltipClass="plan-tooltip">{{ age(p.createdAt) }}</span>
                  </div>
                  <div class="pr__chips">
                    <span class="pr__chip" [attr.data-tone]="rs.tone">{{ rs.text }}</span>
                    @if (p.reviews?.mine === 'APPROVED') { <span class="pr__chip" data-tone="ok"><mat-icon>check</mat-icon>Você aprovou</span> }
                    @if (p.autoMerge) { <span class="pr__chip" data-tone="ok" [matTooltip]="p.autoMergeBy ? 'Ligado por ' + p.autoMergeBy : ''"><mat-icon>bolt</mat-icon>auto-merge</span> }
                    @if (p.draft) { <span class="pr__chip">rascunho</span> }
                    @if (!p.prId) { <span class="pr__chip" matTooltip="Aberto direto no GitHub (fora do PRMake)">GitHub</span> }
                  </div>
                </div>
              </div>
              <div class="pr__actions">
                <button mat-stroked-button type="button" (click)="toggleDiff(p)"><mat-icon>difference</mat-icon>{{ diffKey() === key(p) ? 'Fechar diff' : 'Ver diff' }}</button>
                <button mat-stroked-button type="button" (click)="review(p)"><mat-icon>auto_awesome</mat-icon>Revisar com IA</button>
                @if (!p.mine && p.reviews?.mine !== 'APPROVED') {
                  <button mat-stroked-button type="button" class="pr__approve" (click)="approve(p)" [disabled]="busy() === key(p)"><mat-icon>check_circle</mat-icon>Aprovar</button>
                }
                <button mat-flat-button type="button" class="pr__merge" (click)="merge(p)" [disabled]="busy() === key(p)"><mat-icon>call_merge</mat-icon>Mesclar</button>
                <button mat-stroked-button type="button" (click)="autoMerge(p)" [disabled]="busy() === key(p)"
                        [matTooltip]="p.autoMerge ? 'Desligar o auto-merge' : 'O GitHub mescla sozinho quando estiver aprovado e com os checks em dia'">
                  <mat-icon>bolt</mat-icon>{{ p.autoMerge ? 'Tirar auto-merge' : 'Auto-merge' }}</button>
              </div>
              @if (diffKey() === key(p)) {
                <div class="pr__diff">
                  @if (diff(); as d) { <app-git-diff-viewer [commitData]="d"></app-git-diff-viewer> }
                  @else if (diffError()) { <span class="pr__msg">{{ diffError() }}</span> }
                  @else { <span class="pr__msg">Abrindo o diff…</span> }
                </div>
              }
            </article>
          } @empty {
            <div class="pip__empty">
              @if (!box()) { <span>Lendo os PRs no GitHub…</span> }
              @else if (tab() === 'review') { <mat-icon>celebration</mat-icon><b>Nenhum PR esperando você.</b><span>Quando o time abrir PR, aparece aqui em cerca de 1 minuto.</span> }
              @else { <span>Você não tem PR aberto.</span> }
            </div>
          }
        </div>
        @if (box(); as b) { <footer class="pip__foot">Conferido {{ age(b.checkedAt) === 'agora' ? 'agora' : 'há ' + age(b.checkedAt) }} · o Mako avisa quando chega PR novo</footer> }
      </div>
    </cc-popover>
  `,
  styles: [`
    :host { display: inline-flex; }
    .pil { position: relative; width: 40px; height: 40px; border: 0; border-radius: 50%; background: none; cursor: pointer; display: grid; place-items: center;
      color: var(--ds-text-2, currentColor); transition: background-color .15s ease, color .15s ease; }
    .pil:hover, .pil--open { background: rgb(var(--ink-rgb) / .08); color: var(--ds-text-1, currentColor); }
    .pil:focus-visible { outline: 2px solid var(--ds-accent, #58a6ff); outline-offset: 1px; }
    .pil__icon { width: 20px; height: 20px; }
    .pil--news { color: var(--lt-a371f7, #a371f7); }
    .pil__badge { position: absolute; top: 3px; right: 1px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
      line-height: 17px; text-align: center; color: #fff; background: var(--lt-8957e5, #8957e5); box-shadow: 0 0 0 2px var(--surface-1, #1d2127); }

    .pip { display: flex; flex-direction: column; width: min(740px, calc(100vw - 40px)); max-height: min(78vh, 760px); }
    .pip__head { display: flex; align-items: center; gap: 4px; padding: 12px 10px 6px 16px; }
    .pip__titles { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .pip__titles b { font-size: 15px; }
    .pip__titles small { font-size: 12px; color: var(--ds-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pip__tabs { display: flex; align-items: center; gap: 4px; padding: 0 12px 8px; border-bottom: 1px solid rgb(var(--ink-rgb) / .08); }
    .pip__tabs button[role='tab'] { border: 0; background: none; font: inherit; font-size: 13px; font-weight: 600; padding: 6px 10px; border-radius: 999px; cursor: pointer; color: var(--ds-text-2); }
    .pip__tabs button.on { background: rgb(var(--ink-rgb) / .09); color: var(--ds-text-1); }
    .pip__n { font-size: 11px; padding: 0 6px; margin-left: 3px; border-radius: 999px; background: rgb(var(--ink-rgb) / .1); }
    .pip__spacer { flex: 1; }
    .pip__sort { display: inline-flex; align-items: center; gap: 3px; border: 0; background: none; font: inherit; font-size: 12px; color: var(--ds-text-3); cursor: pointer; }
    .pip__sort mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .pip__note { display: flex; gap: 6px; align-items: flex-start; margin: 8px 14px 0; font-size: 12.5px; color: var(--ds-text-2); }
    .pip__note mat-icon { font-size: 17px; width: 17px; height: 17px; flex: none; }
    .pip__note--warn { color: var(--lt-ff7a6b, #ff7a6b); }
    .pip__list { overflow-y: auto; padding: 4px 12px 8px; scrollbar-width: thin; }
    .pip__empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 28px 12px; text-align: center; font-size: 13px; color: var(--ds-text-2); }
    .pip__empty mat-icon { font-size: 34px; width: 34px; height: 34px; color: var(--lt-bc8cff, #bc8cff); }
    .pip__foot { padding: 6px 16px 10px; font-size: 11.5px; color: var(--ds-text-3); border-top: 1px solid rgb(var(--ink-rgb) / .06); }

    .pr { padding: 12px 4px; border-bottom: 1px solid rgb(var(--ink-rgb) / .07); }
    .pr__top { display: flex; gap: 10px; }
    .pr__avatar { width: 32px; height: 32px; border-radius: 50%; flex: none; font-size: 32px; color: var(--ds-text-3); }
    .pr__main { min-width: 0; flex: 1; }
    .pr__title { font-weight: 650; font-size: 14px; color: var(--ds-text-1); text-decoration: none; overflow-wrap: anywhere; }
    .pr__title:hover { text-decoration: underline; }
    .pr__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin-top: 3px; font-size: 12px; color: var(--ds-text-2); }
    .pr__repo { font-weight: 600; }
    .pr__branch { font-family: var(--cc-mono, monospace); font-size: 11.5px; overflow-wrap: anywhere; }
    .pr__card { border: 0; background: rgba(88,166,255,.14); color: var(--lt-79c0ff, #79c0ff); border-radius: 999px; padding: 0 8px; cursor: pointer; font: inherit; font-size: 11.5px; }
    .pr__age { cursor: help; }
    .pr__chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
    .pr__chip { display: inline-flex; align-items: center; gap: 3px; font-size: 11.5px; padding: 1px 8px; border-radius: 999px; background: rgb(var(--ink-rgb) / .08); color: var(--ds-text-2); }
    .pr__chip mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .pr__chip[data-tone='ok'] { color: var(--lt-3fb950, #3fb950); background: color-mix(in srgb, var(--lt-3fb950, #3fb950) 14%, transparent); }
    .pr__chip[data-tone='warn'] { color: var(--lt-ff7a6b, #ff7a6b); background: color-mix(in srgb, var(--lt-ff7a6b, #ff7a6b) 14%, transparent); }
    .pr__chip[data-tone='wait'] { color: var(--lt-ffb454, #ffb454); background: color-mix(in srgb, var(--lt-ffb454, #ffb454) 14%, transparent); }
    .pr__actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 0 42px; }
    .pr__actions button { --mdc-outlined-button-container-height: 30px; --mdc-filled-button-container-height: 30px; font-size: 12.5px; }
    .pr__approve { color: var(--lt-3fb950, #3fb950) !important; }
    .pr__merge { background: var(--lt-8957e5, #8957e5) !important; color: #fff !important; }
    .pr__diff { margin: 10px 0 0 42px; max-height: 460px; overflow: auto; border-radius: 10px; background: var(--lt-161b22, #161b22); }
    .pr__msg { display: block; padding: 12px; font-size: 13px; opacity: .8; }
    @media (max-width: 576px) { .pr__actions, .pr__diff { margin-left: 0; } }
  `]
})
export class PrInboxLauncherComponent {
  readonly inbox = inject(PrInboxService);
  private mako = inject(MakoService);
  private store = inject(CaseChatStore);
  private roles = inject(RoleService);
  private http = inject(HttpClient);
  private dialog = inject(MatDialog);
  private snack = inject(MatSnackBar);
  private readonly pop = viewChild<CcPopoverComponent>('pop');
  private origin: HTMLElement | null = null;

  readonly visible = computed(() => this.roles.has('admin', 'support', 'user'));
  readonly box = this.inbox.box;
  readonly count = this.inbox.pending;
  readonly open = signal(false);
  readonly tab = signal<'review' | 'mine'>('review');
  readonly oldestFirst = signal(false);
  readonly busy = signal<string | null>(null);
  readonly diffKey = signal<string | null>(null);
  readonly diff = signal<unknown | null>(null);
  readonly diffError = signal<string | null>(null);
  readonly list = computed(() => sortByArrival((this.tab() === 'review' ? this.box()?.toReview : this.box()?.mine) ?? [], this.oldestFirst()));
  readonly tip = computed(() => {
    const n = this.count();
    return n ? `${n} PR(s) do time esperando a sua revisão` : 'Pull requests do time';
  });
  readonly state = reviewState;

  private stop: (() => void) | null = null;

  constructor() {
    // Só quem vê o ícone consulta o GitHub (os papéis podem chegar depois do login).
    effect(() => {
      if (this.visible() && !this.stop) untracked(() => { this.stop = this.inbox.start(); });
    });
    inject(DestroyRef).onDestroy(() => this.stop?.());
  }

  toggle(origin: CdkOverlayOrigin): void {
    this.origin = origin.elementRef.nativeElement as HTMLElement;
    this.pop()?.toggle(origin);
  }

  onOpened(): void {
    this.open.set(true);
    this.inbox.refresh();
  }

  reload(): void { this.inbox.refresh(); }

  key(p: PrInboxItem): string { return `${p.repository}#${p.number}`; }
  short(repo: string): string { return repo.includes('/') ? repo.slice(repo.lastIndexOf('/') + 1) : repo; }
  age(iso: string): string { return ageText(iso, this.mako.now()); }
  full(iso: string): string { return fullDate(iso); }

  async toggleDiff(p: PrInboxItem): Promise<void> {
    const k = this.key(p);
    if (this.diffKey() === k) { this.diffKey.set(null); return; }
    this.diffKey.set(k);
    this.diff.set(null);
    this.diffError.set(null);
    try {
      const params = new HttpParams().set('base', p.target).set('head', p.source).set('repository', p.repository);
      const d = await firstValueFrom(this.http.get(`${environment.apiUrl}GitHub/compare`, { params }));
      if (this.diffKey() === k) this.diff.set(d);
    } catch (e: any) {
      if (this.diffKey() === k) this.diffError.set(e?.error?.error ?? 'Não consegui abrir o diff agora.');
    }
  }

  /** Revisar com IA: a conversa do Mako com o pedido de revisão (ele lê o diff e a Base Solvace; quem decide é você). */
  async review(p: PrInboxItem): Promise<void> {
    const k = this.mako.state()?.key;
    if (!k) { this.snack.open('O Mako ainda está carregando — tente de novo em instantes.', 'Ok', { duration: 3000 }); return; }
    const card = p.card ? `card #${p.card}, ` : '';
    this.store.send(k, 'Revisa comigo?', undefined, {
      key: 'feed-pr-review', icon: 'rate_review', title: `${this.short(p.repository)} #${p.number} — ${p.title}`, subtitle: `${p.source} → ${p.target} · ${p.authorName}`,
      prompt: `Revise o PR ${p.url} (${card}${p.source} → ${p.target}): leia o diff, confira com a Base Solvace/engenharia reversa as regras que ele toca ` +
        'e me diga os riscos, o que está bom e o que pedir de ajuste. Não aprove nem mescle — eu decido.'
    });
    this.pop()?.close();
    await openMakoExpanded(this.dialog, this.origin, 'conversa');
  }

  async approve(p: PrInboxItem): Promise<void> {
    if (!await this.confirm('Aprovar o PR', `Aprovar o PR ${this.short(p.repository)} #${p.number} no GitHub com a sua conta?`)) return;
    this.act(p, this.mako.approvePr(this.ref(p)), 'PR aprovado.');
  }

  async merge(p: PrInboxItem): Promise<void> {
    if (!await this.confirm('Mesclar o PR', `Mesclar o PR ${this.short(p.repository)} #${p.number} (${p.source} → ${p.target}) com a sua conta? O GitHub confere a proteção da branch.`)) return;
    this.act(p, this.mako.mergePr(this.ref(p)), 'PR mesclado.');
  }

  autoMerge(p: PrInboxItem): void {
    const on = !p.autoMerge;
    this.act(p, this.mako.autoMergePr(this.ref(p), on), on ? 'Auto-merge ligado: o GitHub mescla quando estiver pronto.' : 'Auto-merge desligado.');
  }

  /** Filtros do PR = os do monitor "PRs para revisar" do Mako (aba Sugestões). */
  async filters(): Promise<void> {
    this.pop()?.close();
    await openMakoExpanded(this.dialog, this.origin, 'sugestoes');
  }

  async openCard(card: string): Promise<void> {
    const { openDevOpsCardDialog } = await import('../devops/devops-card-dialog.component');
    openDevOpsCardDialog(this.dialog, { cardId: card, context: 'workbench' });
  }

  private ref(p: PrInboxItem): PrRef { return { repository: p.repository, number: p.number, prId: p.prId ?? null }; }

  private act(p: PrInboxItem, obs: Observable<unknown>, ok: string): void {
    this.busy.set(this.key(p));
    obs.subscribe({
      next: () => { this.busy.set(null); this.snack.open(ok, 'Ok', { duration: 4000 }); this.inbox.refresh(); },
      error: (e) => { this.busy.set(null); this.snack.open(e?.error?.error ?? 'O GitHub recusou — confira o PR.', 'Ok', { duration: 7000 }); }
    });
  }

  private confirm(title: string, message: string): Promise<boolean> {
    return firstValueFrom(this.dialog.open(ConfirmDialogComponent, { data: { title, description: message, labelCancel: 'Cancelar', labelConfirm: title }, width: '420px' }).afterClosed()).then((ok) => !!ok);
  }
}
