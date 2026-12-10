import { ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { TranslatorService } from '../../services/translator.service';
import { AUTO, MAX_CHARS, TranslateResult, languageName } from '../translator/translator.logic';
import { MakoService } from '../../services/mako.service';
import { CaseChatStore } from '../../services/case-chat-store.service';
import { openMakoExpanded } from '../mako/open-mako';
import { selectionCard, quoteForChat } from './selection-menu.logic';

type View = 'menu' | 'translate';

/**
 * 0128: menu do texto selecionado — botão direito sobre um trecho (comentário da discussion, conversa, análise, feed…) troca o
 * menu do navegador por: Copiar, Traduzir (na hora, ali mesmo), Resumir com o Mako, Perguntar ao Mako, Pesquisar na Base
 * Solvace e, se o trecho for um número de card, abrir o card. Campos de texto e Shift+botão direito mantêm o menu do navegador;
 * "Abrir menu nativo" libera o próximo botão direito para ele (a página não consegue abrir o menu do navegador sozinha).
 */
@Component({
  selector: 'app-selection-menu',
  standalone: true,
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="sm ds-pop" role="menu" aria-label="Ações do texto selecionado" [style.left.px]="x()" [style.top.px]="y()"
           (keydown.escape)="close()" (mousedown)="$event.stopPropagation()" (contextmenu)="$event.preventDefault()">
        @if (view() === 'menu') {
          <div class="sm__quote" [title]="text()">“{{ preview() }}”</div>
          <button type="button" role="menuitem" class="ds-pop__item" (click)="copy(text())"><mat-icon>content_copy</mat-icon>
            <span>Copiar<small>{{ chars() }} caracteres</small></span><kbd>Ctrl C</kbd></button>
          <button type="button" role="menuitem" class="ds-pop__item" (click)="translate()" [disabled]="text().length > maxChars">
            <mat-icon>translate</mat-icon><span>Traduzir<small>{{ text().length > maxChars ? 'Trecho grande demais (máx. ' + maxChars + ')' : 'Português ↔ inglês, aqui mesmo' }}</small></span></button>
          <div class="ds-pop__sep"></div>
          <button type="button" role="menuitem" class="ds-pop__item" (click)="summarize()"><mat-icon>short_text</mat-icon>
            <span>Resumir com o Mako<small>A resposta chega na conversa</small></span></button>
          <button type="button" role="menuitem" class="ds-pop__item" (click)="askMako()"><mat-icon>chat_bubble_outline</mat-icon>
            <span>Perguntar ao Mako<small>Abre a conversa com o trecho citado</small></span></button>
          <button type="button" role="menuitem" class="ds-pop__item" (click)="askBase()"><mat-icon>auto_awesome</mat-icon>
            <span>Pesquisar na Base Solvace<small>A Base já abre respondendo</small></span></button>
          @if (card(); as c) {
            <div class="ds-pop__sep"></div>
            <button type="button" role="menuitem" class="ds-pop__item" (click)="openCard(c)"><mat-icon>style</mat-icon>
              <span>Ver o card #{{ c }}<small>Abre o card do DevOps aqui</small></span></button>
            <button type="button" role="menuitem" class="ds-pop__item" (click)="openBench(c)"><mat-icon>construction</mat-icon>
              <span>Abrir na Bancada<small>Card #{{ c }}</small></span></button>
          }
          <div class="ds-pop__sep"></div>
          <button type="button" role="menuitem" class="ds-pop__item" (click)="nativeMenu()"><mat-icon>open_in_browser</mat-icon>
            <span>Abrir menu nativo<small>Clique com o botão direito de novo (ou Shift + botão direito)</small></span></button>
        } @else {
          <div class="sm__head">
            <button type="button" class="ds-iconbtn sm__back" (click)="view.set('menu')" aria-label="Voltar"><mat-icon>arrow_back</mat-icon></button>
            <b>Tradução</b>
            @if (result(); as r) { <span class="sm__langs">{{ lang(r.source) }} → {{ lang(r.target) }}</span> }
          </div>
          @if (busy()) {
            <div class="sm__loading"><span class="sm__spin"></span>Traduzindo…</div>
          } @else if (error()) {
            <div class="sm__error">{{ error() }}</div>
          } @else if (result(); as r) {
            <div class="sm__result">{{ r.text }}</div>
            <div class="sm__actions">
              <button type="button" class="ds-btn ds-btn--sm ds-btn--primary" (click)="copy(r.text)"><mat-icon>content_copy</mat-icon>Copiar tradução</button>
              <button type="button" class="ds-btn ds-btn--sm" (click)="flip()"><mat-icon>swap_horiz</mat-icon>{{ r.target === 'en' ? 'Para português' : 'Para inglês' }}</button>
            </div>
          }
        }
      </div>
    }
  `,
  styles: [`
    :host { position: fixed; inset: 0 auto auto 0; z-index: 2000; }
    .sm { position: fixed; width: 300px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow-y: auto; box-sizing: border-box; }
    .sm .ds-pop__item { padding-top: 7px; padding-bottom: 7px; }
    .sm .ds-pop__item { position: relative; }
    .sm .ds-pop__item span { flex: 1; min-width: 0; }
    .sm .ds-pop__item:disabled { opacity: .5; cursor: default; }
    .sm kbd { font: 600 10.5px var(--ds-font); color: var(--ds-text-3); padding: 1px 6px; border-radius: 6px; border: 1px solid var(--ds-border-2); }
    .sm__quote { margin: 4px 6px 6px; padding: 6px 10px; border-left: 3px solid var(--ds-accent); border-radius: 4px; font-size: 12.5px; font-style: italic;
      color: var(--ds-text-2); background: rgb(var(--ink-rgb) / .04); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .sm__hint { padding: 6px 10px 4px; font-size: 11.5px; color: var(--ds-text-3); }
    .sm__head { display: flex; align-items: center; gap: 8px; padding: 2px 4px 8px; }
    .sm__head b { font-size: 14px; }
    .sm__back { width: 32px; height: 32px; }
    .sm__langs { margin-left: auto; font-size: 12px; color: var(--ds-text-3); }
    .sm__result { max-height: 260px; overflow: auto; padding: 10px 12px; border-radius: 10px; background: var(--ds-surface-input); border: 1px solid var(--ds-border);
      font-size: 14px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--ds-text-1); }
    .sm__actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .sm__loading, .sm__error { display: flex; align-items: center; gap: 8px; padding: 14px 10px; font-size: 13px; color: var(--ds-text-2); }
    .sm__error { color: var(--ds-red); }
    .sm__spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid color-mix(in srgb, var(--ds-accent) 30%, transparent); border-top-color: var(--ds-accent);
      animation: live-spin .8s linear infinite; }
  `],
})
export class SelectionMenuComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly translator = inject(TranslatorService);
  private readonly mako = inject(MakoService);
  private readonly store = inject(CaseChatStore);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);
  private readonly injector = inject(Injector);

  readonly maxChars = MAX_CHARS;
  readonly open = signal(false);
  readonly view = signal<View>('menu');
  readonly text = signal('');
  readonly x = signal(0);
  readonly y = signal(0);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<TranslateResult | null>(null);

  readonly chars = computed(() => this.text().length);
  readonly preview = computed(() => { const t = this.text().replace(/\s+/g, ' '); return t.length > 140 ? t.slice(0, 140) + '…' : t; });
  readonly card = computed(() => selectionCard(this.text()));

  /** "Abrir menu nativo": até esse instante, o botão direito fica com o navegador. */
  private nativeUntil = 0;

  @HostListener('document:contextmenu', ['$event'])
  onContext(e: MouseEvent): void {
    if (e.shiftKey || Date.now() < this.nativeUntil) { this.nativeUntil = 0; this.close(); return; }
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"], .ql-editor, .sm')) return;
    const sel = window.getSelection();
    const text = (sel?.toString() ?? '').trim();
    if (text.length < 2) return;
    // Só quando o clique foi sobre o trecho selecionado (clicar fora da seleção mantém o menu do navegador).
    if (sel && sel.rangeCount && !rangeContains(sel.getRangeAt(0), e.clientX, e.clientY)) return;
    e.preventDefault();
    this.text.set(text);
    this.view.set('menu');
    this.result.set(null);
    this.error.set(null);
    this.place(e.clientX, e.clientY, 0);
    this.open.set(true);
    // Mede o menu já desenhado: perto da borda de baixo/direita ele abre para cima/esquerda, sem cortar.
    const cx = e.clientX, cy = e.clientY;
    afterNextRender(() => {
      const el = (this.host.nativeElement as HTMLElement).querySelector('.sm') as HTMLElement | null;
      if (el) this.place(cx, cy, el.offsetHeight);
    }, { injector: this.injector });
  }

  @HostListener('document:mousedown') onDown(): void { if (this.open()) this.close(); }
  @HostListener('document:keydown.escape') onEsc(): void { this.close(); }
  @HostListener('window:resize') onResize(): void { this.close(); }
  @HostListener('document:scroll') onScroll(): void { if (this.view() === 'menu') this.close(); }

  close(): void { this.open.set(false); }

  /** A página não abre o menu do navegador sozinha: libera o próximo botão direito (5 s) para ele. */
  nativeMenu(): void {
    this.nativeUntil = Date.now() + 5000;
    this.close();
    this.snack.open('Clique com o botão direito de novo para abrir o menu do navegador.', undefined, { duration: 3500 });
  }

  async copy(text: string): Promise<void> {
    try { await navigator.clipboard.writeText(text); this.snack.open('Copiado.', undefined, { duration: 1800 }); }
    catch { this.snack.open('Não consegui copiar — use Ctrl+C.', 'Ok', { duration: 3000 }); }
    this.close();
  }

  translate(target: string = AUTO): void {
    this.view.set('translate');
    this.busy.set(true);
    this.error.set(null);
    this.translator.translate(this.text(), AUTO, target).subscribe({
      next: (r) => { this.result.set(r); this.busy.set(false); },
      error: (err) => { this.busy.set(false); this.error.set(err?.error?.message || err?.error?.detail || 'Não consegui traduzir agora.'); },
    });
  }

  flip(): void { this.translate(this.result()?.target === 'en' ? 'pt' : 'en'); }

  lang(code: string): string { return languageName(code); }

  summarize(): void {
    this.toMako(`Resuma este trecho em poucas linhas, em português:\n\n${quoteForChat(this.text())}`, true);
  }

  askMako(): void {
    this.toMako(`${quoteForChat(this.text())}\n\n`, false);
  }

  askBase(): void {
    const q = this.text().replace(/\s+/g, ' ').slice(0, 500);
    this.close();
    void this.router.navigate(['/auth/architecture'], { queryParams: { ask: q } });
  }

  async openCard(card: string): Promise<void> {
    this.close();
    const { openDevOpsCardDialog } = await import('../devops/devops-card-dialog.component');
    openDevOpsCardDialog(this.dialog, { cardId: card, context: 'workbench' });
  }

  openBench(card: string): void {
    this.close();
    void this.router.navigate(['/auth/workbench'], { queryParams: { card } });
  }

  /** Leva o trecho para a conversa com o Mako: enviado (resumir) ou no campo, para a pessoa completar (perguntar). */
  private toMako(text: string, send: boolean): void {
    const key = this.mako.state()?.key;
    this.close();
    if (!key) { this.snack.open('O Mako ainda está carregando — tente de novo em instantes.', 'Ok', { duration: 3000 }); return; }
    if (send) this.store.send(key, text);
    else this.store.room(key).draft.text = text;
    void openMakoExpanded(this.dialog, null, 'conversa');
  }

  /** Abre no ponto do clique sem sair da tela. */
  private place(cx: number, cy: number, height: number): void {
    const w = 300, m = 8;
    this.x.set(Math.max(m, cx + w + m > window.innerWidth ? cx - w : cx));
    this.y.set(Math.max(m, cy + height + m > window.innerHeight ? Math.max(m, cy - height) : cy));
  }
}

function rangeContains(range: Range, x: number, y: number): boolean {
  for (const r of Array.from(range.getClientRects())) {
    if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) return true;
  }
  return false;
}
