import { MakoFeedItem, MakoState, ageText, browserState, countdown, dateBadge, daysUntil, deviceLabel, hasNews, iconOf, stateLabel, toneOf, whyText } from './mako.logic';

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
    expect(ageText(new Date(now.getTime() - 3 * 86_400_000).toISOString(), now)).toBe('3d');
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
});
