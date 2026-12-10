import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, inject, signal, viewChild } from '@angular/core';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { TabsService } from '../../services/tabs.service';

type QuickKind = 'bench' | 'ask' | 'card';

interface QuickAction { kind: QuickKind; icon: string; label: string; hint: string; key: string; tone: string }

const ACTIONS: QuickAction[] = [
  { kind: 'bench', icon: 'construction', label: 'Abrir na Bancada', hint: 'Número do card — abre a Bancada nele', key: 'B', tone: 'accent' },
  { kind: 'ask', icon: 'auto_awesome', label: 'Perguntar à Base', hint: 'Pergunta rápida na Base Solvace', key: 'P', tone: 'blue' },
  { kind: 'card', icon: 'search', label: 'Consultar card', hint: 'Número do card — abre o card do DevOps', key: 'K', tone: 'teal' },
];

/**
 * 0127: atalhos rápidos do topo — cada um abre um popover pequeno com um campo; Enter leva ao destino.
 * Alt+B / Alt+P / Alt+K abrem direto (e "/" foca a pergunta quando nada está em foco).
 */
@Component({
  selector: 'app-quick-actions',
  standalone: true,
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, FormsModule, MatIconModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="qa" role="toolbar" aria-label="Atalhos rápidos">
      @for (a of actions; track a.kind) {
        <button type="button" class="qa__btn" [attr.data-tone]="a.tone" [class.on]="open() === a.kind"
                cdkOverlayOrigin #o="cdkOverlayOrigin" (click)="toggle(a.kind, o)"
                [matTooltip]="open() ? '' : a.hint + ' (Alt+' + a.key + ')'" [attr.aria-expanded]="open() === a.kind">
          <span class="qa__ico"><mat-icon>{{ a.icon }}</mat-icon></span>
          <span class="qa__label">{{ a.label }}</span>
        </button>
      }
    </div>

    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin()!" [cdkConnectedOverlayOpen]="!!open() && !!origin()"
                 [cdkConnectedOverlayPositions]="positions" (overlayOutsideClick)="close()" (detach)="close()"
                 [cdkConnectedOverlayPush]="true">
      <div class="ds-pop qa-pop" [attr.data-kind]="open()" (keydown.escape)="close()">
        @switch (open()) {
          @case ('bench') {
            <div class="qa-pop__head"><span class="ds-tile ds-tile--sm" data-tone="accent"><mat-icon>construction</mat-icon></span>
              <div><b>Abrir na Bancada</b><small>Digite o número do card</small></div><kbd>Alt B</kbd></div>
            <form class="qa-pop__row" (ngSubmit)="go()">
              <span class="qa-pop__hash">#</span>
              <input #field name="card" inputmode="numeric" autocomplete="off" placeholder="80156" [(ngModel)]="text" (ngModelChange)="digits()">
              <button class="ds-btn ds-btn--primary ds-btn--sm" type="submit" [disabled]="!valid()">Abrir <mat-icon>arrow_forward</mat-icon></button>
            </form>
            @if (recent().length) {
              <div class="qa-pop__sec">Abertos há pouco</div>
              <div class="qa-pop__chips">
                @for (c of recent(); track c.card) {
                  <button type="button" class="qa-pop__chip" (click)="text = c.card; go()"><b>#{{ c.card }}</b><span>{{ c.title }}</span></button>
                }
              </div>
            }
          }
          @case ('ask') {
            <div class="qa-pop__head"><span class="ds-tile ds-tile--sm" data-tone="blue"><mat-icon>auto_awesome</mat-icon></span>
              <div><b>Perguntar à Base Solvace</b><small>A resposta abre na Base, já processando</small></div><kbd>Alt P</kbd></div>
            <form class="qa-pop__ask" (ngSubmit)="go()">
              <textarea #field name="q" rows="3" placeholder="Ex.: como o Kaizen calcula o ganho anual?" [(ngModel)]="text"
                        (keydown.enter)="enter($event)"></textarea>
              <div class="qa-pop__foot">
                <span class="qa-pop__tip">Enter pergunta · Shift+Enter quebra a linha</span>
                <button class="ds-btn ds-btn--primary ds-btn--sm" type="submit" [disabled]="!valid()">Perguntar <mat-icon>send</mat-icon></button>
              </div>
            </form>
          }
          @case ('card') {
            <div class="qa-pop__head"><span class="ds-tile ds-tile--sm" data-tone="teal"><mat-icon>search</mat-icon></span>
              <div><b>Consultar card</b><small>Abre o card do DevOps aqui mesmo</small></div><kbd>Alt K</kbd></div>
            <form class="qa-pop__row" (ngSubmit)="go()">
              <span class="qa-pop__hash">#</span>
              <input #field name="card" inputmode="numeric" autocomplete="off" placeholder="79530" [(ngModel)]="text" (ngModelChange)="digits()">
              <button class="ds-btn ds-btn--primary ds-btn--sm" type="submit" [disabled]="!valid()">Ver card <mat-icon>open_in_new</mat-icon></button>
            </form>
          }
        }
      </div>
    </ng-template>
  `,
  styles: [`
    :host { display: flex; min-width: 0; }
    .qa { display: flex; align-items: center; gap: 6px; padding: 4px; border-radius: 14px; background: rgb(var(--ink-rgb) / .04); border: 1px solid var(--ds-border); }
    .qa__btn {
      --tone: var(--ds-accent);
      display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px 0 5px; border: 0; border-radius: 10px; cursor: pointer;
      background: none; color: var(--ds-text-1); font: inherit; font-size: 13.5px; font-weight: 600; white-space: nowrap;
      transition: background-color var(--ds-dur-1) ease, transform var(--ds-dur-1) ease;
    }
    .qa__btn:hover, .qa__btn.on { background: rgb(var(--ink-rgb) / .08); }
    .qa__btn:active { transform: scale(.97); }
    .qa__ico { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center;
      background: linear-gradient(145deg, color-mix(in srgb, var(--tone) 36%, var(--ds-surface-2)), color-mix(in srgb, var(--tone) 12%, var(--ds-surface-0)));
      box-shadow: var(--ds-inset-strong); color: color-mix(in srgb, var(--tone) 80%, var(--ds-text-1)); }
    .qa__ico mat-icon { font-size: 18px; width: 18px; height: 18px; }
    @media (max-width: 1280px) { .qa__label { display: none; } .qa__btn { padding: 0 4px; } }
    @media (max-width: 576px) { .qa { display: none; } }

    .qa-pop { width: 380px; padding: 14px; }
    .qa-pop[data-kind='ask'] { width: 460px; }
    .qa-pop__head { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
    .qa-pop__head b { display: block; font-size: 14.5px; }
    .qa-pop__head small { display: block; font-size: 12.5px; color: var(--ds-text-3); }
    .qa-pop__head kbd { margin-left: auto; padding: 2px 7px; border-radius: 6px; border: 1px solid var(--ds-border-2); background: rgb(var(--ink-rgb) / .05); font: 600 11px var(--ds-font); color: var(--ds-text-3); }
    .qa-pop__row { display: flex; align-items: center; gap: 8px; padding: 4px 4px 4px 12px; border-radius: 12px; background: var(--ds-surface-input); border: 1px solid var(--ds-border-2); }
    .qa-pop__row:focus-within, .qa-pop__ask textarea:focus { border-color: color-mix(in srgb, var(--ds-accent) 65%, transparent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ds-accent) 18%, transparent); }
    .qa-pop__hash { font-size: 18px; font-weight: 700; color: var(--ds-text-3); }
    .qa-pop__row input { flex: 1; min-width: 0; height: 36px; border: 0; outline: 0; background: none; color: var(--ds-text-1); font: 600 18px var(--ds-font); font-variant-numeric: tabular-nums; letter-spacing: .02em; }
    .qa-pop__ask textarea { width: 100%; box-sizing: border-box; resize: none; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--ds-border-2); outline: 0;
      background: var(--ds-surface-input); color: var(--ds-text-1); font: 14.5px/1.45 var(--ds-font); }
    .qa-pop__foot { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; }
    .qa-pop__tip { font-size: 12px; color: var(--ds-text-3); }
    .qa-pop__sec { margin: 14px 2px 6px; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--ds-text-3); }
    .qa-pop__chips { display: flex; flex-direction: column; gap: 4px; }
    .qa-pop__chip { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 0; border-radius: 10px; background: none; color: var(--ds-text-1); font: inherit; font-size: 13px; text-align: left; cursor: pointer; min-width: 0; }
    .qa-pop__chip:hover { background: rgb(var(--ink-rgb) / .07); }
    .qa-pop__chip b { flex: none; font-variant-numeric: tabular-nums; }
    .qa-pop__chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ds-text-2); }
  `],
})
export class QuickActionsComponent {
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly tabs = inject(TabsService);
  private readonly field = viewChild<ElementRef<HTMLInputElement | HTMLTextAreaElement>>('field');

  readonly actions = ACTIONS;
  readonly open = signal<QuickKind | null>(null);
  readonly origin = signal<CdkOverlayOrigin | null>(null);
  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 10 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 10 },
  ];
  text = '';

  /** Cards das abas abertas, para reabrir com um clique. */
  readonly recent = computed(() => this.tabs.tabs().filter((t) => !!t.card).slice(-4).reverse()
    .map((t) => ({ card: t.card as string, title: t.label || t.title })));

  private origins = new Map<QuickKind, CdkOverlayOrigin>();

  toggle(kind: QuickKind, origin: CdkOverlayOrigin): void {
    this.origins.set(kind, origin);
    if (this.open() === kind) { this.close(); return; }
    this.text = '';
    this.origin.set(origin);
    this.open.set(kind);
    setTimeout(() => this.field()?.nativeElement.focus(), 30);
  }

  close(): void { this.open.set(null); }

  digits(): void { this.text = (this.text || '').replace(/\D/g, '').slice(0, 7); }

  valid(): boolean {
    const t = (this.text || '').trim();
    return this.open() === 'ask' ? t.length >= 3 : /^\d{3,7}$/.test(t);
  }

  enter(event: Event): void {
    if ((event as KeyboardEvent).shiftKey) return;
    event.preventDefault();
    this.go();
  }

  async go(): Promise<void> {
    const kind = this.open();
    const t = (this.text || '').trim();
    if (!kind || !this.valid()) return;
    this.close();
    if (kind === 'bench') await this.router.navigate(['/auth/workbench'], { queryParams: { card: t } });
    else if (kind === 'ask') await this.router.navigate(['/auth/architecture'], { queryParams: { ask: t } });
    else {
      const { openDevOpsCardDialog } = await import('../devops/devops-card-dialog.component');
      openDevOpsCardDialog(this.dialog, { cardId: t, context: 'workbench' });
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const kind: QuickKind | null = e.code === 'KeyB' ? 'bench' : e.code === 'KeyP' ? 'ask' : e.code === 'KeyK' ? 'card' : null;
    const origin = kind ? this.origins.get(kind) : null;
    if (!kind) return;
    e.preventDefault();
    const host = document.querySelectorAll<HTMLElement>('app-quick-actions .qa__btn')[ACTIONS.findIndex((a) => a.kind === kind)];
    if (origin) this.toggle(kind, origin); else host?.click();
  }
}
