import { DestroyRef, Directive, ElementRef, afterNextRender, effect, inject, input, output, untracked } from '@angular/core';
import { escapeHtml, workRefSpans } from '../../helpers/markdown-ext';
import { WorkRefTitlesService } from '../work-items/work-ref-titles.service';

/** Estilos do campo que mudam onde cada letra cai (a camada de trás copia todos). */
const MIRRORED = [
  'boxSizing', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'textIndent',
  'wordSpacing', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
  'borderBottomWidth', 'borderLeftWidth', 'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius',
] as const;

/** Clique num `#123` destacado do compositor. */
export interface WorkRefClick {
  number: number;
  /** O trecho destacado (âncora do popover). */
  anchor: HTMLElement;
}

/**
 * `#123` (e o `#123 Título` que a lista do `#` insere) destacado como link dentro do campo da mensagem: uma camada atrás
 * do `<textarea>` repete o texto (transparente) com os trechos marcados; o clique dentro de um trecho avisa
 * `(workRefClick)` (a conversa abre o popover do item). O campo continua um `<textarea>` comum — digitar, colar e o
 * cursor não mudam.
 *
 * Uso: `<textarea [appWorkRefHighlight]="draft" [workRefCard]="card" (workRefClick)="...">`.
 */
@Directive({
  selector: 'textarea[appWorkRefHighlight]',
  standalone: true,
  host: {
    '(scroll)': 'syncScroll()',
    '(click)': 'onClick()',
    '(mousemove)': 'onHover($event)',
    '(mouseleave)': 'setPointer(false)',
  },
})
export class WorkRefHighlightDirective {
  /** O texto do campo (o mesmo do `ngModel`). */
  readonly text = input<string | null | undefined>('', { alias: 'appWorkRefHighlight' });
  /** Card da conversa (títulos dos itens dele numa chamada só). */
  readonly card = input<string | null | undefined>(null, { alias: 'workRefCard' });
  readonly workRefClick = output<WorkRefClick>();

  private el = inject<ElementRef<HTMLTextAreaElement>>(ElementRef).nativeElement;
  private titles = inject(WorkRefTitlesService);
  private mirror: HTMLDivElement | null = null;
  private spans: { start: number; end: number; number: number }[] = [];
  private resize?: ResizeObserver;
  private pointer = false;

  constructor() {
    afterNextRender(() => {
      const box = this.el;
      const parent = box.parentElement;
      if (!parent) return;
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      const mirror = document.createElement('div');
      mirror.className = 'wi-mirror';
      mirror.setAttribute('aria-hidden', 'true');
      parent.insertBefore(mirror, box);
      this.mirror = mirror;
      // O fundo do campo passa para a camada de trás (senão cobriria os destaques); o campo fica por cima.
      const bg = getComputedStyle(box).backgroundColor;
      mirror.style.backgroundColor = bg;
      box.style.backgroundColor = 'transparent';
      if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
      this.resize = new ResizeObserver(() => this.layout());
      this.resize.observe(box);
      this.resize.observe(parent);
      this.render();
    });

    effect(() => {
      this.text();
      this.titles.changes();
      untracked(() => this.render());
    });

    inject(DestroyRef).onDestroy(() => {
      this.resize?.disconnect();
      this.mirror?.remove();
    });
  }

  /** Redesenha os destaques (texto ou títulos mudaram). */
  private render(): void {
    const mirror = this.mirror;
    if (!mirror) return;
    const text = this.text() ?? this.el.value ?? '';
    const spans = workRefSpans(text, (n) => this.titles.title(n));
    this.spans = spans;
    const missing = spans.filter((s) => this.titles.title(s.number) === undefined).map((s) => s.number);
    if (missing.length) void this.titles.request(missing, this.card());
    let html = '';
    let at = 0;
    spans.forEach((s, i) => {
      html += escapeHtml(text.slice(at, s.start));
      html += `<mark class="wi-mirror__ref${s.titled ? ' wi-mirror__ref--titled' : ''}" data-i="${i}">${escapeHtml(text.slice(s.start, s.end))}</mark>`;
      at = s.end;
    });
    // Linha vazia no fim (Shift+Enter) também ocupa altura no campo.
    html += `${escapeHtml(text.slice(at))}​`;
    mirror.innerHTML = html;
    this.layout();
  }

  /** Mesma caixa, fonte e quebra de linha do campo, na mesma posição. */
  private layout(): void {
    const mirror = this.mirror;
    if (!mirror) return;
    const box = this.el;
    const cs = getComputedStyle(box);
    for (const k of MIRRORED) mirror.style[k] = cs[k];
    const scrollbar = box.offsetWidth - box.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    mirror.style.paddingRight = `${parseFloat(cs.paddingRight) + Math.max(0, scrollbar)}px`;
    mirror.style.top = `${box.offsetTop}px`;
    mirror.style.left = `${box.offsetLeft}px`;
    mirror.style.width = `${box.offsetWidth}px`;
    mirror.style.height = `${box.offsetHeight}px`;
    this.syncScroll();
  }

  syncScroll(): void {
    if (this.mirror) this.mirror.scrollTop = this.el.scrollTop;
  }

  /** Clique (sem seleção) dentro de um `#123` destacado → avisa quem hospeda. */
  onClick(): void {
    const box = this.el;
    if (box.selectionStart !== box.selectionEnd) return;
    const caret = box.selectionStart ?? 0;
    const i = this.spans.findIndex((s) => caret > s.start && caret < s.end);
    const anchor = i >= 0 ? this.mirror?.querySelector<HTMLElement>(`mark[data-i="${i}"]`) : null;
    if (anchor) this.workRefClick.emit({ number: this.spans[i].number, anchor });
  }

  /** Mãozinha sobre os trechos destacados (o campo continua com o cursor de texto no resto). */
  onHover(event: MouseEvent): void {
    const marks = this.mirror?.querySelectorAll<HTMLElement>('mark') ?? [];
    let over = false;
    for (const m of Array.from(marks)) {
      for (const r of Array.from(m.getClientRects())) {
        if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) { over = true; break; }
      }
      if (over) break;
    }
    this.setPointer(over);
  }

  setPointer(on: boolean): void {
    if (on === this.pointer) return;
    this.pointer = on;
    this.el.style.cursor = on ? 'pointer' : '';
  }
}
