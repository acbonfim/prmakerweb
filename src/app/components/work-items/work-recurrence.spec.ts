import {
  RECURRING_COLOR, WorkItem, canExecute, describeRecurrence, isOpenItem, itemLook, recurrenceError, runStatusLook
} from './work-item.model';
import { buildRecurrence } from './work-recurrence-field.component';
import { runDuration } from './work-runs-dialog.component';

function item(p: Partial<WorkItem>): WorkItem {
  return {
    id: 'i', number: 3000, cardNumber: 'E12', type: 'task', title: 'Relatório de bugs', status: 'recurring', origin: 'user',
    createdAt: '', updatedAt: '', editable: true, progress: { done: 2, total: 2 }, links: [], fingerprint: 'f', tasks: [], ...p
  } as WorkItem;
}

describe('0114 — itens recorrentes', () => {
  const first = new Date(2026, 11, 2, 8, 0).toISOString();

  it('descreve a regra no fuso do navegador', () => {
    expect(describeRecurrence({ unit: 'day', every: 1 }, first)).toBe('Todo dia às 08:00');
    expect(describeRecurrence({ unit: 'hour', every: 2 }, first)).toBe('A cada 2 horas');
    expect(describeRecurrence({ unit: 'minute', every: 15 }, first)).toBe('A cada 15 minutos');
    expect(describeRecurrence({ unit: 'week', every: 1, days: ['mon', 'tue', 'wed', 'thu', 'fri'] }, first)).toBe('Todo dia útil às 08:00');
    expect(describeRecurrence({ unit: 'week', every: 1, days: ['fri', 'mon', 'wed'] }, first)).toBe('Toda seg, qua e sex às 08:00');
    expect(describeRecurrence({ unit: 'month', every: 1 }, first)).toBe('Todo mês no dia 2 às 08:00');
    expect(describeRecurrence({ unit: 'day', every: 1, maxRuns: 3 }, first)).toBe('Todo dia às 08:00, 3 vezes');
  });

  it('recusa intervalo menor que 5 minutos e fim no passado', () => {
    expect(recurrenceError({ unit: 'minute', every: 1 })).toContain('5 minutos');
    expect(recurrenceError({ unit: 'minute', every: 5 })).toBeNull();
    expect(recurrenceError({ unit: 'day', every: 0 })).toContain('1 a 999');
    expect(recurrenceError({ unit: 'day', every: 1, until: new Date(2020, 0, 1).toISOString() })).toContain('já passou');
  });

  it('monta a regra só com o fim escolhido e os dias só na semana', () => {
    const until = '2027-01-31T18:00';
    expect(buildRecurrence({ unit: 'week', every: 1, days: ['mon'] }, 'count', until, 4))
      .toEqual({ unit: 'week', every: 1, days: ['mon'], until: null, maxRuns: 4 });
    const byDate = buildRecurrence({ unit: 'day', every: 2, days: ['mon'] }, 'until', until, 4);
    expect(byDate.days).toBeNull();
    expect(byDate.maxRuns).toBeNull();
    expect(new Date(byDate.until!).getHours()).toBe(18);
    expect(buildRecurrence({ unit: 'hour', every: 1 }, 'never', until, 4).until).toBeNull();
  });

  it('recorrente fica laranja com a próxima execução, executa agora e conta como aberto', () => {
    const next = new Date(Date.now() + 3600_000).toISOString();
    const it = item({ scheduledAt: next, recurrence: { unit: 'day', every: 1, days: [], label: 'Todo dia às 08:00', runs: 2, nextAt: next, active: true } });
    const look = itemLook(it);
    expect(look.color).toBe(RECURRING_COLOR);
    expect(look.icon).toBe('repeat');
    expect(look.label).toContain('Recorrente · próxima');
    expect(canExecute(it)).toBeTrue();
    expect(isOpenItem(it)).toBeTrue();
  });

  it('execução recorrente que falhou fica vermelha (não o relógio do agendamento)', () => {
    const next = new Date(Date.now() + 3600_000).toISOString();
    const it = item({ status: 'failed', scheduledAt: next, recurrence: { unit: 'day', every: 1, days: [], label: 'x', runs: 1, nextAt: next, active: true } });
    expect(itemLook(it).label).toBe('Falhou');
  });

  it('aparência e duração das execuções do histórico', () => {
    expect(runStatusLook('skipped').label).toBe('Pulada');
    expect(runStatusLook('cancelled').label).toBe('Cancelada');
    expect(runDuration({ startedAt: '2026-12-02T11:00:00Z', finishedAt: '2026-12-02T11:04:00Z' })).toBe('4 min');
    expect(runDuration({ startedAt: '2026-12-02T11:00:00Z', finishedAt: '2026-12-02T12:20:00Z' })).toBe('1 h 20 min');
    expect(runDuration({ startedAt: null, finishedAt: null })).toBeNull();
  });
});
