import { analysisDeliverables, cardHandledByItems, isAnalysisItem, isHandlingItem, isInitialAnalysisItem, pickAnalysisFile, sessionView } from './analysis-overview';
import { WorkItemFile } from './work-item-files';

const file = (name: string, kind = 'analysis', at = '2026-11-11T14:00:00Z', source: WorkItemFile['source'] = 'plan'): WorkItemFile =>
  ({ id: name, name, kind, source, updatedAt: at } as WorkItemFile);

describe('analysis-overview (card 78262)', () => {
  it('reconhece o item que espelha a análise', () => {
    expect(isAnalysisItem({ type: 'analysis', origin: 'analysis', planPhase: 'analysis' })).toBeTrue();
    expect(isAnalysisItem({ type: 'fix', origin: 'correction', planPhase: 'correction' })).toBeFalse();
    expect(isAnalysisItem(null)).toBeFalse();
  });

  it('escolhe o analise*.md mais recente, nunca soluções nem o plano completo', () => {
    const files = [
      file('solucoes.md', 'analysis', '2026-11-11T15:00:00Z'),
      file('analise-inicial.md', 'analysis', '2026-11-11T13:00:00Z'),
      file('analise-inicial-v2.md', 'analysis', '2026-11-11T14:30:00Z'),
      file('analise-completa-item-744.md', 'analysis', '2026-11-11T16:00:00Z', 'document'),
      file('00_78262_consulta.sql', 'script')
    ];
    expect(pickAnalysisFile(files)?.name).toBe('analise-inicial-v2.md');
    expect(pickAnalysisFile([file('solucoes.md')])).toBeNull();
  });

  it('marca o entregável pelo andamento das etapas', () => {
    const tasks = [
      { stepKey: 'publicar', status: 'completed' },
      { stepKey: 'propor-solucoes', status: 'waiting' }
    ] as any;
    const open = analysisDeliverables({ tasks, status: 'waiting' }, false, false);
    expect(open.map((d) => d.done)).toEqual([true, false, false]);
    const done = analysisDeliverables({ tasks, status: 'completed' }, false, true);
    expect(done.every((d) => d.done)).toBeTrue();
  });

  it('investigação do Especialista não é a análise inicial — o botão continua (card 79047)', () => {
    expect(isInitialAnalysisItem({ origin: 'analysis', planPhase: 'analysis' })).toBeTrue();
    expect(isInitialAnalysisItem({ origin: 'analysis', planPhase: null })).toBeTrue();
    expect(isInitialAnalysisItem({ origin: 'specialist', planPhase: null })).toBeFalse();
    expect(isInitialAnalysisItem({ origin: 'user', planPhase: null })).toBeFalse();
    expect(isInitialAnalysisItem({ origin: 'correction', planPhase: 'correction' })).toBeFalse();
    expect(isInitialAnalysisItem(null)).toBeFalse();
  });

  it('card tratado pelos itens não oferece a análise do botão (card 79155)', () => {
    const fix = { type: 'fix', status: 'completed', planId: null } as const;
    const data = { type: 'data', status: 'waiting', planId: null } as const;
    expect(isHandlingItem(fix)).toBeTrue();
    expect(isHandlingItem(data)).toBeTrue();
    expect(isHandlingItem({ type: 'fix', status: 'cancelled', planId: null })).toBeFalse();      // descartado
    expect(isHandlingItem({ type: 'fix', status: 'completed', planId: 'p1' })).toBeFalse();      // espelho do plano
    expect(isHandlingItem({ type: 'analysis', status: 'completed', planId: null })).toBeFalse(); // investigação (79047)
    expect(isHandlingItem({ type: 'text', status: 'completed', planId: null })).toBeFalse();     // resumo do pedido
    expect(cardHandledByItems([fix, data])).toBeTrue();
    expect(cardHandledByItems([{ type: 'analysis', status: 'running', planId: null }])).toBeFalse();
    expect(cardHandledByItems([])).toBeFalse();
  });
});

describe('sessionView (a análise abre na Sessão de execução)', () => {
  it('sem a análise escrita: sempre a execução', () => {
    expect(sessionView(null, false, 'waiting')).toBe('run');
    expect(sessionView('analysis', false, 'completed')).toBe('run');
  });

  it('com a análise: abre nela quando o Claude para (esperando a decisão ou concluído)', () => {
    expect(sessionView(null, true, 'waiting')).toBe('analysis');
    expect(sessionView(null, true, 'completed')).toBe('analysis');
  });

  it('trabalhando ou na fila: mostra a execução', () => {
    expect(sessionView(null, true, 'running')).toBe('run');
    expect(sessionView(null, true, 'queued')).toBe('run');
  });

  it('a escolha da pessoa vale por cima', () => {
    expect(sessionView('run', true, 'waiting')).toBe('run');
    expect(sessionView('analysis', true, 'running')).toBe('analysis');
  });
});
