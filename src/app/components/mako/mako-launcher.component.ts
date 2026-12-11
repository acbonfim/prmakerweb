import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { CaseIntent } from '../case-chat/case-chat.model';
import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { CaseChatStore } from '../../services/case-chat-store.service';
import { MakoService } from '../../services/mako.service';
import { MakoFeedItem, MakoTab, hasNews, splitRead, stateLabel } from '../../services/mako.logic';
import { MatDialog } from '@angular/material/dialog';
import { openMakoExpanded } from './open-mako';
import { CaseCompactComponent } from '../case-chat/case-compact.component';
import { MakoAvatarComponent, MakoMood } from './mako-avatar.component';
import { MakoFeedItemComponent } from './mako-feed-item.component';

/** A mesma abertura do botão de sugestões e da timeline: sai do botão e cresce até o tamanho final. */
const OPEN_ANIMATION: KeyframeAnimationOptions = { duration: 320, easing: 'cubic-bezier(0.2, 0, 0, 1)' };
const RADIUS = 20;

/**
 * 0123: botão fixo do Mako no canto inferior direito de todas as telas autenticadas. Com novidade (mensagem nova, item do
 * feed, sugestão) o mascote pula e acena e o botão brilha como o de sugestões; trabalhando, ele "pensa" e mostra o que está
 * fazendo. O clique abre um popover que sai de dentro do botão (e volta para ele ao fechar) com as novidades, a conversa e
 * "Abrir na tela" (rota `auth/mako`).
 */
@Component({
  selector: 'app-mako-launcher',
  standalone: true,
  imports: [MatIconModule, MatTooltipModule, CdkOverlayOrigin, CdkConnectedOverlay, MakoAvatarComponent, CaseCompactComponent, MakoFeedItemComponent],
  template: `
    @if (!onPage()) {
      <div class="ml" [class.ml--news]="news()" [class.ml--open]="open()" [class.ml--working]="working()" [class.ml--arrive]="!!fresh()">
        @if (bubble(); as b) {
          <!-- Novidade que acabou de chegar: o balão chama (clicável) — abre as novidades -->
          <button type="button" class="ml__bubble" [class.ml__bubble--news]="!!fresh() && !working()" (click)="toggle()"
                  [attr.aria-label]="'Mako: ' + b"><b>{{ fresh() && !working() ? 'Novidade do Mako' : 'Mako' }}</b>{{ b }}</button>
        }
        <button type="button" class="ml__btn" cdkOverlayOrigin #origin="cdkOverlayOrigin" #button
                [attr.aria-expanded]="open()" aria-haspopup="dialog" [attr.aria-label]="'Mako — ' + label()"
                [matTooltip]="open() ? '' : 'Mako — ' + label()" matTooltipPosition="left" (click)="toggle()">
          <span class="ml__glow" aria-hidden="true"></span>
          <app-mako-avatar [size]="54" [mood]="mood()"></app-mako-avatar>
          @if (count(); as n) { <span class="ml__badge" aria-hidden="true">{{ n > 9 ? '9+' : n }}</span> }
        </button>
      </div>
      <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin" [cdkConnectedOverlayOpen]="open()"
                   [cdkConnectedOverlayPositions]="positions" [cdkConnectedOverlayHasBackdrop]="true"
                   cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop" [cdkConnectedOverlayPush]="true"
                   (attach)="onAttach()" (backdropClick)="close()" (detach)="onDetach()" (overlayKeydown)="onKey($event)">
        <div class="mlp" #panel role="dialog" aria-label="Mako">
          <header class="mlp__head">
            <app-mako-avatar [size]="40" [mood]="mood()" [followPointer]="false"></app-mako-avatar>
            <div class="mlp__titles"><b>Mako</b><small>{{ label() }}</small></div>
            <button type="button" class="mlp__icon" (click)="expand()" matTooltip="Abrir maior (com as abas)" aria-label="Abrir o Mako maior"><mat-icon>open_in_full</mat-icon></button>
            <button type="button" class="mlp__icon" (click)="openPage()" matTooltip="Ir para a tela do Mako" aria-label="Ir para a tela do Mako"><mat-icon>open_in_new</mat-icon></button>
            <button type="button" class="mlp__icon" (click)="close()" matTooltip="Fechar" aria-label="Fechar"><mat-icon>close</mat-icon></button>
          </header>
          <nav class="mlp__tabs" role="tablist">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'news'" [class.on]="tab() === 'news'" (click)="tab.set('news')">
              <mat-icon>dynamic_feed</mat-icon>Novidades @if (feedCount()) { <span class="mlp__n">{{ feedCount() }}</span> }
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'chat'" [class.on]="tab() === 'chat'" (click)="tab.set('chat')">
              <mat-icon>chat_bubble_outline</mat-icon>Conversa @if (state()?.unread) { <span class="mlp__n">{{ state()?.unread }}</span> }
            </button>
          </nav>
          <div class="mlp__body">
            @if (tab() === 'news') {
              <div class="mlp__feed">
                @if (feed(); as f) {
                  @for (i of preview(); track i.id) {
                    @if (i.id === firstRead()) { <div class="mlp__sep"><mat-icon>done_all</mat-icon>Já lidos</div> }
                    <app-mako-feed-item [item]="i" [compact]="true" (discuss)="discuss($event)" (go)="go($event)"></app-mako-feed-item>
                  } @empty {
                    <div class="mlp__empty"><app-mako-avatar [size]="72" mood="happy" [followPointer]="false"></app-mako-avatar>
                      <b>Tudo em dia por aqui.</b><span>Quando algo precisar de você, eu aviso — e o que continuar importante volta para a frente.</span></div>
                  }
                  <button type="button" class="mlp__all" (click)="expand('feed')">Ver o feed completo <mat-icon>arrow_forward</mat-icon></button>
                } @else { <div class="mlp__empty"><span>Abrindo as novidades…</span></div> }
              </div>
            } @else if (key(); as k) {
              <app-case-compact class="mlp__chat" [card]="k" [cardType]="'mako'"></app-case-compact>
            }
          </div>
        </div>
      </ng-template>
    }
  `,
  styles: [`
    :host { position: fixed; right: 32px; bottom: 28px; z-index: 950; pointer-events: none; }
    .ml { position: relative; display: flex; align-items: center; gap: 10px; pointer-events: none; }
    .ml__btn { pointer-events: auto; position: relative; width: 64px; height: 64px; padding: 0; border: 0; border-radius: 50%; cursor: pointer;
      display: grid; place-items: center; background: radial-gradient(circle at 35% 30%, var(--lt-3a3f52, #3a3f52), var(--lt-1d2030, #1d2030) 70%);
      box-shadow: 0 6px 18px rgb(var(--shade-rgb, 0 0 0) / calc(.45 * var(--shade-k, 1))), inset 0 0 0 2px color-mix(in srgb, var(--lt-bc8cff, #bc8cff) 40%, transparent); transition: transform .18s ease, box-shadow .18s ease; }
    .ml__btn:hover { transform: translateY(-2px) scale(1.04); }
    .ml__btn:focus-visible { outline: 2px solid var(--lt-58a6ff, #58a6ff); outline-offset: 3px; }
    .ml__glow { position: absolute; inset: 0; border-radius: 50%; pointer-events: none; }
    .ml--news .ml__btn { box-shadow: 0 6px 18px rgb(var(--shade-rgb, 0 0 0) / calc(.45 * var(--shade-k, 1))), inset 0 0 0 2px var(--lt-bc8cff, #bc8cff); }
    .ml--news .ml__glow { animation: mako-glow 1.6s ease-in-out infinite; }
    .ml--news .ml__glow::after { content: ''; position: absolute; inset: -2px; border-radius: 50%; border: 2px solid var(--lt-d2a8ff, #d2a8ff); animation: mako-ping 1.6s cubic-bezier(0, 0, .2, 1) infinite; }
    .ml--open .ml__glow, .ml--open .ml__glow::after { animation: none; }
    .ml__badge { position: absolute; top: -2px; right: -2px; min-width: 20px; height: 20px; padding: 0 5px; box-sizing: border-box; border-radius: 999px;
      font-size: 11px; font-weight: 800; line-height: 20px; text-align: center; color: var(--lt-1b1f24, #1b1f24); background: var(--lt-d2a8ff, #d2a8ff); box-shadow: 0 0 0 2px var(--lt-1d2030, #1d2030); }
    .ml__bubble { pointer-events: none; display: flex; flex-direction: column; max-width: 240px; padding: 7px 12px; border-radius: 14px;
      background: color-mix(in srgb, var(--lt-1d2030, #1d2030) 92%, transparent); border: 1px solid color-mix(in srgb, var(--lt-bc8cff, #bc8cff) 30%, transparent);
      box-shadow: 0 6px 16px rgb(var(--shade-rgb, 0 0 0) / calc(.4 * var(--shade-k, 1))); font-size: 12.5px; color: var(--mat-sys-on-surface); text-align: center; animation: mako-in .25s ease both; }
    .ml__bubble b { font-size: 13px; }
    /* Novidade chegando: balão clicável com o título, e um pulso mais forte no botão */
    button.ml__bubble { pointer-events: auto; cursor: pointer; font: inherit; font-size: 12.5px; }
    .ml__bubble--news { max-width: 280px; text-align: left; border-color: color-mix(in srgb, var(--ds-accent) 60%, transparent);
      background: linear-gradient(150deg, color-mix(in srgb, var(--ds-accent) 22%, var(--ds-surface-2)), var(--ds-surface-2)); color: var(--ds-text-1);
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; animation: ml-bubble-in .42s cubic-bezier(.2,.8,.25,1.2) both; }
    .ml__bubble--news b { display: block; color: var(--ds-accent); font-size: 11.5px; letter-spacing: .03em; text-transform: uppercase; }
    .ml--arrive .ml__btn { animation: ml-arrive 1.1s cubic-bezier(.3,.7,.4,1) 3; }
    @keyframes ml-bubble-in { from { opacity: 0; transform: translateX(10px) scale(.94); } to { opacity: 1; transform: none; } }
    @keyframes ml-arrive { 0%, 100% { box-shadow: 0 6px 18px rgba(0,0,0,.45), 0 0 0 0 rgba(188,140,255,.0); }
      40% { box-shadow: 0 6px 18px rgba(0,0,0,.45), 0 0 0 10px rgba(188,140,255,.28); } }
    @media (prefers-reduced-motion: reduce) { .ml__glow, .ml__glow::after, .ml--arrive .ml__btn, .ml__bubble--news { animation: none !important; } }
    @media (max-width: 768px) { :host { right: 16px; bottom: 16px; } .ml__btn { width: 56px; height: 56px; } .ml__bubble { display: none; } }

    .mlp { width: min(430px, calc(100vw - 24px)); height: min(680px, calc(100dvh - 120px)); display: flex; flex-direction: column; overflow: hidden;
      border-radius: ${RADIUS}px; background: var(--surface-2, var(--lt-2e343f, #2e343f)); color: var(--mat-sys-on-surface);
      border: 1px solid color-mix(in srgb, var(--lt-bc8cff, #bc8cff) 28%, rgb(var(--ink-rgb) / .08));
      box-shadow: 0 18px 40px rgb(var(--shade-rgb, 0 0 0) / calc(.5 * var(--shade-k, 1))), 0 0 0 3px color-mix(in srgb, var(--lt-d2a8ff, #d2a8ff) 10%, transparent); }
    .mlp__head { display: flex; align-items: center; gap: 10px; padding: 10px 10px 8px 14px; }
    .mlp__titles { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .mlp__titles b { font-size: 15px; } .mlp__titles small { font-size: 12px; opacity: .7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mlp__icon { width: 34px; height: 34px; border: 0; border-radius: 10px; background: none; color: inherit; cursor: pointer; display: grid; place-items: center; opacity: .8; }
    .mlp__icon:hover { background: rgb(var(--ink-rgb) / .07); opacity: 1; }
    .mlp__tabs { display: flex; gap: 6px; padding: 0 12px 8px; border-bottom: 1px solid rgb(var(--ink-rgb) / .07); }
    .mlp__tabs button { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border: 0; border-radius: 999px; cursor: pointer;
      background: none; color: inherit; font: inherit; font-size: 13px; opacity: .75; }
    .mlp__tabs button mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .mlp__tabs button.on { background: color-mix(in srgb, var(--lt-bc8cff, #bc8cff) 20%, transparent); opacity: 1; font-weight: 600; }
    .mlp__n { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--lt-d2a8ff, #d2a8ff); color: var(--lt-1b1f24, #1b1f24); font-size: 11px; font-weight: 800; line-height: 18px; }
    .mlp__body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .mlp__feed { flex: 1; overflow-y: auto; padding: 0 12px 8px; scrollbar-width: thin; }
    .mlp__sep { display: flex; align-items: center; gap: 6px; margin: 10px 2px 0; padding-top: 8px; border-top: 1px dashed rgb(var(--ink-rgb) / .14);
      font-size: 11.5px; font-weight: 700; letter-spacing: .03em; text-transform: uppercase; color: var(--ds-text-3); }
    .mlp__sep mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .mlp__chat { flex: 1; min-height: 0; }
    .mlp__empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 28px 16px; text-align: center; font-size: 13px; opacity: .85; }
    .mlp__all { display: flex; align-items: center; gap: 6px; margin: 10px auto 4px; border: 0; background: none; color: var(--lt-79c0ff, #79c0ff); cursor: pointer; font: inherit; font-size: 13px; }
    .mlp__all mat-icon { font-size: 18px; width: 18px; height: 18px; }
  `]
})
export class MakoLauncherComponent {
  private mako = inject(MakoService);
  private store = inject(CaseChatStore);
  private router = inject(Router);
  private dialog = inject(MatDialog);

  private readonly button = viewChild<ElementRef<HTMLElement>>('button');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  readonly state = this.mako.state;
  readonly feed = this.mako.feed;
  readonly key = computed(() => this.state()?.key ?? null);
  readonly working = computed(() => !!this.state()?.working);
  readonly news = computed(() => hasNews(this.state()) && !this.open());
  readonly label = computed(() => stateLabel(this.state()));
  readonly count = computed(() => {
    const s = this.state();
    return s ? s.unread + s.feedUnread : 0;
  });
  readonly feedCount = computed(() => this.state()?.feedUnread ?? 0);
  /** Novidade que acabou de chegar (por ~9 s): o Mako pula e o balão mostra o título. */
  readonly fresh = signal<{ at: number; title: string | null } | null>(null);
  readonly mood = computed<MakoMood>(() => (this.working() ? 'thinking' : this.fresh() || this.news() ? 'excited' : 'idle'));
  /** Balão ao lado do botão: o que o Mako está fazendo (como o "Verificando calendário" do Muse) ou a novidade que chegou. */
  readonly bubble = computed(() => {
    if (this.open()) return null;
    if (this.working()) return this.state()?.activity || 'Pensando…';
    const f = this.fresh();
    return f ? f.title || 'Chegou coisa nova para você.' : null;
  });
  /** Prévia do popover: o que não foi lido primeiro (destaques e novidades), depois o resto. */
  readonly preview = computed(() => {
    const f = this.feed();
    if (!f) return [] as MakoFeedItem[];
    const all = [...f.highlights, ...f.items.filter((i) => !i.resolvedAt && !f.highlights.some((h) => h.id === i.id))];
    // 0133: o que era novidade ao abrir fica em cima (mesmo depois de visto); o já lido antes vai para "Já lidos".
    const { fresh, read } = splitRead(all, this.mako.unreadAtOpen());
    return [...fresh, ...read].slice(0, 8);
  });
  /** Primeiro item já lido da prévia (o separador "Já lidos" vai antes dele). */
  readonly firstRead = computed(() => {
    const open = this.mako.unreadAtOpen();
    return this.preview().find((i) => (i.readAt || i.resolvedAt) && !open.has(i.id))?.id ?? null;
  });
  private freshTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onArrival = effect(() => {
    const a = this.mako.arrival();
    if (!a) return;
    untracked(() => {
      if (this.open()) return;
      this.fresh.set(a);
      if (this.freshTimer) clearTimeout(this.freshTimer);
      this.freshTimer = setTimeout(() => this.fresh.set(null), 9000);
    });
  });

  readonly open = signal(false);
  readonly tab = signal<'news' | 'chat'>('news');
  readonly onPage = toSignal(this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.isMakoRoute())),
    { initialValue: this.isMakoRoute() });

  readonly positions: ConnectedPosition[] = [
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -12 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 12 },
  ];

  private closing = false;

  constructor() {
    const stop = this.mako.start();
    inject(DestroyRef).onDestroy(stop);
  }

  private isMakoRoute(): boolean {
    return this.router.url.startsWith('/auth/mako');
  }

  toggle(): void {
    if (this.open()) { void this.close(); return; }
    const s = this.state();
    this.tab.set(s && s.unread > 0 && !s.feedUnread ? 'chat' : 'news');
    this.open.set(true);
    this.mako.loadFeed().catch(() => undefined);
  }

  onAttach(): void {
    requestAnimationFrame(() => this.animate('open'));
  }

  onDetach(): void {
    this.open.set(false);
    this.closing = false;
  }

  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') { e.preventDefault(); void this.close(); }
  }

  /** Fecha voltando para dentro do botão. */
  async close(): Promise<void> {
    if (!this.open() || this.closing) return;
    this.closing = true;
    await this.animate('close');
    this.closing = false;
    this.open.set(false);
    this.button()?.nativeElement.focus({ preventScroll: true });
  }

  /** 0124: visão expandida (painel grande com as abas, sem mudar a rota) — cresce do botão. */
  async expand(tab: MakoTab = this.tab() === 'chat' ? 'conversa' : 'feed'): Promise<void> {
    // O próprio popover cresce até o tamanho grande (sem fechar e reabrir); ao fechar, o painel volta para o botão.
    const panel = this.panel()?.nativeElement ?? this.button()?.nativeElement;
    await openMakoExpanded(this.dialog, panel, tab, () => this.button()?.nativeElement);
    // O popover some por baixo depois que o painel terminou de crescer (sem a animação de recolher).
    setTimeout(() => this.open.set(false), 360);
  }

  async openPage(tab?: string): Promise<void> {
    await this.close();
    void this.router.navigate(['/auth/mako'], tab ? { queryParams: { aba: tab } } : {});
  }

  /** Discutir / Revisar com IA: vai para a conversa com o assunto do item. */
  discuss(item: MakoFeedItem): void {
    const r = discussRequest(item);
    this.sendToChat(r.text, r.intent);
  }

  /** Vamos lá!: o Mako faz a ação do item (e a sugestão fica aceita). */
  go(item: MakoFeedItem): void {
    if (!item.action) return;
    if (item.kind === 'suggestion' && item.status === 'open') this.mako.decide(item.id, true).subscribe({ error: () => undefined });
    const r = goRequest(item);
    this.sendToChat(r.text, r.intent);
  }

  /** 0129: pedido por botão — a conversa mostra o cartão do pedido e a fala curta; a IA recebe o pedido completo. */
  private sendToChat(text: string, intent?: CaseIntent): void {
    const k = this.key();
    if (!k) return;
    this.tab.set('chat');
    this.store.send(k, text, undefined, intent);
  }

  private async animate(direction: 'open' | 'close'): Promise<void> {
    const panel = this.panel()?.nativeElement;
    const button = this.button()?.nativeElement;
    if (!panel || !button || typeof panel.animate !== 'function' || reducedMotion()) return;
    const p = panel.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    if (!p.width || !b.width) return;
    const top = clamp(b.top - p.top, p.height);
    const left = clamp(b.left - p.left, p.width);
    const right = clamp(p.right - b.right, p.width);
    const bottom = clamp(p.bottom - b.bottom, p.height);
    const small = { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${b.height / 2}px)`, opacity: 0.4 };
    const full = { clipPath: `inset(0px 0px 0px 0px round ${RADIUS}px)`, opacity: 1 };
    const anim = panel.animate(direction === 'open' ? [small, full] : [full, small],
      direction === 'open' ? OPEN_ANIMATION : { ...OPEN_ANIMATION, duration: 220, fill: 'forwards' });
    await anim.finished.catch(() => undefined);
  }
}

/** Pedido pelo botão: o que aparece na conversa (cartão + fala curta) e o pedido completo para a IA. */
export interface MakoRequest {
  text: string;
  intent: CaseIntent;
}

/** 0129: "Discutir" / "Revisar com IA" de um item do feed. */
export function discussRequest(item: MakoFeedItem): MakoRequest {
  const base = { title: item.title, subtitle: item.body ?? null };
  if (item.widget?.type === 'pr' && item.action)
    return { text: 'Revisa comigo?', intent: { key: 'feed-pr-review', icon: 'rate_review', ...base, prompt: item.action } };
  return { text: 'O que você me sugere?', intent: { key: 'feed-discuss', icon: iconOf(item, 'forum'), ...base, prompt: discussText(item) } };
}

/** 0129: "Vamos lá!" de um item do feed (o Mako faz a ação). */
export function goRequest(item: MakoFeedItem): MakoRequest {
  return { text: 'Vamos lá!', intent: { key: 'feed-go', icon: iconOf(item, 'auto_fix_high'), title: item.title, subtitle: item.body ?? null, prompt: item.action ?? '' } };
}

function iconOf(item: MakoFeedItem, fallback: string): string {
  return item.icon && /^[a-z0-9_]{1,40}$/.test(item.icon) ? item.icon : fallback;
}

/** Texto do "Discutir": o assunto do item para a conversa. */
export function discussText(item: MakoFeedItem): string {
  const card = item.card ? ` (card #${item.card})` : '';
  return `Sobre isto do feed: «${item.title}»${card}. O que você me sugere?`;
}

function clamp(v: number, max: number): number {
  return Math.max(0, Math.min(v, max));
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
