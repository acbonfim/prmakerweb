import { Component, ElementRef, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { PlanMarkdownPipe } from '../execution-plan/plan-markdown.pipe';
import { WORK_DIALOG_STYLES } from '../work-items/work-dialog.styles';
import { workDialogConfig } from '../work-items/work-dialog-config';
import {
  MERGE_METHOD_LABEL, MergeMethod, PR_ACTION_LOOK, PrAction, PrInboxService, PrTarget, needsComment, ruleOf
} from '../../services/pr-inbox.service';

export interface PrActionDialogData {
  action: PrAction;
  pr: PrTarget;
  /** Texto inicial (a análise da IA, por exemplo). */
  text?: string | null;
}

export interface PrActionDialogResult {
  action: PrAction;
  ok: true;
}

/** Marcação do markdown aplicada na seleção (como a barra do GitHub). */
interface MdTool { icon: string; label: string; before: string; after?: string; line?: boolean; placeholder?: string; }

const TOOLS: MdTool[] = [
  { icon: 'title', label: 'Título', before: '### ', line: true, placeholder: 'Título' },
  { icon: 'format_bold', label: 'Negrito', before: '**', after: '**', placeholder: 'texto' },
  { icon: 'format_italic', label: 'Itálico', before: '_', after: '_', placeholder: 'texto' },
  { icon: 'format_quote', label: 'Citação', before: '> ', line: true },
  { icon: 'code', label: 'Código', before: '`', after: '`', placeholder: 'código' },
  { icon: 'data_object', label: 'Bloco de código', before: '```\n', after: '\n```', placeholder: 'código' },
  { icon: 'link', label: 'Link', before: '[', after: '](url)', placeholder: 'texto' },
  { icon: 'format_list_bulleted', label: 'Lista', before: '- ', line: true },
  { icon: 'format_list_numbered', label: 'Lista numerada', before: '1. ', line: true },
  { icon: 'checklist', label: 'Lista de tarefas', before: '- [ ] ', line: true }
];

/**
 * Ação num PR com comentário, como o "Finish your review" do GitHub: aba Escrever (markdown com a barra de formatação) e
 * Visualizar; no merge e no auto-merge, o método liberado no repositório. Aprovar, pedir mudanças e comentar levam o texto no
 * corpo da revisão; fechar publica o texto na conversa antes, mesclar e auto-merge depois que o GitHub aceitou. Tudo com a integração pessoal do
 * GitHub de quem clica — o erro do GitHub aparece aqui, sem perder o texto.
 */
@Component({
  selector: 'app-pr-action-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatTooltipModule, PlanMarkdownPipe],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg pad">
      <header class="wi-dlg__head">
        <mat-icon class="pad__ico pad__ico--{{ look().tone }}">{{ look().icon }}</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">{{ look().verb }}</span>
          <span class="wi-dlg__sub">
            <b>{{ short(data.pr.repository) }} #{{ data.pr.number }}</b>
            @if (data.pr.title) { <span class="pad__title">{{ data.pr.title }}</span> }
            @if (data.pr.source && data.pr.target) { <code>{{ data.pr.source }} → {{ data.pr.target }}</code> }
          </span>
        </div>
        <button mat-icon-button mat-dialog-close aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>

      <div class="wi-dlg__body">
        @if (!rule().ok) {
          <div class="wi-note wi-note--warn"><mat-icon>gpp_maybe</mat-icon><span>{{ rule().why }}</span></div>
        }
        <div class="pad__hint">{{ hint() }}</div>

        <div class="pad__box">
          <div class="pad__tabs" role="tablist">
            <button type="button" role="tab" class="pad__tab" [class.pad__tab--on]="tab() === 'write'" [attr.aria-selected]="tab() === 'write'" (click)="tab.set('write')">Escrever</button>
            <button type="button" role="tab" class="pad__tab" [class.pad__tab--on]="tab() === 'preview'" [attr.aria-selected]="tab() === 'preview'" (click)="tab.set('preview')">Visualizar</button>
            <span class="wi-dlg__spacer"></span>
            @if (tab() === 'write') {
              <div class="pad__tools" role="toolbar" aria-label="Formatação">
                @for (t of tools; track t.icon) {
                  <button type="button" class="pad__tool" (click)="apply(t)" [matTooltip]="t.label" [attr.aria-label]="t.label"><mat-icon>{{ t.icon }}</mat-icon></button>
                }
              </div>
            }
          </div>
          @if (tab() === 'write') {
            <textarea #area class="pad__area" [value]="text()" (input)="text.set(area.value)" (keydown)="onKey($event)"
                      [placeholder]="required() ? 'Escreva o comentário (obrigatório)' : 'Deixe um comentário (opcional)'"
                      aria-label="Comentário em markdown"></textarea>
            <small class="pad__md"><mat-icon>code</mat-icon>Markdown aceito · ⌘/Ctrl + Enter envia</small>
          } @else {
            <div class="pad__preview wi-md">
              @if (text().trim()) { <div [innerHTML]="text() | planMarkdown"></div> }
              @else { <span class="wi-muted">Nada para visualizar.</span> }
            </div>
          }
        </div>

        @if (showMethods()) {
          <div class="pad__methods" role="radiogroup" aria-label="Método do merge">
            @for (m of methods(); track m) {
              <label class="pad__method" [class.pad__method--on]="method() === m">
                <input type="radio" name="pad-method" [checked]="method() === m" (change)="method.set(m)"> {{ methodLabel[m] }}
              </label>
            }
          </div>
        }
        @if (error()) { <div class="wi-err" role="alert">{{ error() }}</div> }
      </div>

      <footer class="wi-dlg__foot">
        <small class="wi-muted pad__who"><mat-icon>person</mat-icon>Com a sua conta do GitHub</small>
        <span class="wi-dlg__spacer"></span>
        <button mat-button mat-dialog-close [disabled]="busy()">Cancelar</button>
        <button mat-flat-button type="button" class="pad__go pad__go--{{ look().tone }}" [disabled]="!canSend()" (click)="send()">
          <mat-icon>{{ busy() ? 'hourglass_top' : look().icon }}</mat-icon>{{ busy() ? 'Enviando…' : look().verb }}
        </button>
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .pad__ico { flex: none; }
    .pad__ico--ok { color: var(--lt-3fb950, #3fb950); }
    .pad__ico--merge { color: var(--lt-a371f7, #a371f7); }
    .pad__ico--danger { color: var(--lt-ff7a6b, #ff7a6b); }
    .pad__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 420px; }
    .pad__hint { font-size: 12.5px; color: var(--cc-text-2); }
    .pad__box { display: flex; flex-direction: column; border: 1px solid var(--cc-surface-border-strong, rgba(127,127,127,.3)); border-radius: 10px; overflow: hidden; min-height: 0; }
    .pad__tabs { display: flex; align-items: center; gap: 2px; padding: 4px 6px 0; background: var(--surface-2, #2e343f); border-bottom: 1px solid var(--cc-surface-border, rgba(127,127,127,.18)); flex-wrap: wrap; }
    .pad__tab { border: 1px solid transparent; border-bottom: 0; background: none; color: var(--cc-text-2); font: inherit; font-size: 12.5px; padding: 6px 12px;
      border-radius: 8px 8px 0 0; cursor: pointer; margin-bottom: -1px; }
    .pad__tab--on { color: var(--mat-sys-on-surface); background: var(--surface-1, #262b33); border-color: var(--cc-surface-border, rgba(127,127,127,.18)); }
    .pad__tools { display: flex; flex-wrap: wrap; gap: 0; }
    .pad__tool { border: 0; background: none; color: var(--cc-text-2); width: 28px; height: 28px; border-radius: 6px; cursor: pointer; display: grid; place-items: center; }
    .pad__tool:hover { background: rgb(var(--ink-rgb, 127 127 127) / .1); color: var(--mat-sys-on-surface); }
    .pad__tool mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .pad__area { min-height: 200px; height: 34vh; max-height: 52vh; resize: vertical; border: 0; outline: none; padding: 10px 12px; font: inherit; font-size: 13px;
      line-height: 1.5; color: inherit; background: var(--surface-input, #1a1f28); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .pad__md { display: flex; align-items: center; gap: 4px; padding: 4px 10px; font-size: 11px; color: var(--cc-text-3); background: var(--surface-input, #1a1f28);
      border-top: 1px dashed var(--cc-surface-border, rgba(127,127,127,.18)); }
    .pad__md mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .pad__preview { min-height: 200px; max-height: 52vh; overflow: auto; padding: 10px 14px; }
    .pad__methods { display: flex; flex-wrap: wrap; gap: 6px; }
    .pad__method { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; font-size: 12.5px; cursor: pointer;
      border: 1px solid var(--cc-surface-border-strong, rgba(127,127,127,.3)); }
    .pad__method--on { border-color: var(--lt-a371f7, #a371f7); background: color-mix(in srgb, var(--lt-a371f7, #a371f7) 12%, transparent); }
    .pad__who { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; }
    .pad__who mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .pad__go--ok { background: var(--lt-238636, #238636) !important; color: #fff !important; }
    .pad__go--merge { background: var(--lt-8957e5, #8957e5) !important; color: #fff !important; }
    .pad__go--danger { background: var(--lt-da3633, #da3633) !important; color: #fff !important; }
    .pad__go[disabled] { opacity: .5; }
  `]
})
export class PrActionDialogComponent {
  readonly data = inject<PrActionDialogData>(MAT_DIALOG_DATA);
  private ref = inject<MatDialogRef<PrActionDialogComponent, PrActionDialogResult>>(MatDialogRef);
  private inbox = inject(PrInboxService);
  private readonly area = viewChild<ElementRef<HTMLTextAreaElement>>('area');

  readonly tools = TOOLS;
  readonly methodLabel = MERGE_METHOD_LABEL;
  readonly tab = signal<'write' | 'preview'>('write');
  readonly text = signal(this.data.text ?? '');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly look = computed(() => PR_ACTION_LOOK[this.data.action]);
  readonly rule = computed(() => ruleOf(this.data.pr, this.data.action));
  readonly required = computed(() => needsComment(this.data.action));
  readonly methods = computed<MergeMethod[]>(() => this.data.pr.rules?.methods?.length ? this.data.pr.rules.methods : ['merge', 'squash', 'rebase']);
  readonly method = signal<MergeMethod>(this.data.pr.rules?.method ?? 'merge');
  readonly showMethods = computed(() => (this.data.action === 'merge' || this.data.action === 'auto-merge') && this.methods().length > 1);
  readonly canSend = computed(() => !this.busy() && this.rule().ok && (!this.required() || !!this.text().trim()));
  readonly hint = computed(() => {
    switch (this.data.action) {
      case 'approve': return 'A aprovação vai para o GitHub com este texto no corpo da revisão (vazio = "Aprovado pelo PRMake.").';
      case 'request-changes': return 'Pede mudanças no GitHub (request changes) — o texto é obrigatório e fica no corpo da revisão.';
      case 'comment': return 'Comentário de revisão: não aprova nem bloqueia o PR.';
      case 'merge': return 'O GitHub mescla conferindo a proteção da branch; aceito, o comentário (se houver) entra na conversa do PR.';
      case 'auto-merge': return 'O GitHub mescla sozinho quando as regras da branch forem cumpridas (aprovações e checks). Ligado, o comentário vai para a conversa do PR.';
      case 'auto-merge-off': return 'Desliga o auto-merge. O comentário (se houver) vai para a conversa do PR.';
      case 'close': return 'Fecha o PR sem mesclar. O comentário (se houver) entra na conversa antes de fechar.';
    }
  });

  short(repo: string): string { return repo.includes('/') ? repo.slice(repo.lastIndexOf('/') + 1) : repo; }

  onKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.send(); }
  }

  /** Aplica a marcação na seleção (ou insere o exemplo), como a barra do GitHub. */
  apply(t: MdTool): void {
    const el = this.area()?.nativeElement;
    if (!el) return;
    const v = el.value;
    let start = el.selectionStart ?? v.length;
    const end = el.selectionEnd ?? v.length;
    let selected = v.slice(start, end);
    let insert: string;
    if (t.line) {
      start = v.lastIndexOf('\n', start - 1) + 1;
      selected = v.slice(start, end) || t.placeholder || '';
      insert = selected.split('\n').map((l, i) => (t.before === '1. ' ? `${i + 1}. ` : t.before) + l).join('\n');
    } else {
      insert = t.before + (selected || t.placeholder || '') + (t.after ?? '');
    }
    const next = v.slice(0, start) + insert + v.slice(end);
    this.text.set(next);
    el.value = next;
    el.focus();
    // Sem seleção: o exemplo fica selecionado para digitar por cima; com seleção, o cursor vai para o fim.
    if (selected || t.line) el.setSelectionRange(start + insert.length, start + insert.length);
    else el.setSelectionRange(start + t.before.length, start + t.before.length + (t.placeholder?.length ?? 0));
  }

  send(): void {
    if (!this.canSend()) return;
    this.busy.set(true);
    this.error.set(null);
    const method = this.data.action === 'merge' || this.data.action === 'auto-merge' ? this.method() : null;
    this.inbox.act(this.data.action, this.data.pr, this.text(), method).subscribe({
      next: () => this.ref.close({ action: this.data.action, ok: true }),
      error: (e) => {
        this.busy.set(false);
        this.error.set(e?.error?.error ?? e?.error?.message ?? 'O GitHub recusou — confira o PR.');
      }
    });
  }
}

/** Abre a caixa da ação; devolve true quando a ação foi feita no GitHub. */
export async function openPrActionDialog(dialog: MatDialog, data: PrActionDialogData): Promise<boolean> {
  const ref = dialog.open<PrActionDialogComponent, PrActionDialogData, PrActionDialogResult>(PrActionDialogComponent, workDialogConfig(data, '720px'));
  return !!(await firstValueFrom(ref.afterClosed()))?.ok;
}
