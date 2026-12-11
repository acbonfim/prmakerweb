import { PrInbox, PrInboxItem, pendingCount, reviewState, sortByArrival } from './pr-inbox.service';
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
