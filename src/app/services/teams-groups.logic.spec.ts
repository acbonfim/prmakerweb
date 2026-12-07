import {
  TeamsGroup, TeamsTemplate, approvalNeedsSetup, approvalUnavailable, approvalUsesGroups, blockerState, blockerWhere, canEditTeamsTask,
  defaultApprovalGroup, groupChips, groupDraft, groupDraftError, groupNameOf, groupOptions, groupRequest, insertAtCursor, isAvailableGroup,
  parseDeleteConflict, previewKey, sortGroups, teamsApiError, teamsMarkdownHtml, teamsTaskOutput, templateDraft, templateDraftError,
  templateFitsGroup, templateNameOf, templateOptions, templateRequest, titleColorCss, toId, variableToken
} from './teams-groups.logic';

function group(id: number, name: string, extra: Partial<TeamsGroup> = {}): TeamsGroup {
  return { id, name, active: true, configured: true, available: true, canEdit: true, ...extra };
}

function tpl(id: number | null, name: string, extra: Partial<TeamsTemplate> = {}): TeamsTemplate {
  return { id, name, active: true, canEdit: true, groupIds: [], ...extra };
}

describe('0122 — grupos do Teams (teams-groups.logic)', () => {
  describe('situação do grupo', () => {
    it('ativo, sem URL, sugestão e aprovação automática viram selos', () => {
      const labels = groupChips({ active: true, configured: false, suggested: true, approvalDefault: true }).map((c) => c.label);
      expect(labels).toEqual(['Ativo', 'Sem URL do Workflow', 'Sugestão', 'Grupo da aprovação automática']);
    });

    it('inativo e configurado mostra só "Inativo"', () => {
      expect(groupChips({ active: false, configured: true }).map((c) => c.label)).toEqual(['Inativo']);
    });

    it('ordena os disponíveis primeiro e depois pelo nome (sem acento/caixa)', () => {
      const list = sortGroups([group(1, 'beta', { available: false }), group(2, 'Zeta'), group(3, 'Álvaro')]);
      expect(list.map((g) => g.id)).toEqual([3, 2, 1]);
    });
  });

  describe('combobox de grupos', () => {
    const groups = [group(1, 'Dev'), group(2, 'QA', { available: false, configured: false }), group(3, 'Gestão', { approvalDefault: true })];

    it('só os disponíveis, com o id em texto', () => {
      const opts = groupOptions(groups);
      expect(opts.map((o) => o.value)).toEqual(['1', '3']);
      expect(opts.find((o) => o.value === '3')?.hint).toBe('aprovação automática');
    });

    it('includeUnavailable traz os demais com a dica', () => {
      const opts = groupOptions(groups, { includeUnavailable: true });
      expect(opts.find((o) => o.value === '2')?.hint).toBe('sem URL');
    });

    it('o valor atual indisponível continua na lista, marcado', () => {
      const opts = groupOptions(groups, { current: '2' });
      expect(opts.find((o) => o.value === '2')).toEqual(jasmine.objectContaining({ label: 'QA', hint: 'indisponível' }));
      const unknown = groupOptions(groups, { current: '9', currentName: 'Antigo' });
      expect(unknown.find((o) => o.value === '9')?.label).toBe('Antigo');
    });

    it('nome, id e disponibilidade', () => {
      expect(groupNameOf(groups, 3)).toBe('Gestão');
      expect(groupNameOf(groups, '9', 'Velho')).toBe('Velho');
      expect(groupNameOf(groups, '')).toBe('');
      expect(toId('12')).toBe(12);
      expect(toId('x')).toBeNull();
      expect(toId(null)).toBeNull();
      expect(isAvailableGroup(groups, '1')).toBeTrue();
      expect(isAvailableGroup(groups, '2')).toBeFalse();
    });
  });

  describe('formulário do grupo', () => {
    it('novo grupo começa ativo e exige o nome', () => {
      const d = groupDraft(null);
      expect(d.active).toBeTrue();
      expect(groupDraftError(d)).toContain('nome');
    });

    it('URL sem https é recusada; vazia é aceita (fica sem URL)', () => {
      expect(groupDraftError({ ...groupDraft(null), name: 'Dev', webhookUrl: 'http://x' })).toContain('https://');
      expect(groupDraftError({ ...groupDraft(null), name: 'Dev', webhookUrl: '' })).toBeNull();
    });

    it('o corpo limpa os textos e converte o modelo padrão', () => {
      const req = groupRequest({ name: ' Dev ', description: ' ', webhookUrl: '', active: false, defaultTemplateId: '7' });
      expect(req).toEqual({ name: 'Dev', description: null, webhookUrl: null, active: false, defaultTemplateId: 7 });
    });

    it('editar carrega o grupo (modelo padrão em texto)', () => {
      const d = groupDraft(group(1, 'Dev', { defaultTemplateId: 4, webhookUrl: 'https://a' }));
      expect(d.defaultTemplateId).toBe('4');
      expect(d.webhookUrl).toBe('https://a');
    });
  });

  describe('remoção recusada (409)', () => {
    it('lê o erro e a lista', () => {
      const c = parseDeleteConflict({ status: 409, error: { error: 'Em uso', blockers: [{ card: '78123', itemNumber: 4, taskNumber: 12, status: 'pending' }] } });
      expect(c?.error).toBe('Em uso');
      expect(c?.blockers.length).toBe(1);
    });

    it('409 sem corpo tem texto padrão; outro status = null', () => {
      expect(parseDeleteConflict({ status: 409 })?.error).toContain('em uso');
      expect(parseDeleteConflict({ status: 500 })).toBeNull();
    });

    it('descreve onde e a situação', () => {
      expect(blockerWhere({ card: '78123', itemNumber: 4, taskNumber: 12 })).toBe('Card 78123 · item #4 · sub-tarefa #12');
      expect(blockerWhere({})).toBe('Configurações');
      expect(blockerState({ status: 'held', recurring: true })).toBe('pausada, recorrente');
      expect(blockerState({ status: 'pending', scheduledAt: '2026-12-10T14:05:00' })).toBe('pendente, agendada para 10/12 14:05');
    });
  });

  describe('erros', () => {
    it('usa o {error} do corpo, o 403 e a falta de conexão', () => {
      expect(teamsApiError({ status: 400, error: { error: 'URL inválida' } }, 'x')).toBe('URL inválida');
      expect(teamsApiError({ status: 403 }, 'x')).toContain('permissão');
      expect(teamsApiError({ status: 0 }, 'Falhou.')).toContain('Sem conexão');
      expect(teamsApiError({ status: 500, error: '<html>' }, 'Falhou.')).toBe('Falhou.');
    });
  });

  describe('modelos', () => {
    const templates = [
      tpl(null, 'Pedido de aprovação de PR', { key: 'pr-approval', system: true, canEdit: false }),
      tpl(1, 'Aviso livre'),
      tpl(2, 'Pronto para QA', { groupIds: [5] }),
      tpl(3, 'Outro grupo', { groupIds: [6] }),
      tpl(4, 'Inativo', { active: false })
    ];

    it('valem para o grupo os ligados a ele e os sem grupo; ligados primeiro', () => {
      const opts = templateOptions(templates, { groupId: '5' });
      expect(opts.map((o) => o.value)).toEqual(['2', '1']);
      expect(opts[0].hint).toBe('deste grupo');
    });

    it('sem grupo: todos os ativos, sem o do sistema', () => {
      expect(templateOptions(templates).map((o) => o.value)).toEqual(['1', '3', '2']);
      expect(templateOptions(templates, { includeSystem: true }).some((o) => o.value === 'pr-approval')).toBeTrue();
    });

    it('valor atual fora da lista continua (com o nome)', () => {
      const opts = templateOptions(templates, { groupId: '5', current: 'pr-approval' });
      expect(opts.find((o) => o.value === 'pr-approval')?.label).toBe('Pedido de aprovação de PR');
    });

    it('nomes e encaixe no grupo', () => {
      expect(templateNameOf(templates, '')).toBe('Sem modelo');
      expect(templateNameOf(templates, '2')).toBe('Pronto para QA');
      expect(templateNameOf([], 'pr-approval')).toBe('Pedido de aprovação de PR');
      expect(templateFitsGroup({ groupIds: [] }, '9')).toBeTrue();
      expect(templateFitsGroup({ groupIds: [5] }, '9')).toBeFalse();
    });

    it('formulário: exige nome e título ou texto; botão precisa de link', () => {
      const d = templateDraft(null, 5);
      expect(d.groupIds).toEqual(['5']);
      expect(d.titleColor).toBe('Default');
      expect(templateDraftError(d)).toContain('nome');
      expect(templateDraftError({ ...d, name: 'X' })).toContain('título');
      expect(templateDraftError({ ...d, name: 'X', body: 'oi', buttonText: 'Abrir' })).toContain('link');
      expect(templateDraftError({ ...d, name: 'X', body: 'oi', buttonText: 'Abrir', buttonUrl: '{cardUrl}' })).toBeNull();
      expect(templateRequest({ ...d, name: 'X', groupIds: ['5', 'x'] }).groupIds).toEqual([5]);
    });

    it('variáveis: chave entre chaves e inserção no cursor', () => {
      expect(variableToken('card')).toBe('{card}');
      expect(variableToken('{card}')).toBe('{card}');
      expect(insertAtCursor('Olá !', '{author}', 4, 4)).toEqual({ text: 'Olá {author}!', caret: 12 });
      expect(insertAtCursor('abc', 'X', 1, 2)).toEqual({ text: 'aXc', caret: 2 });
      expect(insertAtCursor(null, 'X')).toEqual({ text: 'X', caret: 1 });
    });

    it('cor do título conhecida e desconhecida', () => {
      expect(titleColorCss('good')).toBe('#3fb950');
      expect(titleColorCss('roxo')).toBe(titleColorCss('Default'));
    });
  });

  describe('prévia', () => {
    it('markdown simples, com o HTML escapado', () => {
      expect(teamsMarkdownHtml('**PR** pronto\n<b>x</b>')).toBe('<b>PR</b> pronto<br>&lt;b&gt;x&lt;/b&gt;');
      expect(teamsMarkdownHtml('- um\n- dois')).toBe('<ul><li>um</li><li>dois</li></ul>');
      expect(teamsMarkdownHtml('[card](https://x.y/1)')).toContain('<a href="https://x.y/1"');
      expect(teamsMarkdownHtml('nome_do_arquivo')).toBe('nome_do_arquivo');
    });

    it('a chave só muda quando o cartão muda', () => {
      expect(previewKey({ title: 'a' })).toBe(previewKey({ title: 'a', body: null }));
      expect(previewKey({ title: 'a' })).not.toBe(previewKey({ title: 'b' }));
    });
  });

  describe('sub-tarefa de mensagem', () => {
    it('o grupo pode ser trocado antes do envio ou depois da falha', () => {
      expect(canEditTeamsTask({ kind: 'teams-message', status: 'pending' })).toBeTrue();
      expect(canEditTeamsTask({ kind: 'teams-message', status: 'failed' })).toBeTrue();
      expect(canEditTeamsTask({ kind: 'teams-message', status: 'running' })).toBeFalse();
      expect(canEditTeamsTask({ kind: 'teams-message', status: 'completed' })).toBeFalse();
      expect(canEditTeamsTask({ kind: 'teams-message', status: 'running', held: true })).toBeTrue();
      expect(canEditTeamsTask({ kind: 'code', status: 'pending' })).toBeFalse();
    });

    it('lê output.teams (objeto ou texto JSON)', () => {
      const out = teamsTaskOutput({ teams: { groupId: 3, groupName: 'Dev', sentAt: '2026-12-07T10:00:00', prs: [{ number: 12, url: 'https://g/pr/12' }, {}] } });
      expect(out?.groupName).toBe('Dev');
      expect(out?.prs.length).toBe(1);
      expect(teamsTaskOutput(JSON.stringify({ teams: { groupName: 'QA' } }))?.groupName).toBe('QA');
      expect(teamsTaskOutput({ other: 1 })).toBeNull();
      expect(teamsTaskOutput('não é json')).toBeNull();
    });
  });

  describe('pedido de aprovação (botão)', () => {
    const groups = [group(1, 'Dev'), group(2, 'QA', { available: false })];

    it('com grupos prontos usa a escolha do grupo e não exige o Workflow pessoal', () => {
      const st = { available: true, configured: false, groupsAvailable: 2 };
      expect(approvalUsesGroups(st)).toBeTrue();
      expect(approvalNeedsSetup(st)).toBeFalse();
      expect(approvalUnavailable({ available: false, groupsAvailable: 1 })).toBeFalse();
    });

    it('sem grupos continua como antes (configurar o Workflow pessoal)', () => {
      expect(approvalNeedsSetup({ available: true, configured: false, groupsAvailable: 0 })).toBeTrue();
      expect(approvalUnavailable({ available: false })).toBeTrue();
      expect(approvalUnavailable(null)).toBeTrue();
    });

    it('grupo inicial: o das Configurações se disponível, senão o primeiro pronto', () => {
      expect(defaultApprovalGroup({ approvalGroupId: 1 }, groups)).toBe('1');
      expect(defaultApprovalGroup({ approvalGroupId: 2 }, groups)).toBe('1');
      expect(defaultApprovalGroup(null, [])).toBeNull();
    });
  });
});
