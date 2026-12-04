import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { EMPTY, Subject, catchError, map, of, switchMap, tap, timer } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatorService } from '../../services/translator.service';
import {
  AUTO, LANGUAGES, MAX_CHARS, TYPING_DEBOUNCE_MS, TranslateResult, clipPreview, languageName, shouldSuggestClipboard,
  swapLanguages, textHash
} from './translator.logic';

const TARGET_KEY = 'prmake.translator.target';
const SEEN_KEY = 'prmake.translator.clipSeen';

type ClipboardPermission = 'granted' | 'prompt' | 'denied' | 'unsupported';

interface Request { text: string; source: string; target: string; now: boolean; }

type Outcome = { ok: true; result: TranslateResult } | { ok: false; message: string };

/**
 * 0119: conteúdo do tradutor da barra do topo (dentro do popover). Traduz enquanto a pessoa digita (pausa curta, a
 * tradução anterior é cancelada, repetida sai do cache); ao abrir, sugere o texto copiado que ainda não foi sugerido.
 */
@Component({
  selector: 'app-translator-panel',
  standalone: true,
  imports: [MatIconModule, MatButtonModule, MatTooltipModule],
  templateUrl: './translator-panel.component.html',
  styleUrls: ['./translator-panel.component.css'],
})
export class TranslatorPanelComponent {
  private readonly api = inject(TranslatorService);
  private readonly input = viewChild<ElementRef<HTMLTextAreaElement>>('input');

  protected readonly languages = LANGUAGES;
  protected readonly max = MAX_CHARS;
  protected readonly AUTO = AUTO;

  readonly text = signal('');
  readonly source = signal<string>(AUTO);
  readonly target = signal<string>(readStored(TARGET_KEY) ?? AUTO);
  readonly result = signal<TranslateResult | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** Texto copiado sugerido ao abrir. */
  readonly clip = signal<string | null>(null);
  /** Navegador sem leitura automática da área de transferência (Safari, Firefox): botão "Colar". */
  readonly canPaste = signal(false);
  readonly truncated = signal(false);
  readonly copied = signal(false);

  protected readonly sourceAutoLabel = computed(() => {
    const r = this.result();
    return r?.detected && r.source !== 'und' ? `Detectado: ${languageName(r.source)}` : 'Detectar idioma';
  });
  protected readonly targetAutoLabel = computed(() => {
    const r = this.result();
    return `Automático (${languageName(r && this.target() === AUTO ? r.target : 'pt')})`;
  });
  protected readonly canSwap = computed(() => !!this.text().trim() && swapLanguages(this.source(), this.target(), this.result()) !== null);
  protected readonly clipLabel = computed(() => clipPreview(this.clip() ?? ''));

  private readonly requests = new Subject<Request>();
  private pasted = false;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.requests.pipe(
      switchMap((r) => {
        if (!r.text.trim()) { this.busy.set(false); return EMPTY; }
        const hit = this.api.cached(r.text, r.source, r.target);
        if (hit) return of<Outcome>({ ok: true, result: hit });
        // Colou, trocou idioma ou Ctrl+Enter: na hora (sem nem um tique de espera); digitando: depois da pausa.
        return (r.now ? of(0) : timer(TYPING_DEBOUNCE_MS)).pipe(
          tap(() => this.busy.set(true)),
          switchMap(() => this.api.translate(r.text, r.source, r.target).pipe(
            map((result): Outcome => ({ ok: true, result })),
            catchError((e) => of<Outcome>({ ok: false, message: errorMessage(e) })),
          )),
        );
      }),
      takeUntilDestroyed(),
    ).subscribe((out) => {
      this.busy.set(false);
      if (out.ok) { this.result.set(out.result); this.error.set(null); }
      else this.error.set(out.message);
    });
  }

  /** Popover aberto: cursor na caixa de texto. */
  focus(): void {
    setTimeout(() => {
      const el = this.input()?.nativeElement;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  /**
   * Chamado no clique do botão (gesto da pessoa): lê a área de transferência e sugere o texto se ele ainda não foi
   * sugerido. O Chrome pede permissão uma vez; Safari/Firefox não leem sozinhos — ficam com o botão "Colar".
   */
  async checkClipboard(): Promise<void> {
    this.clip.set(null);
    const clipboard = navigator.clipboard;
    if (!clipboard?.readText) return;
    const permission = await clipboardPermission();
    if (permission === 'denied') return;
    if (permission === 'unsupported') { this.canPaste.set(true); return; }
    try {
      this.offer(await clipboard.readText());
    } catch {
      this.canPaste.set(true);
    }
  }

  protected useClipboard(): void {
    const c = this.clip();
    this.clip.set(null);
    if (c) this.setText(c, true);
    this.focus();
  }

  protected dismissClipboard(): void {
    this.clip.set(null);
    this.focus();
  }

  protected async pasteFromClipboard(): Promise<void> {
    try {
      const t = await navigator.clipboard.readText();
      if (t.trim()) this.setText(t, true);
      this.focus();
    } catch {
      this.error.set('Não consegui ler o texto copiado. Cole na caixa com Ctrl+V.');
    }
  }

  protected onInput(value: string): void {
    const now = this.pasted;
    this.pasted = false;
    this.truncated.set(false);
    this.text.set(value);
    if (!value.trim()) { this.result.set(null); this.error.set(null); }
    this.schedule(now);
  }

  protected onPaste(): void {
    this.pasted = true;
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.schedule(true);
    }
  }

  protected setSource(code: string): void {
    this.source.set(code);
    this.schedule(true);
  }

  protected setTarget(code: string): void {
    this.target.set(code);
    writeStored(TARGET_KEY, code === AUTO ? null : code);
    this.schedule(true);
  }

  protected swap(): void {
    const s = swapLanguages(this.source(), this.target(), this.result());
    if (!s) return;
    const translated = this.result()?.text;
    this.source.set(s.source);
    this.target.set(s.target);
    writeStored(TARGET_KEY, s.target);
    if (translated) this.text.set(translated);
    this.result.set(null);
    this.schedule(true);
    this.focus();
  }

  protected clear(): void {
    this.text.set('');
    this.result.set(null);
    this.error.set(null);
    this.truncated.set(false);
    this.schedule(true);
    this.focus();
  }

  protected async copyResult(): Promise<void> {
    const t = this.result()?.text;
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      // A tradução copiada não volta como sugestão na próxima abertura.
      writeStored(SEEN_KEY, textHash(t.trim()));
      this.copied.set(true);
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copied.set(false), 1500);
    } catch {
      this.error.set('Não consegui copiar. Selecione o texto e use Ctrl+C.');
    }
  }

  protected languageName = languageName;

  private offer(text: string): void {
    if (!shouldSuggestClipboard(text, readStored(SEEN_KEY), this.text(), this.result()?.text ?? null)) return;
    const t = text.trim();
    writeStored(SEEN_KEY, textHash(t));
    this.clip.set(t);
  }

  private setText(value: string, now: boolean): void {
    const v = value.trim();
    this.truncated.set(v.length > MAX_CHARS);
    this.text.set(v.slice(0, MAX_CHARS));
    this.schedule(now);
  }

  private schedule(now: boolean): void {
    this.requests.next({ text: this.text(), source: this.source(), target: this.target(), now });
  }
}

async function clipboardPermission(): Promise<ClipboardPermission> {
  try {
    const status = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName });
    return status.state;
  } catch {
    return 'unsupported';
  }
}

function errorMessage(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    if (typeof e.error?.message === 'string' && e.error.message) return e.error.message;
    if (e.status === 0) return 'Sem conexão com o PRMake.';
  }
  return 'Não foi possível traduzir agora. Tente de novo.';
}

function readStored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* sem armazenamento: só não lembra */ }
}
