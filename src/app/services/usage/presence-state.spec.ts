import { effectiveState } from './presence.service';

describe('0135 online = interação real', () => {
  const now = Date.parse('2026-12-11T18:00:00Z');
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();

  it('aba "executando" sem interação há 4 h é ausente (não está online)', () => {
    expect(effectiveState({ state: 'busy', lastInputAt: ago(240) }, now)).toBe('away');
  });

  it('aba em primeiro plano parada há mais de 5 min é ausente', () => {
    expect(effectiveState({ state: 'active', lastInputAt: ago(6) }, now)).toBe('away');
  });

  it('quem interagiu há pouco segue no estado relatado', () => {
    expect(effectiveState({ state: 'busy', lastInputAt: ago(1) }, now)).toBe('busy');
    expect(effectiveState({ state: 'active', lastInputAt: ago(0) }, now)).toBe('active');
    expect(effectiveState({ state: 'background', lastInputAt: ago(2) }, now)).toBe('background');
  });

  it('sem a hora da interação vale o estado relatado', () => {
    expect(effectiveState({ state: 'active', lastInputAt: null }, now)).toBe('active');
    expect(effectiveState({ state: null, lastInputAt: null }, now)).toBe('active');
  });
});
