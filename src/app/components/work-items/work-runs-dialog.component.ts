import { Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { WorkItemsService } from '../../services/work-items.service';
import { WORK_DIALOG_STYLES } from './work-dialog.styles';
import {
  RECURRING_COLOR,
  RECURRING_ICON,
  WorkItemError,
  WorkItemRun,
  WorkItemRuns,
  formatSchedule,
  formatWorkNumber,
  runStatusLook,
  taskStatusLook
} from './work-item.model';

export interface WorkRunsDialogData {
  number: number;
  title: string;
  /** Só leitura (sem pular/encerrar/executar). */
  readOnly?: boolean;
}

/** `true` = mudou algo (quem abriu recarrega). */
export type WorkRunsDialogResult = boolean | undefined;

/** "há 5 min", "02/12 08:03" — quando terminou. */
function when(iso: string | null | undefined): string {
  return iso ? formatSchedule(iso) : '—';
}

/** "3 min", "1 h 20 min". */
export function runDuration(run: Pick<WorkItemRun, 'startedAt' | 'finishedAt'>, now = Date.now()): string | null {
  if (!run.startedAt) return null;
  const end = run.finishedAt ? new Date(run.finishedAt).getTime() : now;
  const min = Math.max(0, Math.round((end - new Date(run.startedAt).getTime()) / 60_000));
  if (min < 1) return 'menos de 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}

/**
 * 0114: histórico de execuções do item recorrente — no topo a regra e a **próxima execução** (com "Cancelar esta
 * execução", que pula só ela, e "Encerrar recorrência"), a execução em andamento e as terminadas (mais recentes
 * primeiro), cada uma com o que as sub-tarefas fizeram (expande).
 */
@Component({
  selector: 'app-work-runs-dialog',
  standalone: true,
  imports: [NgTemplateOutlet, MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wi-dlg wrd">
      <header class="wi-dlg__head">
        <mat-icon class="wrd__ico">{{ icon }}</mat-icon>
        <div class="wi-dlg__head-main">
          <span class="wi-dlg__title">Histórico de execuções</span>
          <span class="wi-dlg__sub">{{ num(data.number) }} {{ data.title }}</span>
        </div>
        <button mat-icon-button (click)="reload()" matTooltip="Atualizar" aria-label="Atualizar" [disabled]="loading()"><mat-icon>refresh</mat-icon></button>
        <button mat-icon-button (click)="close()" aria-label="Fechar"><mat-icon>close</mat-icon></button>
      </header>
      <div class="wi-dlg__body">
        @if (loading() && !runs()) {
          <div class="wrd__state"><mat-spinner diameter="22"></mat-spinner><span>Carregando o histórico…</span></div>
        } @else if (loadError()) {
          <div class="wrd__state wi-err"><mat-icon>error_outline</mat-icon><span>{{ loadError() }}</span></div>
        } @else if (runs(); as r) {
          @if (r.recurrence; as rec) {
            <div class="wrd__rule">
              <mat-icon>{{ icon }}</mat-icon>
              <div>
                <b>{{ rec.label }}</b>
                <small>
                  {{ rec.runs }} {{ rec.runs === 1 ? 'execução' : 'execuções' }}
                  @if (!rec.active) { · recorrência encerrada{{ rec.endedAt ? ' em ' + at(rec.endedAt) : '' }}{{ rec.endedBy ? ' por ' + rec.endedBy : '' }} }
                </small>
              </div>
            </div>
          }

          @if (r.nextAt) {
            <section class="wrd__next" aria-label="Próxima execução">
              <div class="wrd__next-main">
                <mat-icon>event_upcoming</mat-icon>
                <div>
                  <span class="wrd__kicker">Próxima execução</span>
                  <b>{{ at(r.nextAt) }}</b>
                  @if (r.current) { <small>Se a execução atual ainda não tiver terminado, esta fica pulada.</small> }
                </div>
              </div>
              @if (!data.readOnly) {
                <div class="wrd__next-actions">
                  <button mat-stroked-button (click)="skipNext()" [disabled]="busy()" matTooltip="Cancela só esta execução — a seguinte continua marcada">
                    <mat-icon>event_busy</mat-icon>Cancelar esta execução
                  </button>
                  @if (confirmStop()) {
                    <button mat-flat-button color="warn" (click)="stop()" [disabled]="busy()"><mat-icon>stop_circle</mat-icon>Confirmar: encerrar</button>
                    <button mat-button (click)="confirmStop.set(false)" [disabled]="busy()">Não</button>
                  } @else {
                    <button mat-button (click)="confirmStop.set(true)" [disabled]="busy()" matTooltip="Para de repetir — o item fecha como um item comum">
                      <mat-icon>stop_circle</mat-icon>Encerrar recorrência
                    </button>
                  }
                </div>
              }
            </section>
          } @else if (r.recurrence?.active && !r.current) {
            <div class="wi-note"><mat-icon>info</mat-icon><span>Nenhuma execução marcada.</span></div>
          }

          @if (error()) { <span class="wi-err">{{ error() }}</span> }

          <ol class="wrd__list">
            @if (r.current; as c) {
              <ng-container *ngTemplateOutlet="runRow; context: { $implicit: c, current: true }"></ng-container>
            }
            @for (run of r.runs; track run.id ?? $index) {
              <ng-container *ngTemplateOutlet="runRow; context: { $implicit: run, current: false }"></ng-container>
            } @empty {
              @if (!r.current) { <li class="wrd__empty">Nenhuma execução ainda — a primeira roda {{ r.nextAt ? at(r.nextAt) : 'quando alguém executar' }}.</li> }
            }
          </ol>
          @if (r.more) { <small class="wi-muted">Mostrando as {{ r.runs.length }} mais recentes.</small> }
        }

        <ng-template #runRow let-run let-current="current">
          <li class="wrd__run" [class.wrd__run--current]="current" [class.wrd__run--open]="isOpen(run)">
            <button type="button" class="wrd__run-head" (click)="toggle(run)" [disabled]="!run.tasks?.length" [attr.aria-expanded]="isOpen(run)">
              <mat-icon class="wrd__st" [style.color]="look(run).color" [class.wi-spin]="look(run).spin">{{ look(run).icon }}</mat-icon>
              <span class="wrd__seq">{{ run.sequence ? 'Execução ' + run.sequence : 'Ocorrência' }}</span>
              <span class="wrd__lbl" [style.color]="look(run).color">{{ look(run).label }}</span>
              <span class="wrd__when">
                @if (run.scheduledFor) { marcada {{ at(run.scheduledFor) }} } @else if (run.trigger === 'manual') { executar agora }
                @if (run.startedAt) { · começou {{ at(run.startedAt) }} }
                @if (duration(run); as d) { · {{ d }} }
              </span>
              <span class="wi-dlg__spacer"></span>
              @if (run.actor) { <small class="wrd__actor">{{ run.actor }}</small> }
              @if (run.tasks?.length) { <mat-icon class="wrd__chev">{{ isOpen(run) ? 'expand_less' : 'expand_more' }}</mat-icon> }
            </button>
            @if (run.summary) { <p class="wrd__sum">{{ run.summary }}</p> }
            @if (isOpen(run)) {
              <ul class="wrd__tasks">
                @for (t of run.tasks; track t.number) {
                  <li>
                    <mat-icon [style.color]="taskLook(t.status).color">{{ taskLook(t.status).icon }}</mat-icon>
                    <div>
                      <span><span class="wi-num">{{ num(t.number) }}</span> {{ t.title }}</span>
                      @if (t.result) { <small class="wrd__res">{{ t.result }}</small> }
                    </div>
                  </li>
                }
              </ul>
            }
          </li>
        </ng-template>
      </div>
      <footer class="wi-dlg__foot">
        <span class="wi-dlg__spacer"></span>
        @if (!data.readOnly && runs()?.recurrence?.active && !runs()?.current) {
          <button mat-stroked-button (click)="runNow()" [disabled]="busy()" matTooltip="Roda uma vez agora — a próxima execução continua marcada">
            <mat-icon>play_arrow</mat-icon>Executar agora
          </button>
        }
        <button mat-flat-button color="primary" (click)="close()">Fechar</button>
      </footer>
    </div>
  `,
  styles: [WORK_DIALOG_STYLES, `
    .wrd__ico { color: ${RECURRING_COLOR}; }
    .wrd__state { display: flex; align-items: center; gap: 8px; padding: 16px 4px; }
    .wrd__rule { display: flex; gap: 10px; align-items: flex-start; }
    .wrd__rule > .mat-icon { color: ${RECURRING_COLOR}; }
    .wrd__rule > div { display: flex; flex-direction: column; gap: 2px; }
    .wrd__rule small { color: var(--cc-text-2); font-size: 12px; }
    .wrd__next { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; justify-content: space-between; padding: 10px 12px; border-radius: 10px;
      border: 1px solid color-mix(in srgb, ${RECURRING_COLOR} 45%, transparent); background: color-mix(in srgb, ${RECURRING_COLOR} 10%, transparent); }
    .wrd__next-main { display: flex; gap: 10px; align-items: center; }
    .wrd__next-main > .mat-icon { color: ${RECURRING_COLOR}; }
    .wrd__next-main > div { display: flex; flex-direction: column; }
    .wrd__next-main small { font-size: 11.5px; color: var(--cc-text-2); }
    .wrd__kicker { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--cc-text-3); font-weight: 700; }
    .wrd__next-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .wrd__next-actions .mat-icon { margin-right: 4px; }
    .wrd__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .wrd__empty { color: var(--cc-text-2); font-size: 12.5px; padding: 6px 2px; }
    .wrd__run { border-radius: 10px; border: 1px solid var(--cc-surface-border, rgba(255,255,255,.08)); background: var(--surface-2, #2e343f); }
    .wrd__run--current { border-color: color-mix(in srgb, #58a6ff 55%, transparent); }
    .wrd__run-head { width: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; background: none; border: 0; color: inherit; font: inherit;
      text-align: left; padding: 8px 10px; cursor: pointer; }
    .wrd__run-head:disabled { cursor: default; }
    .wrd__st { font-size: 18px; width: 18px; height: 18px; }
    .wrd__seq { font-weight: 600; font-size: 13px; }
    .wrd__lbl { font-size: 12px; font-weight: 600; }
    .wrd__when { font-size: 12px; color: var(--cc-text-2); }
    .wrd__actor { font-size: 11.5px; color: var(--cc-text-3); }
    .wrd__chev { color: var(--cc-text-3); }
    .wrd__sum { margin: -2px 10px 8px 36px; font-size: 12.5px; color: var(--cc-text-2); line-height: 1.4; overflow-wrap: anywhere; }
    .wrd__tasks { list-style: none; margin: 0 10px 10px 36px; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .wrd__tasks li { display: flex; gap: 6px; align-items: flex-start; font-size: 12.5px; }
    .wrd__tasks .mat-icon { font-size: 16px; width: 16px; height: 16px; margin-top: 1px; flex: none; }
    .wrd__tasks li > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .wrd__res { color: var(--cc-text-2); white-space: pre-wrap; overflow-wrap: anywhere; }
  `]
})
export class WorkRunsDialogComponent {
  readonly data = inject<WorkRunsDialogData>(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef<WorkRunsDialogComponent, WorkRunsDialogResult>);
  private api = inject(WorkItemsService);

  readonly icon = RECURRING_ICON;
  readonly runs = signal<WorkItemRuns | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly confirmStop = signal(false);
  private readonly open = signal<Set<string>>(new Set());
  private changed = false;

  readonly num = formatWorkNumber;
  readonly at = when;
  readonly look = (r: WorkItemRun) => runStatusLook(r.status);
  readonly taskLook = (s: string) => taskStatusLook(s);
  readonly duration = (r: WorkItemRun) => runDuration(r);

  constructor() {
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api.runs(this.data.number).subscribe({
      next: (r) => {
        this.runs.set(r);
        this.loading.set(false);
        // A em andamento e a última terminada abrem sozinhas.
        if (!this.open().size) {
          const first = r.current ?? r.runs.find((x) => x.sequence > 0);
          if (first) this.open.set(new Set([this.key(first)]));
        }
      },
      error: (e) => { this.loading.set(false); this.loadError.set(e instanceof WorkItemError ? e.message : 'Não foi possível ler o histórico.'); }
    });
  }

  private key(run: WorkItemRun): string {
    return run.id ? `r${run.id}` : `c${run.sequence}`;
  }

  isOpen(run: WorkItemRun): boolean {
    return this.open().has(this.key(run));
  }

  toggle(run: WorkItemRun): void {
    const k = this.key(run);
    this.open.update((s) => {
      const next = new Set(s);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  }

  async skipNext(): Promise<void> {
    await this.act(() => firstValueFrom(this.api.recurrence(this.data.number, { action: 'skip-next' })));
  }

  async stop(): Promise<void> {
    await this.act(() => firstValueFrom(this.api.recurrence(this.data.number, { action: 'stop' })));
    this.confirmStop.set(false);
  }

  async runNow(): Promise<void> {
    await this.act(() => firstValueFrom(this.api.execute(this.data.number, true)));
  }

  private async act(call: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await call();
      this.changed = true;
      this.reload();
    } catch (e) {
      this.error.set(e instanceof WorkItemError ? e.message : 'Não foi possível concluir a ação.');
    } finally {
      this.busy.set(false);
    }
  }

  close(): void {
    this.ref.close(this.changed);
  }
}
