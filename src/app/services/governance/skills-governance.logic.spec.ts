import { SkillOverride, SkillSection, SmartActionsCatalog, SmartPoint } from './skills-governance.model';
import {
  buildOutline, cleanHeading, filterSkills, govApiError, groupActions, isConflict, overridesOfSection, patchJson, pointDirty, pointDraft,
  pointResetBody, pointSaveBody, previewRows, sameHeading, sectionBody, sectionDraft, sectionMarkdown, sectionOverride, stripMarkers, toolFields,
  validKey, validateDraft, validateKind, validatePointDraft, validateTool,
} from './skills-governance.logic';

const MD = [
  '# Analisar bug', // 1
  '', // 2
  'Intro.', // 3
  '## Regras que valem sempre', // 4
  '- nunca mesclar', // 5
  '### Detalhe', // 6
  'sub', // 7
  '## Fluxo', // 8
  '<!-- governança do PRMake: ajuste A3 (revisão 2) -->', // 9
  '', // 10
  'passo 1', // 11
  '```bash', // 12
  '# comentário, não título', // 13
  '```', // 14
].join('\n');

const SECTIONS: SkillSection[] = [
  { heading: 'Analisar bug', level: 1, line: 1, main: false, fromGovernance: false, size: 10 },
  { heading: 'Regras que valem sempre', level: 2, line: 4, main: true, fromGovernance: false, size: 10 },
  { heading: 'Detalhe', level: 3, line: 6, main: false, fromGovernance: false, size: 4 },
  { heading: 'Fluxo', level: 2, line: 8, main: false, fromGovernance: false, size: 40 },
];

function override(p: Partial<SkillOverride>): SkillOverride {
  return {
    id: 3, code: 'A3', skills: ['analisar-bug'], file: 'SKILL.md', heading: 'Fluxo', mode: 'append', text: 'mais', status: 'active', revision: 2,
    reason: 'teste', origin: 'screen', createdAt: '2026-11-30T10:00:00', createdBy: 'Alex', updatedAt: null, updatedBy: null, history: [], ...p,
  };
}

function point(p: Partial<SmartPoint>): SmartPoint {
  return { id: 'rca:setting', kind: 'setting', label: 'Prompt', help: null, customized: false, ...p };
}

describe('0112 — skills e ações inteligentes na Governança', () => {
  it('índice: principais primeiro, recuo pelo nível e a seção com as subseções (sem as marcas da governança)', () => {
    const o = buildOutline(SECTIONS);
    expect(o.main.map((r) => r.heading)).toEqual(['Regras que valem sempre']);
    expect(o.rows.map((r) => r.indent)).toEqual([0, 1, 2, 1]);
    expect(sectionMarkdown(MD, SECTIONS, SECTIONS[1])).toBe('## Regras que valem sempre\n- nunca mesclar\n### Detalhe\nsub');
    expect(sectionBody(MD, SECTIONS, SECTIONS[1])).toBe('- nunca mesclar\n### Detalhe\nsub');
    const fluxo = sectionMarkdown(MD, SECTIONS, SECTIONS[3]);
    expect(fluxo).not.toContain('governança do PRMake');
    expect(fluxo).toContain('# comentário, não título');
    expect(sectionMarkdown(MD, SECTIONS, null)).toBe('');
    expect(stripMarkers('a\n<!-- governança do PRMake: ajuste A12 (revisão 1) -->\n\n\nb')).toBe('a\n\nb');
  });

  it('títulos: sem acento/caixa/#, e o sufixo da seção que sumiu não atrapalha', () => {
    expect(cleanHeading('## Fluxo  principal')).toBe('Fluxo principal');
    expect(cleanHeading('Fluxo (ajuste da governança — a seção original não existe mais nesta versão)')).toBe('Fluxo');
    expect(sameHeading('Situação atual', 'situacao   ATUAL')).toBeTrue();
    expect(sameHeading('Fluxo', 'Regras')).toBeFalse();
  });

  it('ajustes da seção: só os ativos do mesmo título; o editor parte do ajuste existente ou de "acrescentar" vazio', () => {
    const list = [override({}), override({ id: 4, code: 'A4', status: 'disabled' }), override({ id: 5, code: 'A5', heading: 'Regras', mode: 'replace' })];
    expect(overridesOfSection(list, 'fluxo').map((o) => o.code)).toEqual(['A3']);
    expect(sectionOverride(list, 'Fluxo')?.code).toBe('A3');
    const fromExisting = sectionDraft('analisar-bug', 'SKILL.md', 'Fluxo', sectionOverride(list, 'Fluxo'));
    expect(fromExisting).toEqual(jasmine.objectContaining({ id: 3, mode: 'append', text: 'mais', expectedRevision: 2 }));
    const fresh = sectionDraft('analisar-bug', 'SKILL.md', '## Fluxo', null);
    expect(fresh).toEqual(jasmine.objectContaining({ id: null, mode: 'append', text: '', heading: 'Fluxo', skills: ['analisar-bug'] }));
    expect(validateDraft(fresh)).toContain('texto');
    expect(validateDraft({ ...fresh, text: 'x' })).toContain('motivo');
    expect(validateDraft({ ...fresh, text: 'x', reason: 'r' })).toBeNull();
    expect(validateDraft({ ...fresh, mode: 'add', heading: ' ', text: 'x', reason: 'r' })).toContain('título');
  });

  it('prévia: antes × depois por skill, com o tipo da mudança e sem as marcas', () => {
    const rows = previewRows([
      { skill: 'a', file: 'SKILL.md', heading: 'X', before: 'velho', after: '<!-- governança do PRMake: ajuste A0 (revisão 0) -->\n\nnovo' },
      { skill: 'b', file: 'SKILL.md', heading: 'X', before: null, after: 'novo' },
      { skill: 'c', file: 'SKILL.md', heading: 'X', before: 'igual', after: 'igual' },
      { skill: 'd', file: 'SKILL.md', heading: 'X', before: 'algo', after: null },
    ]);
    expect(rows.map((r) => r.change)).toEqual(['changed', 'new', 'same', 'missing']);
    expect(rows[0].after).toBe('novo');
  });

  it('lista das skills: busca sem acento e as ajustadas primeiro', () => {
    const s = (name: string, overrides: number, description = '') =>
      ({ name, description, version: 'v', baseVersion: 'v', overrides, changedAt: null, changedBy: null, missing: 0, fileCount: 1, size: 1, files: ['SKILL.md'] });
    const list = [s('base-solvace', 0, 'Base de conhecimento'), s('analisar-bug', 0), s('gerar-prmake', 2, 'Gera a descrição')];
    expect(filterSkills(list, '').map((x) => x.name)).toEqual(['gerar-prmake', 'analisar-bug', 'base-solvace']);
    expect(filterSkills(list, 'DESCRICAO').map((x) => x.name)).toEqual(['gerar-prmake']);
  });

  it('ações: agrupadas na ordem do catálogo, grupo desconhecido em "Outras", busca pelos pontos', () => {
    const catalog: SmartActionsCatalog = {
      groups: [{ key: 'textos', title: 'Textos' }, { key: 'pr', title: 'PR' }],
      actions: [
        { key: 'rca', group: 'pr', name: 'RCA', description: '', runsOn: [], points: [point({ label: 'Orientação do RCA' })] },
        { key: 'resumo', group: 'textos', name: 'Resumo não técnico', description: '', runsOn: [], points: [] },
        { key: 'x', group: 'novo', name: 'Outra', description: '', runsOn: [], points: [] },
      ],
    };
    expect(groupActions(catalog).map((g) => `${g.title}:${g.actions.length}`)).toEqual(['Textos:1', 'PR:1', 'Outras:1']);
    expect(groupActions(catalog, 'orientacao').map((g) => g.actions[0].key)).toEqual(['rca']);
    expect(groupActions(null)).toEqual([]);
  });

  it('pontos: rascunho, o que mudou e o corpo da gravação de cada tipo', () => {
    const setting = point({ value: 'atual', exists: true });
    const d = pointDraft(setting);
    expect(d.value).toBe('atual');
    expect(pointDirty(setting, d)).toBeFalse();
    expect(pointDraft(point({ value: 'padrão', exists: false })).value).toBe('');
    expect(validatePointDraft(setting, { ...d, value: ' ' })).toContain('padrão');
    expect(validatePointDraft(setting, { ...d, value: 'novo' })).toContain('motivo');
    expect(pointSaveBody(setting, { ...d, value: 'novo', reason: ' r ' }))
      .toEqual({ id: 'rca:setting', reset: false, reason: 'r', value: 'novo', expected: 'atual', hasExpected: true });
    expect(pointResetBody(point({ exists: false, value: 'x' }), '')).toEqual(jasmine.objectContaining({ reset: true, expected: null, hasExpected: true }));

    const section = point({ id: 's', kind: 'section', skill: 'analisar-bug', overrideText: 'extra',
      override: { id: 7, mode: 'replace', status: 'active', revision: 3, updatedAt: null, updatedBy: null, reason: null } });
    const sd = pointDraft(section);
    expect(sd).toEqual(jasmine.objectContaining({ mode: 'replace', value: 'extra', skills: ['analisar-bug'] }));
    expect(pointSaveBody(section, { ...sd, reason: 'r' })).toEqual(jasmine.objectContaining({ mode: 'replace', expectedRevision: 3, hasExpected: false }));
    expect(pointDraft(point({ kind: 'section', override: null })).mode).toBe('append');

    const orientation = point({ id: 'o', kind: 'orientation', skills: undefined, defaultSkills: ['a', 'b'] });
    const od = pointDraft(orientation);
    expect(od.skills).toEqual(['a', 'b']);
    expect(pointDirty(orientation, { ...od, skills: ['b', 'a'] })).toBeFalse();
    expect(validatePointDraft(orientation, { ...od, value: 'x', skills: [], reason: 'r' })).toContain('skill');
    expect(pointSaveBody(orientation, { ...od, value: 'x', reason: 'r' })).toEqual(jasmine.objectContaining({ skills: ['a', 'b'], value: 'x' }));
  });

  it('ferramenta: JSON validado como a API, campos lidos do JSON e reescritos nele', () => {
    expect(validateTool('').error).toContain('vazio');
    expect(validateTool('[1]').error).toContain('objeto');
    expect(validateTool('{').error).toContain('JSON inválido');
    expect(validateTool('{"title":"T"}').error).toContain('sub-tarefa');
    expect(validateTool('{"title":"T","tasks":[{"title":"a"}]}').error).toContain('kind');
    expect(validateTool('{"title":"T","tasks":[{"title":"a","kind":"zzz"}]}', ['code']).error).toContain("'zzz'");
    expect(validateTool('{"title":"T","tasks":[{"title":"a","kind":"code"}],"ask":{}}', ['code']).error).toContain('ask');
    expect(validateTool('{"title":"T","tasks":[{"title":"a","kind":"code"}]}', ['code']).value).not.toBeNull();

    const json = '{"key":"pr","title":"PR","tasks":[{"title":"a","kind":"code"}]}';
    expect(toolFields(JSON.parse(json))).toEqual({ title: 'PR', description: '', group: '', disabled: false });
    const off = patchJson(json, { disabled: true })!;
    expect(JSON.parse(off).disabled).toBeTrue();
    expect(JSON.parse(patchJson(off, { disabled: false })!).disabled).toBeUndefined();
    expect(patchJson('{', { title: 'x' })).toBeNull();

    expect(validateKind('{"label":"L","executor":"robo"}').error).toContain('executor');
    expect(validateKind('{"label":"L","executor":"user"}').value).not.toBeNull();
    expect(validKey('nova-ferramenta')).toBeTrue();
    expect(validKey('Nova')).toBeFalse();
  });

  it('erros da API: { error } dos controllers 0112 e o 409 de conflito', () => {
    expect(govApiError({ status: 400, error: { error: 'Seção não existe.' } }, 'x')).toBe('Seção não existe.');
    expect(govApiError({ status: 500, error: { message: 'Falhou' } }, 'x')).toBe('Falhou');
    expect(govApiError({ status: 403, error: null }, 'x')).toContain('administradores');
    expect(govApiError(null, 'padrão')).toBe('padrão');
    expect(isConflict({ status: 409 })).toBeTrue();
    expect(isConflict({ status: 400 })).toBeFalse();
  });
});
