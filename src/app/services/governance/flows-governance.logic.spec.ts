import { FlowDefinition, FlowView } from './flows-governance.model';
import {
  addSignal, askSpecialistText, blankStage, cleanFlow, executorLook, filterFlows, flowBadge, flowDirty, groupFlows, moveStage, shortWhen,
  stageIcon, toDraft, validateFlowDraft,
} from './flows-governance.logic';

function flow(p: Partial<FlowView>): FlowView {
  return {
    key: 'bug-script', type: 'bug', title: 'Dados por script', when: 'Dado errado no banco do cliente.\nSegunda linha.',
    signals: ['script-user-action'], stages: [
      { key: 'preparar-script-*', title: 'Preparar o script', kind: 'task', executor: 'claude', unblock: null, devopsState: null, optional: false, notes: null },
      { key: 'chamado-*', title: 'Chamado', kind: 'ticket', executor: 'user', unblock: 'chamado resolvido', devopsState: null, optional: false, notes: null },
    ],
    detours: [{ when: 'Script recusado', then: 'Refazer e devolver no mesmo chamado' }], closing: 'Test in Production',
    source: 'default', customized: false, status: 'active', revision: null, updatedAt: null, updatedBy: null, reason: null, ...p,
  };
}

describe('0113 — fluxos na Governança (lógica)', () => {
  it('agrupa na ordem Bug, US, RCA, só os grupos com fluxo, por título', () => {
    const groups = groupFlows([
      flow({ key: 'rca-us', type: 'rca', title: 'US de RCA' }),
      flow({ key: 'b2', title: 'Zeta' }),
      flow({ key: 'b1', title: 'Alfa' }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Bug', 'RCA']);
    expect(groups[0].flows.map((f) => f.title)).toEqual(['Alfa', 'Zeta']);
  });

  it('filtra por tipo e busca sem acento em título, sinais e etapas', () => {
    const list = [flow({}), flow({ key: 'us-melhoria', type: 'us', title: 'Melhoria', signals: [], stages: [] })];
    expect(filterFlows(list, '', 'us').map((f) => f.key)).toEqual(['us-melhoria']);
    expect(filterFlows(list, 'SCRIPT-user', null).map((f) => f.key)).toEqual(['bug-script']);
    expect(filterFlows(list, 'chamado', null).map((f) => f.key)).toEqual(['bug-script']);
    expect(filterFlows(list, 'melhoria', 'bug')).toEqual([]);
  });

  it('badge: desligado > personalizado > padrão', () => {
    expect(flowBadge(flow({ status: 'disabled', customized: true })).label).toBe('desligado');
    expect(flowBadge(flow({ customized: true })).label).toBe('personalizado');
    expect(flowBadge(flow({ source: 'custom' })).label).toBe('personalizado');
    expect(flowBadge(flow({})).label).toBe('padrão');
  });

  it('cores por quem faz e ícone pelo tipo da etapa', () => {
    expect(executorLook('user').color).toBe('#d29922');
    expect(executorLook('auto').label).toContain('automático');
    expect(stageIcon('ticket')).toBe('confirmation_number');
    expect(stageIcon('pr')).toBe('merge');
    expect(stageIcon('desconhecido')).toBe('task_alt');
  });

  it('"quando vale" curto: só a primeira linha, cortada', () => {
    expect(shortWhen('Dado errado.\nOutra')).toBe('Dado errado.');
    expect(shortWhen('a'.repeat(200), 10)).toBe(`${'a'.repeat(9)}…`);
    expect(shortWhen(null)).toBe('');
  });

  it('move etapa para cima/baixo sem sair dos limites', () => {
    expect(moveStage([1, 2, 3], 2, -1)).toEqual([1, 3, 2]);
    expect(moveStage([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveStage([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });

  it('sinais sem repetir nem vazio', () => {
    expect(addSignal(['a'], ' b ')).toEqual(['a', 'b']);
    expect(addSignal(['a'], 'A')).toEqual(['a']);
    expect(addSignal(['a'], '  ')).toEqual(['a']);
  });

  it('valida o rascunho: título, quando, etapas com chave válida e única, desvios completos', () => {
    const ok = toDraft(flow({}));
    expect(validateFlowDraft(ok)).toBeNull();
    expect(validateFlowDraft({ ...ok, title: ' ' })).toContain('título');
    expect(validateFlowDraft({ ...ok, stages: [] })).toContain('pelo menos uma etapa');
    expect(validateFlowDraft({ ...ok, stages: [{ ...blankStage(), title: 'X', key: 'Chamado X' }] })).toContain('inválida');
    expect(validateFlowDraft({ ...ok, stages: [ok.stages[0], { ...ok.stages[1], key: 'preparar-script-*' }] })).toContain('já aparece');
    expect(validateFlowDraft({ ...ok, detours: [{ when: 'x', then: '' }] })).toContain('Desvio 1');
  });

  it('rascunho é cópia (não muda o original); limpeza apara e opcionais vazios viram null; dirty compara', () => {
    const original = flow({});
    const d = toDraft(original);
    d.stages[0].title = 'Mudou';
    d.signals.push('novo');
    expect(original.stages[0].title).toBe('Preparar o script');
    expect(original.signals).toEqual(['script-user-action']);
    const c = cleanFlow({ ...d, title: '  T  ', closing: '  ', stages: [{ ...d.stages[0], unblock: '  ', notes: ' n ' }] });
    expect(c.title).toBe('T');
    expect(c.closing).toBeNull();
    expect(c.stages[0].unblock).toBeNull();
    expect(c.stages[0].notes).toBe('n');
    expect(flowDirty(toDraft(original), original)).toBeFalse();
    expect(flowDirty(d, original)).toBeTrue();
    expect(flowDirty(null, original)).toBeFalse();
  });

  it('texto para o Especialista do PRMake', () => {
    expect(askSpecialistText({ title: 'Dados por script', key: 'bug-script' } as FlowDefinition)).toBe('Fluxo Dados por script (bug-script): ');
  });
});
