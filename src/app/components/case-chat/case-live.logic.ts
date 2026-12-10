import { ExecutionRequest } from '../execution-plan/execution-queue.model';

/** 0124: um passo do balão "trabalhando" (feito ou em andamento). */
export interface LiveStep {
  key: string;
  label: string;
  done: boolean;
}

/** Na fila (nenhuma máquina pegou o pedido ainda). */
export function liveWaiting(run: ExecutionRequest | null | undefined): boolean {
  return run?.status === 'queued';
}

/**
 * Passos para o balão: os recentes já feitos (✓) e o atual por último (girando) — no máximo `max`, sem repetir o mesmo rótulo
 * seguido (ler 5 arquivos vira um passo só).
 */
export function liveSteps(run: ExecutionRequest | null | undefined, max = 5): LiveStep[] {
  if (!run || run.status === 'queued') return [];
  const recent = (run.recentActivities ?? []).filter((a) => !!a?.label);
  const current = run.currentActivity?.label ?? null;
  const steps: LiveStep[] = [];
  for (const a of recent) {
    if (steps.length && steps[steps.length - 1].label === a.label) continue;
    steps.push({ key: `${a.at}|${a.label}`, label: a.label, done: true });
  }
  if (current) {
    if (steps.length && steps[steps.length - 1].label === current) steps.pop();
    steps.push({ key: `now|${current}`, label: current, done: false });
  }
  return steps.slice(-max);
}

/** "agora", "12 s", "1 min 05 s". */
export function elapsedText(from: number, now: number): string {
  if (!from || isNaN(from)) return '';
  const s = Math.max(0, Math.round((now - from) / 1000));
  if (s < 3) return 'agora';
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${String(s % 60).padStart(2, '0')} s`;
}
