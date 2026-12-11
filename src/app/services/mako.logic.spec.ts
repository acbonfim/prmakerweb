import { MakoFeedItem, MakoPrAuthor, MakoState, filterPrAuthors, prAuthorKey, prAuthorKeysOf, prAuthorOptions, ageText, arrivalTip, fullDate, liveTitle, splitRead, browserState, countdown, dateBadge, daysUntil, deviceLabel, hasNews, iconOf, stateLabel, toneOf, whyText } from './mako.logic';

const now = new Date(2026, 11, 10, 10, 0, 0); // quinta, 10/12/2026 10:00 (fuso de quem vê)

function at(days: number, h = 10, m = 0): string {
  return new Date(2026, 11, 10 + days, h, m, 0).toISOString();
}

function item(p: Partial<MakoFeedItem> = {}): MakoFeedItem {
  return {
    id: '1', kind: 'notice', title: 't', liked: false, createdAt: at(0), priority: 1, bumpedAt: at(0), bumps: 0, dismissed: false,
    highlight: false, ...p
  } as MakoFeedItem;
}

function state(p: Partial<MakoState> = {}): MakoState {
  return { key: 'MAKO-x', name: 'Mako', unread: 0, feedUnread: 0, suggestionsOpen: 0, working: false, profile: 'dev', roles: [], activeTasks: 0, ...p };
}

describe('mako.logic (0123)', () => {
  it('conta os dias de calendário', () => {
    expect(daysUntil(at(3), now)).toBe(3);
    expect(daysUntil(at(0, 23), now)).toBe(0);
  });

  it('contagem regressiva como o Muse', () => {
    expect(countdown(at(3), now)).toEqual(jasmine.objectContaining({ lead: 'em', value: '3', tail: 'dias', soon: false }));
    expect(countdown(at(2), now).tail).toBe('depois de amanhã');
    expect(countdown(at(1), now).tail).toBe('amanhã');
    expect(countdown(at(0, 10, 30), now)).toEqual(jasmine.objectContaining({ value: '30', tail: 'min', soon: true }));
    expect(countdown(at(0, 12), now)).toEqual(jasmine.objectContaining({ value: '2', tail: 'horas' }));
    expect(countdown(at(0, 18, 15), now)).toEqual(jasmine.objectContaining({ lead: 'hoje às', tail: '18:15' }));
    expect(countdown(at(-1), now).past).toBeTrue();
  });

  it('selo da data', () => {
    expect(dateBadge(at(3))).toEqual({ month: 'dez', day: '13', weekday: 'dom' });
  });

  it('idade curta', () => {
    expect(ageText(new Date(now.getTime() - 30_000).toISOString(), now)).toBe('agora');
    expect(ageText(new Date(now.getTime() - 5 * 60_000).toISOString(), now)).toBe('5 min');
    expect(ageText(new Date(now.getTime() - 10 * 3_600_000).toISOString(), now)).toBe('10h');
    expect(ageText(new Date(now.getTime() - (2 * 60 + 5) * 60_000).toISOString(), now)).toBe('2h 05min');
    expect(ageText(new Date(now.getTime() - 3 * 86_400_000).toISOString(), now)).toBe('3d');
    expect(ageText(new Date(now.getTime() - (27 * 60) * 60_000).toISOString(), now)).toBe('1d 3h');
  });

  it('tom e ícone pela prioridade e tipo', () => {
    expect(toneOf(item({ priority: 3 }))).toBe('urgent');
    expect(toneOf(item({ priority: 2 }))).toBe('high');
    expect(toneOf(item({ kind: 'suggestion' }))).toBe('idea');
    expect(toneOf(item({ priority: 3, resolvedAt: at(0) }))).toBe('done');
    expect(iconOf(item({ kind: 'reminder' }))).toBe('notifications_active');
    expect(iconOf(item({ icon: 'rate_review' }))).toBe('rate_review');
  });

  it('explica por que o item está no feed', () => {
    expect(whyText(item({ priority: 3, taskId: 'x', bumps: 2 }))).toBe('Prioridade Urgente · de uma tarefa do Mako · voltou para a frente 2 vezes porque continua relevante');
  });

  it('estado do botão', () => {
    expect(hasNews(state())).toBeFalse();
    expect(hasNews(state({ feedUnread: 1 }))).toBeTrue();
    expect(stateLabel(state({ working: true, activity: 'Verificando calendário' }))).toBe('Verificando calendário');
    expect(stateLabel(state({ unread: 2 }))).toBe('2 mensagens novas');
    expect(stateLabel(state())).toBe('Tudo em dia');
  });

  it('permissões e dispositivo', () => {
    expect(browserState('granted')).toBe('granted');
    expect(browserState(undefined)).toBe('unavailable');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe('Chrome no Mac');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1')).toBe('Safari no iPhone/iPad');
  });

  describe('0133: hora ao vivo', () => {
    it('depois do início: começou há N min até o fim; depois, foi às', () => {
      expect(countdown(at(0, 9, 48), now)).toEqual(jasmine.objectContaining({ lead: 'começou há', value: '12', tail: 'min', past: true }));
      expect(countdown(at(0, 8, 30), now)).toEqual(jasmine.objectContaining({ lead: 'foi', tail: 'às 08:30', past: true }));
      // Com o fim informado, vale o fim (reunião de 2 h que começou há 90 min ainda está acontecendo).
      expect(countdown(at(0, 8, 30), now, at(0, 10, 30)).lead).toBe('começou há');
      expect(countdown(at(-1, 8, 30), now)).toEqual(jasmine.objectContaining({ lead: 'foi', tail: 'em 9/12' }));
    });

    it('lembrete troca o "Em 60 min" fixo pelo de agora', () => {
      const r = item({ kind: 'reminder', title: 'Em 60 min: Retrospective Sustain', widget: { type: 'countdown', at: at(0, 9, 0) } });
      expect(liveTitle(r, now)).toBe('Foi às 09:00: Retrospective Sustain');
      expect(liveTitle({ ...r, title: 'Retrospective Sustain', widget: { type: 'countdown', at: at(0, 10, 12) } }, now)).toBe('Em 12 min: Retrospective Sustain');
      expect(liveTitle({ ...r, kind: 'notice', title: 'Nova reunião: Retro' }, now)).toBe('Nova reunião: Retro');
      expect(liveTitle(item({ title: 'Em 5 min: sem cartão' }), now)).toBe('Em 5 min: sem cartão');
    });

    it('data completa e a dica de quando chegou', () => {
      expect(fullDate(at(0, 10, 30))).toBe('qui, 10/12/2026 às 10:30:00');
      const tip = arrivalTip(item({ createdAt: at(0, 9), bumpedAt: at(0, 9, 40), bumps: 1 }));
      expect(tip).toContain('Chegou qui, 10/12/2026 às 09:00:00');
      expect(tip).toContain('Voltou para a frente qui, 10/12/2026 às 09:40:00 (1 vez)');
    });

    it('visto com a tela aberta fica no lugar; já lido antes vai para "Já lidos"', () => {
      const a = item({ id: 'a' });
      const b = item({ id: 'b', readAt: at(0) });
      const c = item({ id: 'c', readAt: at(0) });
      const r = splitRead([a, b, c], new Set(['b']));
      expect(r.fresh.map((x) => x.id)).toEqual(['a', 'b']);
      expect(r.read.map((x) => x.id)).toEqual(['c']);
    });
  });
});

describe('mako.logic — autores dos PRs para revisar', () => {
  const ana: MakoPrAuthor = { userId: 'a1', login: 'ana-gh', name: 'Ana Lúcia', prs: 3, open: 1, lastAt: null };
  const caio: MakoPrAuthor = { userId: null, login: 'Caio-GH', name: 'Caio-GH', prs: 0, open: 2, lastAt: null };

  it('pessoa do PRMake pelo id; quem só tem login do GitHub por gh:<login>', () => {
    expect(prAuthorKey(ana)).toBe('a1');
    expect(prAuthorKey(caio)).toBe('gh:caio-gh');
  });

  it('opções salvas viram chaves e voltam para a API separadas', () => {
    const keys = prAuthorKeysOf({ prAuthors: ['a1'], prAuthorLogins: ['Caio-GH'] });
    expect(keys).toEqual(['a1', 'gh:caio-gh']);
    expect(prAuthorOptions(keys)).toEqual({ prAuthors: ['a1'], prAuthorLogins: ['caio-gh'] });
    expect(prAuthorKeysOf(null)).toEqual([]);
  });

  it('busca por nome sem acento ou pelo login', () => {
    expect(filterPrAuthors([ana, caio], 'lucia')).toEqual([ana]);
    expect(filterPrAuthors([ana, caio], 'caio-g')).toEqual([caio]);
    expect(filterPrAuthors([ana, caio], '  ')).toEqual([ana, caio]);
  });
});
