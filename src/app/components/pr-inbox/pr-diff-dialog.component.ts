import { Component, ElementRef, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { WORK_DIALOG_STYLES } from '../work-items/work-dialog.styles';
import { WORK_DIALOG_PANEL } from '../work-items/work-dialog-config';
import { DiffLine, SplitRow, parsePatch, splitRows } from '../../helpers/unified-diff';
import { highlightLines, normalizeLanguage } from '../../helpers/code-highlight';
import { PrAction, PrTarget } from '../../services/pr-inbox.service';
import { PrActionsComponent } from './pr-actions.component';

export interface PrDiffDialogData {
  pr: PrTarget & { author?: string | null };
  /** Mostra o botão de ações (Aprovar ▾) no rodapé. */
  actions?: boolean;
}

export interface PrDiffDialogResult { action: PrAction; }

interface CompareFile { filename: string; status: string; additions: number; deletions: number; patch?: string | null; blobUrl?: string | null; }
interface CompareResponse { htmlUrl?: string | null; totalCommits?: number; files?: CompareFile[]; error?: string | null; }

interface ViewFile {
  file: CompareFile;
  lines: DiffLine[];
  html: string[];
  split: SplitRow[];
}

/** Arquivos com mais linhas que isto começam recolhidos (abrir é um clique). */
const COLLAPSE_OVER = 800;
/** Linhas desenhadas por arquivo antes do "Mostrar o restante". */
const MAX_ROWS = 1500;

const STATUS: Record<string, { icon: string; label: string; tone: 'add' | 'del' | 'mod' }> = {
  added: { icon: 'add_box', label: 'Arquivo novo', tone: 'add' },
  removed: { icon: 'indeterminate_check_box', label: 'Arquivo removido', tone: 'del' },
  renamed: { icon: 'drive_file_rename_outline', label: 'Renomeado', tone: 'mod' },
  modified: { icon: 'edit_square', label: 'Alterado', tone: 'mod' }
};

/**
 * Diff de um PR em tela grande, para ler código: arquivos à esquerda (com filtro e +/−), código com destaque de sintaxe e números
 * de linha, vista unificada ou lado a lado, recolher/expandir e "visto" por arquivo; no rodapé, as ações do PR (Aprovar ▾) com
 * as regras do GitHub. O diff vem do compare do GitHub (base...head), com a integração de quem abre.
 */
@Component({
  selector: 'app-pr-diff-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatTooltipModule, PrActionsComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg pdd">
      <header class="wi-dlg__head">
        <mat-icon class="pdd__ico">difference</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">{{ data.pr.title || ('PR #' + data.pr.number) }}</span>
          <span class="wi-dlg__sub">
            <b>{{ short(data.pr.repository) }} #{{ data.pr.number }}</b>
            @if (data.pr.source && data.pr.target) { <code>{{ data.pr.source }} → {{ data.pr.target }}</code> }
            @if (data.pr.author) { <span>por {{ data.pr.author }}</span> }
            @if (files().length) {
              <span>{{ files().length }} arquivo{{ files().length === 1 ? '' : 's' }}
                <b class="pdd__add">+{{ totals().additions }}</b> <b class="pdd__del">−{{ totals().deletions }}</b></span>
              @if (viewedCount()) { <span>{{ viewedCount() }}/{{ files().length }} vistos</span> }
            }
          </span>
        </div>
        <div class="pdd__view" role="radiogroup" aria-label="Vista do diff">
          <button type="button" role="radio" [attr.aria-checked]="mode() === 'unified'" [class.on]="mode() === 'unified'" (click)="mode.set('unified')"
                  matTooltip="Unificado"><mat-icon>view_agenda</mat-icon></button>
          <button type="button" role="radio" [attr.aria-checked]="mode() === 'split'" [class.on]="mode() === 'split'" (click)="mode.set('split')"
                  matTooltip="Lado a lado"><mat-icon>vertical_split</mat-icon></button>
        </div>
        <button mat-icon-button type="button" class="pdd__side-toggle" (click)="side.set(!side())" [matTooltip]="side() ? 'Esconder os arquivos' : 'Mostrar os arquivos'"
                aria-label="Lista de arquivos"><mat-icon>{{ side() ? 'left_panel_close' : 'left_panel_open' }}</mat-icon></button>
        @if (data.pr.url) {
          <a mat-icon-button [href]="data.pr.url + '/files'" target="_blank" rel="noopener" matTooltip="Abrir no GitHub" aria-label="Abrir no GitHub"><mat-icon>open_in_new</mat-icon></a>
        }
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="pdd__main">
        @if (side() && files().length > 1) {
          <nav class="pdd__side" aria-label="Arquivos do PR">
            <input class="wi-input pdd__filter" type="search" placeholder="Filtrar arquivos" [value]="filter()" (input)="filter.set($any($event.target).value)" aria-label="Filtrar arquivos">
            <ul>
              @for (f of shownFiles(); track f.file.filename) {
                <li>
                  <button type="button" class="pdd__fbtn" [class.pdd__fbtn--seen]="viewed().has(f.file.filename)" (click)="goTo(f.file.filename)" [title]="f.file.filename">
                    <mat-icon class="pdd__st pdd__st--{{ look(f.file).tone }}">{{ look(f.file).icon }}</mat-icon>
                    <span class="pdd__fname"><b>{{ base(f.file.filename) }}</b><small>{{ dir(f.file.filename) }}</small></span>
                    <span class="pdd__fstat"><b class="pdd__add">+{{ f.file.additions }}</b><b class="pdd__del">−{{ f.file.deletions }}</b></span>
                  </button>
                </li>
              } @empty { <li class="wi-muted pdd__none">Nenhum arquivo com esse nome.</li> }
            </ul>
          </nav>
        }

        <div class="pdd__code" #scroller>
          @switch (state()) {
            @case ('loading') { <p class="pdd__state"><mat-icon class="wi-spin">progress_activity</mat-icon>Abrindo o diff no GitHub…</p> }
            @case ('error') {
              <div class="pdd__state pdd__state--bad" role="alert"><mat-icon>cloud_off</mat-icon><span>{{ error() }}</span>
                <button mat-button type="button" (click)="load()">Tentar de novo</button></div>
            }
            @case ('empty') { <p class="pdd__state"><mat-icon>difference</mat-icon>Nenhuma alteração entre as branches.</p> }
            @default {
              @if (files().length > 1) {
                <div class="pdd__bulk">
                  <button type="button" class="pdd__link" (click)="setAll(true)">Expandir tudo</button>
                  <button type="button" class="pdd__link" (click)="setAll(false)">Recolher tudo</button>
                </div>
              }
              @for (f of files(); track f.file.filename) {
                <section class="pdf" [attr.id]="anchor(f.file.filename)">
                  <header class="pdf__head">
                    <button type="button" class="pdf__toggle" (click)="toggle(f.file.filename)" [attr.aria-expanded]="isOpen(f.file.filename)">
                      <mat-icon>{{ isOpen(f.file.filename) ? 'expand_more' : 'chevron_right' }}</mat-icon>
                    </button>
                    <mat-icon class="pdd__st pdd__st--{{ look(f.file).tone }}" [matTooltip]="look(f.file).label">{{ look(f.file).icon }}</mat-icon>
                    <span class="pdf__path" (click)="toggle(f.file.filename)">{{ f.file.filename }}</span>
                    <span class="pdd__fstat"><b class="pdd__add">+{{ f.file.additions }}</b><b class="pdd__del">−{{ f.file.deletions }}</b></span>
                    <label class="pdf__seen"><input type="checkbox" [checked]="viewed().has(f.file.filename)" (change)="markViewed(f.file.filename)"> Visto</label>
                  </header>
                  @if (isOpen(f.file.filename)) {
                    @if (!f.lines.length) {
                      <p class="pdf__none">Sem diff de texto (binário, renomeado sem mudança ou grande demais) —
                        @if (f.file.blobUrl) { <a [href]="f.file.blobUrl" target="_blank" rel="noopener">ver no GitHub</a> } @else { veja no GitHub }.</p>
                    } @else {
                      <div class="pdf__body">
                        @if (mode() === 'unified') {
                          <table class="pdt" role="presentation">
                            @for (l of rowsOf(f); track $index; let i = $index) {
                              @if (l.type === 'info') {
                                <tr class="pdt__info"><td colspan="3">{{ l.content }}</td></tr>
                              } @else {
                                <tr class="pdt__r pdt__r--{{ l.type }}">
                                  <td class="pdt__n">{{ l.oldLineNumber ?? '' }}</td>
                                  <td class="pdt__n">{{ l.newLineNumber ?? '' }}</td>
                                  <td class="pdt__c"><span class="pdt__sign">{{ sign(l) }}</span><span [innerHTML]="f.html[i]"></span></td>
                                </tr>
                              }
                            }
                          </table>
                        } @else {
                          <table class="pdt pdt--split" role="presentation">
                            <colgroup><col class="pdt__ncol"><col><col class="pdt__ncol"><col></colgroup>
                            @for (r of splitOf(f); track $index) {
                              @if (r.info !== undefined) {
                                <tr class="pdt__info"><td colspan="4">{{ f.lines[r.info].content }}</td></tr>
                              } @else {
                                <tr class="pdt__r">
                                  <td class="pdt__n">{{ r.left !== undefined ? f.lines[r.left].oldLineNumber : '' }}</td>
                                  <td [class]="cls(f, r.left, 'deletion')">@if (r.left !== undefined) {<span class="pdt__sign">{{ sign(f.lines[r.left]) }}</span><span [innerHTML]="f.html[r.left]"></span>}</td>
                                  <td class="pdt__n">{{ r.right !== undefined ? f.lines[r.right].newLineNumber : '' }}</td>
                                  <td [class]="cls(f, r.right, 'addition')">@if (r.right !== undefined) {<span class="pdt__sign">{{ sign(f.lines[r.right]) }}</span><span [innerHTML]="f.html[r.right]"></span>}</td>
                                </tr>
                              }
                            }
                          </table>
                        }
                      </div>
                      @if (hidden(f); as n) {
                        <button type="button" class="pdd__link pdf__more" (click)="showAll(f.file.filename)">Mostrar o restante ({{ n }} linha{{ n === 1 ? '' : 's' }})</button>
                      }
                    }
                  }
                </section>
              }
            }
          }
        </div>
      </div>

      @if (data.actions !== false) {
        <footer class="wi-dlg__foot">
          @if (data.pr.rules?.summary; as s) { <small class="pdd__rule"><mat-icon>shield</mat-icon>{{ s }}</small> }
          <span class="wi-dlg__spacer"></span>
          <button mat-button mat-dialog-close>Fechar</button>
          <app-pr-actions [pr]="data.pr" (done)="acted($event)"></app-pr-actions>
        </footer>
      }
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .pdd { --pdd-add: var(--lt-2ea043, #2ea043); --pdd-del: var(--lt-e5534b, #e5534b); height: 100%; }
    .pdd__ico { color: var(--lt-a371f7, #a371f7); flex: none; }
    .pdd__add { color: color-mix(in srgb, var(--pdd-add) 85%, var(--mat-sys-on-surface)); font-weight: 600; }
    .pdd__del { color: color-mix(in srgb, var(--pdd-del) 85%, var(--mat-sys-on-surface)); font-weight: 600; }
    .pdd__view { display: inline-flex; border: 1px solid var(--cc-surface-border-strong, rgba(127,127,127,.3)); border-radius: 8px; overflow: hidden; flex: none; }
    .pdd__view button { border: 0; background: none; color: var(--cc-text-2); width: 34px; height: 28px; display: grid; place-items: center; cursor: pointer; }
    .pdd__view button.on { background: rgb(var(--ink-rgb, 127 127 127) / .16); color: var(--mat-sys-on-surface); }
    .pdd__view mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .pdd__main { flex: 1; min-height: 0; display: flex; }
    .pdd__side { width: 280px; flex: none; display: flex; flex-direction: column; gap: 6px; padding: 10px 8px; border-right: 1px solid var(--cc-surface-border, rgba(127,127,127,.18));
      overflow: auto; background: var(--surface-1, #262b33); }
    .pdd__side ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
    .pdd__filter { flex: none; }
    .pdd__fbtn { width: 100%; display: flex; align-items: center; gap: 6px; padding: 5px 6px; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit;
      text-align: left; cursor: pointer; }
    .pdd__fbtn:hover { background: rgb(var(--ink-rgb, 127 127 127) / .1); }
    .pdd__fbtn--seen { opacity: .55; }
    .pdd__fname { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
    .pdd__fname b { font-weight: 600; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pdd__fname small { font-size: 10.5px; color: var(--cc-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
    .pdd__fstat { display: inline-flex; gap: 5px; font-size: 11.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .pdd__none { padding: 8px; font-size: 12px; }
    .pdd__st { font-size: 16px; width: 16px; height: 16px; flex: none; }
    .pdd__st--add { color: color-mix(in srgb, var(--pdd-add) 85%, var(--mat-sys-on-surface)); }
    .pdd__st--del { color: color-mix(in srgb, var(--pdd-del) 85%, var(--mat-sys-on-surface)); }
    .pdd__st--mod { color: var(--lt-d29922, #d29922); }
    .pdd__code { flex: 1; min-width: 0; overflow: auto; padding: 10px 14px 16px; display: flex; flex-direction: column; gap: 10px; scroll-behavior: smooth; }
    .pdd__state { display: flex; align-items: center; gap: 8px; margin: 0; padding: 18px; color: var(--cc-text-2); }
    .pdd__state--bad mat-icon { color: var(--pdd-del); }
    .pdd__bulk { display: flex; gap: 14px; }
    .pdd__link { background: none; border: 0; padding: 0; font: inherit; font-size: 12px; color: var(--mat-sys-primary); cursor: pointer; }
    .pdd__link:hover { text-decoration: underline; }
    .pdd__rule { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--cc-text-2); }
    .pdd__rule mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .pdf { border: 1px solid var(--cc-surface-border-strong, rgba(127,127,127,.3)); border-radius: 10px; scroll-margin-top: 4px; flex: none; }
    .pdf__head { position: sticky; top: -10px; z-index: 1; display: flex; align-items: center; gap: 6px; padding: 6px 10px 6px 4px;
      background: var(--surface-2, #2e343f); border-radius: 10px 10px 0 0; border-bottom: 1px solid var(--cc-surface-border, rgba(127,127,127,.18)); }
    .pdf__toggle { border: 0; background: none; color: var(--cc-text-2); cursor: pointer; display: grid; place-items: center; width: 24px; height: 24px; }
    .pdf__path { flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; overflow-wrap: anywhere; cursor: pointer; }
    .pdf__seen { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--cc-text-2); cursor: pointer; padding-left: 8px;
      border-left: 1px solid var(--cc-surface-border, rgba(127,127,127,.18)); }
    .pdf__none { margin: 0; padding: 10px 12px; font-size: 12.5px; color: var(--cc-text-3); }
    .pdf__body { overflow-x: auto; background: var(--surface-input, #1a1f28); border-radius: 0 0 10px 10px; }
    .pdf__more { display: block; padding: 8px 12px; }
    .pdt { border-collapse: collapse; width: 100%; font-family: ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, monospace; font-size: 12.5px; line-height: 20px; }
    .pdt--split { table-layout: fixed; }
    .pdt--split .pdt__ncol { width: 52px; }
    .pdt__n { width: 52px; min-width: 44px; padding: 0 8px; text-align: right; color: var(--cc-text-3); user-select: none; vertical-align: top; font-variant-numeric: tabular-nums;
      white-space: nowrap; }
    .pdt__c { padding: 0 12px 0 4px; white-space: pre; color: var(--mat-sys-on-surface); }
    .pdt--split .pdt__c { white-space: pre-wrap; overflow-wrap: anywhere; }
    .pdt__sign { display: inline-block; width: 14px; user-select: none; color: var(--cc-text-3); }
    .pdt__r--addition, .pdt__c.is-add { background: color-mix(in srgb, var(--pdd-add) 15%, transparent); }
    .pdt__r--addition .pdt__n { background: color-mix(in srgb, var(--pdd-add) 22%, transparent); }
    .pdt__r--deletion, .pdt__c.is-del { background: color-mix(in srgb, var(--pdd-del) 15%, transparent); }
    .pdt__r--deletion .pdt__n { background: color-mix(in srgb, var(--pdd-del) 22%, transparent); }
    .pdt__c.is-empty { background: rgb(var(--ink-rgb, 127 127 127) / .06); }
    .pdt__info td { padding: 4px 12px; color: var(--cc-text-2); background: color-mix(in srgb, var(--mat-sys-primary) 9%, transparent); font-size: 12px; }
    .pdd .hl-k { color: var(--lt-ff7b72, #ff7b72); }
    .pdd .hl-s { color: var(--lt-a5d6ff, #a5d6ff); }
    .pdd .hl-c { color: var(--lt-8b949e, #8b949e); font-style: italic; }
    .pdd .hl-n { color: var(--lt-79c0ff, #79c0ff); }
    .pdd .hl-t { color: var(--lt-7ee787, #7ee787); }
    .pdd .hl-a { color: var(--lt-d2a8ff, #d2a8ff); }
    .pdd .hl-d { color: var(--lt-ffa657, #ffa657); font-weight: 600; }
    @media (max-width: 900px) { .pdd__side { position: absolute; z-index: 3; top: 54px; bottom: 52px; left: 0; box-shadow: 4px 0 18px rgb(0 0 0 / .3); } .pdd__main { position: relative; } }
  `]
})
export class PrDiffDialogComponent {
  readonly data = inject<PrDiffDialogData>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<PrDiffDialogComponent, PrDiffDialogResult>>(MatDialogRef);
  private http = inject(HttpClient);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly state = signal<'loading' | 'ready' | 'empty' | 'error'>('loading');
  readonly error = signal('');
  readonly files = signal<ViewFile[]>([]);
  readonly mode = signal<'unified' | 'split'>(readMode());
  readonly side = signal(typeof window === 'undefined' || window.innerWidth > 900);
  readonly filter = signal('');
  readonly opened = signal<ReadonlySet<string>>(new Set());
  readonly viewed = signal<ReadonlySet<string>>(new Set());
  readonly expanded = signal<ReadonlySet<string>>(new Set());

  readonly totals = computed(() => this.files().reduce((a, f) => ({ additions: a.additions + (f.file.additions ?? 0), deletions: a.deletions + (f.file.deletions ?? 0) }), { additions: 0, deletions: 0 }));
  readonly viewedCount = computed(() => this.viewed().size);
  readonly shownFiles = computed(() => {
    const q = this.filter().trim().toLowerCase();
    return q ? this.files().filter((f) => f.file.filename.toLowerCase().includes(q)) : this.files();
  });

  constructor() {
    void this.load();
    // A vista escolhida fica para a próxima vez.
    this.ref.afterClosed().subscribe(() => { try { localStorage.setItem('pr-diff-mode', this.mode()); } catch { /* sem storage */ } });
  }

  async load(): Promise<void> {
    this.state.set('loading');
    const pr = this.data.pr;
    try {
      const params = new HttpParams().set('base', pr.target ?? '').set('head', pr.source ?? '').set('repository', pr.repository);
      const d = await firstValueFrom(this.http.get<CompareResponse>(`${environment.apiUrl}GitHub/compare`, { params }));
      const files = (d.files ?? []).map((file) => toView(file));
      this.files.set(files);
      this.opened.set(new Set(files.filter((f) => f.lines.length <= COLLAPSE_OVER).map((f) => f.file.filename)));
      this.state.set(files.length ? 'ready' : 'empty');
    } catch (e: any) {
      this.error.set(e?.error?.error ?? 'Não consegui abrir o diff no GitHub agora — a branch pode ter sido apagada ou o seu GitHub não tem acesso.');
      this.state.set('error');
    }
  }

  short(repo: string): string { return repo.includes('/') ? repo.slice(repo.lastIndexOf('/') + 1) : repo; }
  base(path: string): string { return path.slice(path.lastIndexOf('/') + 1); }
  dir(path: string): string { const i = path.lastIndexOf('/'); return i > 0 ? path.slice(0, i) : ''; }
  look(f: CompareFile) { return STATUS[f.status] ?? STATUS['modified']; }
  anchor(path: string): string { return 'pdf-' + path.replace(/[^a-zA-Z0-9_-]/g, '_'); }
  isOpen(path: string): boolean { return this.opened().has(path); }

  sign(l: DiffLine): string {
    return l.type === 'addition' ? '+' : l.type === 'deletion' ? '−' : ' ';
  }

  cls(f: ViewFile, i: number | undefined, kind: 'addition' | 'deletion'): string {
    if (i === undefined) return 'pdt__c pdt__half is-empty';
    return 'pdt__c pdt__half' + (f.lines[i].type === kind ? (kind === 'addition' ? ' is-add' : ' is-del') : '');
  }

  rowsOf(f: ViewFile): DiffLine[] {
    return this.expanded().has(f.file.filename) || f.lines.length <= MAX_ROWS ? f.lines : f.lines.slice(0, MAX_ROWS);
  }

  splitOf(f: ViewFile): SplitRow[] {
    return this.expanded().has(f.file.filename) || f.split.length <= MAX_ROWS ? f.split : f.split.slice(0, MAX_ROWS);
  }

  hidden(f: ViewFile): number {
    if (this.expanded().has(f.file.filename)) return 0;
    const total = this.mode() === 'unified' ? f.lines.length : f.split.length;
    return Math.max(0, total - MAX_ROWS);
  }

  showAll(path: string): void { this.expanded.set(new Set([...this.expanded(), path])); }

  toggle(path: string): void {
    const next = new Set(this.opened());
    if (next.has(path)) next.delete(path); else next.add(path);
    this.opened.set(next);
  }

  setAll(open: boolean): void { this.opened.set(open ? new Set(this.files().map((f) => f.file.filename)) : new Set()); }

  /** Visto: recolhe (como no GitHub); desmarcar abre de novo. */
  markViewed(path: string): void {
    const seen = new Set(this.viewed());
    const open = new Set(this.opened());
    if (seen.has(path)) { seen.delete(path); open.add(path); } else { seen.add(path); open.delete(path); }
    this.viewed.set(seen);
    this.opened.set(open);
  }

  goTo(path: string): void {
    if (!this.isOpen(path)) this.toggle(path);
    if (typeof window !== 'undefined' && window.innerWidth <= 900) this.side.set(false);
    setTimeout(() => this.host.nativeElement.querySelector(`#${this.anchor(path)}`)?.scrollIntoView({ block: 'start' }));
  }

  acted(action: PrAction): void { this.ref.close({ action }); }
}

function toView(file: CompareFile): ViewFile {
  const lines = parsePatch(file.patch);
  const html = highlightLines(lines.map((l) => (l.type === 'info' ? '' : l.content)), normalizeLanguage(null, file.filename));
  return { file, lines, html, split: splitRows(lines) };
}

function readMode(): 'unified' | 'split' {
  try { return localStorage.getItem('pr-diff-mode') === 'split' ? 'split' : 'unified'; } catch { return 'unified'; }
}

/** Abre o diff grande; devolve a ação feita no GitHub pelo rodapé (ou null). */
export async function openPrDiffDialog(dialog: MatDialog, data: PrDiffDialogData): Promise<PrAction | null> {
  const narrow = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches;
  const ref = dialog.open<PrDiffDialogComponent, PrDiffDialogData, PrDiffDialogResult>(PrDiffDialogComponent, {
    data,
    width: narrow ? '100vw' : 'min(1480px, 96vw)',
    maxWidth: narrow ? '100vw' : '96vw',
    height: narrow ? '100dvh' : '92vh',
    maxHeight: narrow ? '100dvh' : '92vh',
    panelClass: [WORK_DIALOG_PANEL, ...(narrow ? [`${WORK_DIALOG_PANEL}--full`] : [])],
    autoFocus: false,
    restoreFocus: true
  });
  return (await firstValueFrom(ref.afterClosed()))?.action ?? null;
}
