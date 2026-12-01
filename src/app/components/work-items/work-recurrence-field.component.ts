import { Component, ViewEncapsulation, computed, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  RECURRENCE_UNITS,
  RECURRING_COLOR,
  WEEK_DAYS,
  WeekDayCode,
  WorkRecurrenceInput,
  WorkRecurrenceUnit,
  describeRecurrence,
  formatSchedule,
  isoToLocalInput,
  localInputToIso,
  recurrenceError
} from './work-item.model';

/** Fim da recorrência na tela. */
export type RecurrenceEnd = 'never' | 'until' | 'count';

interface Preset { label: string; rule: WorkRecurrenceInput }

/** Próxima hora cheia (a primeira execução padrão). */
export function nextFullHour(now = new Date()): string {
  const d = new Date(now.getTime() + 60 * 60_000);
  d.setMinutes(0, 0, 0);
  return isoToLocalInput(d);
}

/** Regra pronta para mandar ao servidor (o fim escolhido entra; o resto sai). */
export function buildRecurrence(rule: WorkRecurrenceInput, end: RecurrenceEnd, untilLocal: string, count: number | null): WorkRecurrenceInput {
  return {
    unit: rule.unit,
    every: Math.max(1, Math.floor(rule.every ?? 1)),
    days: rule.unit === 'week' && rule.days?.length ? rule.days : null,
    until: end === 'until' ? localInputToIso(untilLocal) : null,
    maxRuns: end === 'count' ? count : null
  };
}

/**
 * 0114: a regra da recorrência no formulário de criação (item à mão e Ferramentas): atalhos (a cada hora, todo dia, dia
 * útil, toda semana, todo mês), "repetir a cada N <unidade>", dias da semana, a primeira execução e o fim (nunca, numa
 * data, depois de N execuções). A prévia mostra a regra no fuso do navegador e o erro antes de mandar.
 */
@Component({
  selector: 'app-work-recurrence-field',
  standalone: true,
  imports: [FormsModule],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wrf">
      <div class="wrf__presets" role="group" aria-label="Atalhos de recorrência">
        @for (p of presets; track p.label) {
          <button type="button" class="wrf__chip" [class.wrf__chip--on]="isPreset(p)" (click)="applyPreset(p)">{{ p.label }}</button>
        }
      </div>
      <div class="wrf__row">
        <span class="wrf__lbl">Repetir a cada</span>
        <input class="wi-input wrf__num" type="number" min="1" max="999" [ngModel]="rule().every" (ngModelChange)="patch({ every: $event })"
               aria-label="Repetir a cada (quantidade)">
        <select class="wi-select wrf__unit" [ngModel]="rule().unit" (ngModelChange)="setUnit($event)" aria-label="Unidade">
          @for (u of units; track u.value) { <option [ngValue]="u.value">{{ (rule().every ?? 1) === 1 ? u.one : u.many }}</option> }
        </select>
      </div>
      @if (rule().unit === 'week') {
        <div class="wrf__days" role="group" aria-label="Dias da semana">
          @for (d of weekDays; track d.code) {
            <button type="button" class="wrf__day" [class.wrf__day--on]="hasDay(d.code)" [attr.aria-pressed]="hasDay(d.code)" (click)="toggleDay(d.code)">{{ d.short }}</button>
          }
          <small class="wrf__hint">{{ rule().days?.length ? '' : 'Sem dia marcado: no dia da semana da primeira execução.' }}</small>
        </div>
      }
      <label class="wi-field wrf__field">
        <span>Primeira execução</span>
        <input class="wi-input wrf__dt" type="datetime-local" [min]="minLocal" [ngModel]="firstAt()" (ngModelChange)="firstAt.set($event)"
               aria-label="Primeira execução">
      </label>
      <div class="wrf__row">
        <span class="wrf__lbl">Termina</span>
        <select class="wi-select wrf__end" [ngModel]="end()" (ngModelChange)="end.set($event)" aria-label="Quando termina">
          <option ngValue="never">Nunca (até eu encerrar)</option>
          <option ngValue="until">Numa data</option>
          <option ngValue="count">Depois de N execuções</option>
        </select>
        @if (end() === 'until') {
          <input class="wi-input wrf__dt" type="datetime-local" [min]="minLocal" [ngModel]="until()" (ngModelChange)="until.set($event)" aria-label="Data final">
        } @else if (end() === 'count') {
          <input class="wi-input wrf__num" type="number" min="1" max="10000" [ngModel]="count()" (ngModelChange)="count.set($event)" aria-label="Número de execuções">
          <span class="wrf__lbl">execuções</span>
        }
      </div>
      @if (error(); as e) {
        <span class="wi-err">{{ e }}</span>
      } @else {
        <small class="wrf__preview"><b>{{ label() }}</b>@if (firstLabel(); as f) { — começa {{ f }}}, no seu executor. Entre as execuções o item fica <b>recorrente</b>.</small>
      }
    </div>
  `,
  styles: [`
    .wrf { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: 10px;
      border: 1px dashed color-mix(in srgb, ${RECURRING_COLOR} 45%, transparent); background: color-mix(in srgb, ${RECURRING_COLOR} 6%, transparent); }
    .wrf__presets, .wrf__days { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .wrf__chip, .wrf__day { background: none; cursor: pointer; font: inherit; font-size: 12px; padding: 3px 10px; border-radius: 999px;
      color: var(--cc-text-1, inherit); border: 1px solid color-mix(in srgb, ${RECURRING_COLOR} 45%, transparent); }
    .wrf__chip:hover, .wrf__day:hover { background: color-mix(in srgb, ${RECURRING_COLOR} 14%, transparent); }
    .wrf__chip--on, .wrf__day--on { background: color-mix(in srgb, ${RECURRING_COLOR} 28%, transparent); border-color: ${RECURRING_COLOR}; }
    .wrf__day { min-width: 40px; text-align: center; }
    .wrf__row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .wrf__lbl { font-size: 12.5px; color: var(--cc-text-2); }
    .wrf__num.wi-input { width: 76px; flex: none; }
    .wrf__unit.wi-select, .wrf__end.wi-select { flex: 0 1 200px; }
    .wrf__row .wrf__dt.wi-input { flex: 0 1 220px; }
    .wrf__dt.wi-input { color-scheme: dark; }
    .wrf__field { margin: 0; }
    .wrf__field .wrf__dt.wi-input { flex: none; width: 100%; max-width: 240px; }
    .wrf__hint { font-size: 11px; color: var(--cc-text-3); }
    .wrf__preview { font-size: 12px; color: ${RECURRING_COLOR}; line-height: 1.45; }
  `]
})
export class WorkRecurrenceFieldComponent {
  /** Regra (unidade, a cada, dias). */
  readonly rule = model<WorkRecurrenceInput>({ unit: 'day', every: 1, days: null });
  /** Primeira execução (`datetime-local`, fuso do navegador). */
  readonly firstAt = model<string>(nextFullHour());
  readonly end = model<RecurrenceEnd>('never');
  /** Data final (`datetime-local`). */
  readonly until = model<string>('');
  readonly count = model<number | null>(10);

  readonly units = RECURRENCE_UNITS;
  readonly weekDays = WEEK_DAYS;
  readonly minLocal = isoToLocalInput(new Date());
  readonly presets: Preset[] = [
    { label: 'A cada hora', rule: { unit: 'hour', every: 1 } },
    { label: 'Todo dia', rule: { unit: 'day', every: 1 } },
    { label: 'Todo dia útil', rule: { unit: 'week', every: 1, days: ['mon', 'tue', 'wed', 'thu', 'fri'] } },
    { label: 'Toda semana', rule: { unit: 'week', every: 1 } },
    { label: 'Todo mês', rule: { unit: 'month', every: 1 } }
  ];

  /** A regra como vai para o servidor. */
  readonly value = computed(() => buildRecurrence(this.rule(), this.end(), this.until(), this.count()));
  readonly label = computed(() => describeRecurrence(this.value(), localInputToIso(this.firstAt())));
  readonly firstLabel = computed(() => {
    const iso = localInputToIso(this.firstAt());
    return iso ? formatSchedule(iso) : null;
  });
  /** Problema antes de mandar (null = ok). */
  readonly error = computed<string | null>(() => {
    const first = localInputToIso(this.firstAt());
    if (!first) return 'Escolha a data e a hora da primeira execução.';
    if (new Date(first).getTime() < Date.now() - 60_000) return 'A primeira execução já passou — escolha um horário futuro.';
    if (this.end() === 'until' && !localInputToIso(this.until())) return 'Escolha a data final.';
    if (this.end() === 'count' && !(Number(this.count()) >= 1)) return 'Informe quantas execuções.';
    const e = recurrenceError(this.value());
    if (e) return e;
    const until = this.value().until;
    if (until && new Date(until).getTime() < new Date(first).getTime()) return 'A data final é antes da primeira execução.';
    return null;
  });

  patch(change: Partial<WorkRecurrenceInput>): void {
    this.rule.update((r) => ({ ...r, ...change, every: change.every !== undefined ? Number(change.every) : r.every }));
  }

  setUnit(unit: WorkRecurrenceUnit): void {
    this.rule.update((r) => ({ ...r, unit, every: unit === 'minute' && (r.every ?? 1) < 5 ? 15 : r.every, days: unit === 'week' ? r.days : null }));
  }

  hasDay(code: WeekDayCode): boolean {
    return !!this.rule().days?.includes(code);
  }

  toggleDay(code: WeekDayCode): void {
    this.rule.update((r) => {
      const days = new Set(r.days ?? []);
      if (days.has(code)) days.delete(code); else days.add(code);
      return { ...r, days: WEEK_DAYS.map((d) => d.code).filter((c) => days.has(c)) };
    });
  }

  isPreset(p: Preset): boolean {
    const r = this.rule();
    return r.unit === p.rule.unit && (r.every ?? 1) === (p.rule.every ?? 1)
      && (r.days ?? []).join() === (p.rule.days ?? []).join();
  }

  applyPreset(p: Preset): void {
    this.rule.set({ ...p.rule, days: p.rule.days ? [...p.rule.days] : null });
  }
}
