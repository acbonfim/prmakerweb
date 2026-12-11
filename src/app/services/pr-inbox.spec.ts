import { PrInbox, PrInboxItem, PrInboxRules, menuActions, needsComment, pendingCount, primaryAction, reviewState, ruleOf, sortByArrival } from './pr-inbox.service';
import { prReviewPrompt } from './pr-review.prompt';
import { parsePatch, splitRows } from '../helpers/unified-diff';
import { keepHighlights } from './mako.service';
import { MakoFeedItem } from './mako.logic';

function pr(p: Partial<PrInboxItem> = {}): PrInboxItem {
  return {
    repository: 'electradv/edv-solvace-api', number: 1, title: 't', url: 'u', author: 'ana', authorName: 'Ana', source: 'hotfix/1', target: 'master',
    draft: false, createdAt: '2026-12-11T10:00:00Z', updatedAt: '2026-12-11T10:00:00Z', requestedReviewers: [], reviewRequested: false, mine: false, ...p
  };
}

describe('pr-inbox (0133)', () => {
  it('conta só o que ainda não tem a sua aprovação', () => {
    const box = { toReview: [pr(), pr({ number: 2, reviews: { approvedBy: ['eu'], changesRequestedBy: [], commentedBy: [], mine: 'APPROVED' } })], mine: [pr({ mine: true })] } as PrInbox;
    expect(pendingCount(box)).toBe(1);
    expect(pendingCount(null)).toBe(0);
  });

  it('ordem de chegada: mais novos ou mais antigos primeiro', () => {
    const a = pr({ number: 1, createdAt: '2026-12-11T08:00:00Z' });
    const b = pr({ number: 2, createdAt: '2026-12-11T09:00:00Z' });
    expect(sortByArrival([a, b], false).map((x) => x.number)).toEqual([2, 1]);
    expect(sortByArrival([b, a], true).map((x) => x.number)).toEqual([1, 2]);
  });

  it('situação da revisão: mudanças pedidas pesam mais que aprovação', () => {
    expect(reviewState(pr({ reviews: { approvedBy: ['ana'], changesRequestedBy: ['bia'], commentedBy: [] } })).tone).toBe('warn');
    expect(reviewState(pr({ reviews: { approvedBy: ['ana'], changesRequestedBy: [], commentedBy: [] } })).text).toBe('Aprovado por ana');
    expect(reviewState(pr({ reviewRequested: true })).text).toBe('Sua revisão foi pedida');
  });

  it('feed aberto: o destaque visto fica no lugar na atualização de fundo; resolvido sai', () => {
    const it = (id: string, p: Partial<MakoFeedItem> = {}) => ({ id, kind: 'notice', title: id, liked: false, createdAt: '', priority: 2, bumpedAt: '', bumps: 0, dismissed: false, highlight: true, ...p }) as MakoFeedItem;
    const prev = { highlights: [it('a'), it('b'), it('c')], items: [] };
    const next = { highlights: [it('b')], items: [it('a', { readAt: 'x' }), it('c', { resolvedAt: 'x' }), it('d')] };
    const r = keepHighlights(prev, next, new Set(['a', 'b', 'c']));
    expect(r.highlights.map((x) => x.id)).toEqual(['a', 'b']);
    expect(r.highlights[0].readAt).toBe('x');
    expect(r.items.map((x) => x.id)).toEqual(['c', 'd']);
  });
});

function rules(p: Partial<PrInboxRules> = {}): PrInboxRules {
  const yes = { ok: true };
  return { approve: yes, requestChanges: yes, comment: yes, merge: yes, autoMerge: yes, close: yes, methods: ['merge'], method: 'merge', ...p };
}

describe('ações do PR (regras do GitHub)', () => {
  it('principal = Aprovar; no próprio PR, a primeira liberada (merge bloqueado pela branch → auto-merge)', () => {
    expect(primaryAction(pr({ rules: rules() }))).toBe('approve');
    const blocked = rules({ approve: { ok: false, why: 'próprio' }, merge: { ok: false, why: 'A branch master exige aprovação antes do merge.' } });
    expect(primaryAction(pr({ mine: true, rules: blocked }))).toBe('auto-merge');
    expect(primaryAction(pr({ rules: { ...blocked, autoMerge: { ok: false } } }))).toBe('comment');
  });

  it('menu com todas as ações; auto-merge ligado vira "tirar"', () => {
    expect(menuActions(pr())).toEqual(['approve', 'merge', 'auto-merge', 'request-changes', 'comment', 'close']);
    expect(menuActions(pr({ autoMerge: 'squash' }))).toContain('auto-merge-off');
  });

  it('sem regras o GitHub decide; com regras, o motivo aparece', () => {
    expect(ruleOf(pr(), 'merge').ok).toBe(true);
    const r = ruleOf(pr({ rules: rules({ merge: { ok: false, why: 'A branch master exige aprovação antes do merge.' } }) }), 'merge');
    expect(r.ok).toBe(false);
    expect(r.why).toContain('exige aprovação');
  });

  it('pedir mudanças e comentar exigem texto', () => {
    expect(needsComment('request-changes')).toBe(true);
    expect(needsComment('comment')).toBe(true);
    expect(needsComment('approve')).toBe(false);
    expect(needsComment('merge')).toBe(false);
  });
});

describe('revisar com IA', () => {
  it('pede Base Solvace, banco só leitura, código e termina com os botões do PR', () => {
    const t = prReviewPrompt({ ...pr({ number: 31235, url: 'https://github.com/x/edv-solvace/pull/31235' }), card: '77697' });
    expect(t).toContain('prmake_pr_diff');
    expect(t).toContain('prmake_base_search');
    expect(t).toContain('só com SELECT');
    expect(t).toContain('choice.pr');
    expect(t).toContain('number: 31235');
    expect(t).toContain('card #77697');
    expect(t).toContain('não aprova');
  });
});

describe('diff lado a lado', () => {
  it('pareia remoções e adições e mantém o contexto nos dois lados', () => {
    const lines = parsePatch('@@ -1,3 +1,3 @@\n a\n-b\n-c\n+B\n d');
    const rows = splitRows(lines);
    expect(rows[0]).toEqual({ info: 0 });
    expect(rows[1]).toEqual({ left: 1, right: 1 });
    expect(rows[2]).toEqual({ left: 2, right: 4 });
    expect(rows[3]).toEqual({ left: 3, right: undefined });
    expect(rows[4]).toEqual({ left: 5, right: 5 });
  });
});
