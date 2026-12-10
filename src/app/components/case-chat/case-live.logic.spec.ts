import { ExecutionRequest } from '../execution-plan/execution-queue.model';
import { elapsedText, liveSteps, liveWaiting } from './case-live.logic';

const run = (p: Partial<ExecutionRequest>): ExecutionRequest => ({ id: 'r1', status: 'running', createdAt: '2026-12-10T13:00:00Z', ...p } as ExecutionRequest);
const act = (label: string, at = '2026-12-10T13:00:05Z') => ({ label, at, tool: null });

describe('case-live.logic (0124)', () => {
  it('na fila = esperando máquina, sem passos', () => {
    expect(liveWaiting(run({ status: 'queued' }))).toBeTrue();
    expect(liveSteps(run({ status: 'queued', currentActivity: act('Lendo') as any }))).toEqual([]);
  });

  it('passos feitos (✓) + o atual por último, sem repetir o mesmo seguido', () => {
    const steps = liveSteps(run({
      recentActivities: [act('Lendo a conversa'), act('Lendo o card'), act('Lendo o card'), act('Consultando a Base Solvace')] as any,
      currentActivity: act('Escrevendo a resposta') as any
    }));
    expect(steps.map((s) => [s.label, s.done])).toEqual([
      ['Lendo a conversa', true], ['Lendo o card', true], ['Consultando a Base Solvace', true], ['Escrevendo a resposta', false]
    ]);
  });

  it('corta nos últimos N', () => {
    const recent = ['a', 'b', 'c', 'd', 'e', 'f'].map((l) => act(l));
    expect(liveSteps(run({ recentActivities: recent as any, currentActivity: act('g') as any }), 3).map((s) => s.label)).toEqual(['e', 'f', 'g']);
  });

  it('o atual igual ao último feito não aparece duas vezes', () => {
    const steps = liveSteps(run({ recentActivities: [act('Lendo o card')] as any, currentActivity: act('Lendo o card') as any }));
    expect(steps.length).toBe(1);
    expect(steps[0].done).toBeFalse();
  });

  it('tempo decorrido', () => {
    const t0 = Date.parse('2026-12-10T13:00:00Z');
    expect(elapsedText(t0, t0 + 1000)).toBe('agora');
    expect(elapsedText(t0, t0 + 12_000)).toBe('12 s');
    expect(elapsedText(t0, t0 + 65_000)).toBe('1 min 05 s');
    expect(elapsedText(NaN, t0)).toBe('');
  });
});
