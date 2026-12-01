import { FlowStage } from '../../services/governance/flows-governance.model';
import { WorkTask } from './work-item.model';
import { flowProgress, stageMatches } from './work-item-flow.logic';

function stage(key: string, p: Partial<FlowStage> = {}): FlowStage {
  return { key, title: key, kind: 'task', executor: 'claude', unblock: null, devopsState: null, optional: false, notes: null, ...p };
}

function task(number: number, stepKey: string, status: WorkTask['status']): WorkTask {
  return { id: `t${number}`, number, order: number, title: stepKey, kind: 'task', executor: 'claude', params: {}, status, stepKey };
}

/** O fluxo bug-script-chamado e o plano do card 79229 (script refeito, chamado #1260 pulado e substituído pela #1287). */
const flow = { stages: [stage('preparar-script-*'), stage('chamado-*', { kind: 'ticket', executor: 'user' }), stage('validar-chamado-*'), stage('fechar-card')] };

describe('onde estou no fluxo (0113)', () => {
  it('chave com * casa o prefixo; sem * só igual', () => {
    expect(stageMatches('chamado-*', 'chamado-restaurar-rnc')).toBeTrue();
    expect(stageMatches('chamado-*', 'validar-chamado-x')).toBeFalse();
    expect(stageMatches('fechar-card', 'fechar-card')).toBeTrue();
    expect(stageMatches('fechar-card', null)).toBeFalse();
  });

  it('card 79229: o chamado substituído conta pela etapa viva e a etapa atual é o chamado', () => {
    const p = flowProgress(flow, [
      task(1259, 'preparar-script-restaurar-rnc', 'completed'),
      task(1286, 'pedido-refazer-o-script-da-rnc-9177', 'completed'),
      task(1260, 'chamado-restaurar-rnc', 'cancelled'),
      task(1287, 'chamado-devolver-o-script', 'waiting'),
      task(1261, 'validar-chamado-restaurar-rnc', 'pending'),
      task(1262, 'fechar-card', 'pending'),
    ]);
    expect(p.stages.map((s) => s.state)).toEqual(['done', 'current', 'todo', 'todo']);
    expect(p.current?.stage.key).toBe('chamado-*');
    expect(p.outside).toEqual([]); // pedido-* é desvio de propósito
  });

  it('etapa que o plano não tem fica ausente; etapa do plano sem lugar no fluxo aparece como fora', () => {
    const p = flowProgress(flow, [task(1, 'preparar-script-x', 'completed'), task(2, 'mapear-deploy-aws', 'pending'), task(3, 'fechar-card', 'running')]);
    expect(p.stages.map((s) => s.state)).toEqual(['done', 'absent', 'absent', 'current']);
    expect(p.outside.map((t) => t.number)).toEqual([2]);
  });
});
