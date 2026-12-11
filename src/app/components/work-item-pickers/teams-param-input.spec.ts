import { isHiddenParam, paramDisplay, paramInput } from './param-input';
import { executorLabel, kindInfo } from '../work-items/work-item.model';

describe('0122 — mensagem no Teams nas sub-tarefas (param-input)', () => {
  it('group e template da mensagem no Teams viram as escolhas do Teams', () => {
    expect(paramInput({ key: 'group' }, 'teams-message')).toBe('teams-group');
    expect(paramInput({ key: 'template' }, 'teams-message')).toBe('teams-template');
    expect(paramInput({ key: 'message' }, 'teams-message')).toBe('textarea');
  });

  it('fora da mensagem no Teams, group/template continuam texto', () => {
    expect(paramInput({ key: 'group' }, 'manual')).toBe('text');
    expect(paramInput({ key: 'template' })).toBe('text');
  });

  it('o input do catálogo vale direto', () => {
    expect(paramInput({ key: 'x', input: 'teams-group' })).toBe('teams-group');
    expect(paramInput({ key: 'x', input: 'TEAMS-TEMPLATE' })).toBe('teams-template');
  });

  it('groupName não aparece como campo na mensagem no Teams', () => {
    expect(isHiddenParam('teams-message', 'groupName')).toBeTrue();
    expect(isHiddenParam('manual', 'groupName')).toBeFalse();
    expect(isHiddenParam('teams-message', 'group')).toBeFalse();
  });

  it('leitura mostra os nomes do grupo e do modelo', () => {
    const names = { '3': 'Somente Dev', '7': 'Card pronto para QA' };
    expect(paramDisplay('teams-group', '3', [], names)).toBe('Somente Dev');
    expect(paramDisplay('teams-group', '9', [], names)).toBe('Grupo 9');
    expect(paramDisplay('teams-template', '7', [], names)).toBe('Card pronto para QA');
    expect(paramDisplay('teams-template', '', [], names)).toBe('Sem modelo');
    expect(paramDisplay('teams-template', 'pr-approval')).toBe('Pedido de aprovação de PR');
  });

  it('kind e executor da mensagem no Teams', () => {
    expect(kindInfo('teams-message')).toEqual({ label: 'Mensagem no Teams', icon: 'forum' });
    expect(executorLabel('claude', 'teams-message')).toBe('PRMake (automático)');
    // Card 80291: a espera do merge também é do servidor.
    expect(executorLabel('claude', 'pr-merge')).toBe('PRMake (automático)');
    expect(kindInfo('pr-merge')).toEqual({ label: 'Aguardar o merge', icon: 'merge' });
    expect(executorLabel('user')).toBe('Você');
    expect(executorLabel('claude', 'code')).toBe('Claude');
  });
});
