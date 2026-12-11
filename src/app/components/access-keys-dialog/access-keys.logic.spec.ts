import {
  AccessKeyDto,
  dayKey,
  dayLabel,
  legacyBannerState,
  versionAtLeast,
  expiresSoon,
  filterKeys,
  keyDraftError,
  keyStatus,
  kindInfo,
  lastUseWhere,
  legacyBannerDismissed,
  legacyMachineUsages,
  scopeLabel,
  settingsError,
  toggleScope,
} from './access-keys.logic';

const now = Date.UTC(2026, 11, 11, 15, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86400_000;

function key(p: Partial<AccessKeyDto>): AccessKeyDto {
  return {
    id: 'k', kind: 'personal', name: null, scopes: ['skills'], createdAt: iso(now - DAY), expiresAt: iso(now + 30 * DAY),
    lastUsedAt: null, lastUsedIp: null, lastUsedOrigin: null, revokedAt: null, revokedBy: null, revokeReason: null,
    status: undefined as any, machine: null, workerId: null, ...p,
  };
}

describe('0130 — Minhas chaves (lógica)', () => {
  it('situação: a do servidor vale; sem ela, revogada > vencida > ativa', () => {
    expect(keyStatus(key({ status: 'revoked' }), now)).toBe('revoked');
    expect(keyStatus(key({ revokedAt: iso(now) }), now)).toBe('revoked');
    expect(keyStatus(key({ expiresAt: iso(now - 1) }), now)).toBe('expired');
    expect(keyStatus(key({}), now)).toBe('active');
  });

  it('filtra por situação com as ativas primeiro e as mais novas antes', () => {
    const a = key({ id: 'a', createdAt: iso(now - 3 * DAY) });
    const b = key({ id: 'b', createdAt: iso(now - DAY) });
    const c = key({ id: 'c', revokedAt: iso(now), createdAt: iso(now) });
    expect(filterKeys([a, b, c], 'all', now).map((k) => k.id)).toEqual(['b', 'a', 'c']);
    expect(filterKeys([a, b, c], 'revoked', now).map((k) => k.id)).toEqual(['c']);
  });

  it('avisa quando falta menos de 7 dias (só ativa)', () => {
    expect(expiresSoon(key({ expiresAt: iso(now + 6 * DAY) }), now)).toBeTrue();
    expect(expiresSoon(key({ expiresAt: iso(now + 8 * DAY) }), now)).toBeFalse();
    expect(expiresSoon(key({ expiresAt: iso(now + DAY), revokedAt: iso(now) }), now)).toBeFalse();
  });

  it('rótulos de tipo, permissão e último uso', () => {
    expect(kindInfo('session').label).toBe('Navegador');
    expect(kindInfo('executor').label).toBe('Máquina (executor)');
    expect(kindInfo('claude').label).toBe('Claude Code');
    expect(kindInfo('personal').label).toBe('Criada por você');
    expect(kindInfo('job').label).toBe('Execução');
    expect(scopeLabel('skills')).toBe('Skills e executor');
    expect(scopeLabel('base', [{ id: 'base', label: 'Base', description: '' }])).toBe('Base');
    expect(lastUseWhere({ lastUsedOrigin: 'mcp', lastUsedIp: '189.1.2.3' })).toBe('Claude Code (MCP) · 189.1.2.3');
    expect(lastUseWhere({ lastUsedOrigin: null, lastUsedIp: null })).toBe('');
  });

  it('rascunho: nome, permissão e validade dentro do máximo', () => {
    const opts = { scopes: [], dayOptions: [7, 30, 90], defaultDays: 30, maxDays: 90 };
    expect(keyDraftError({ name: ' ', scopes: ['read'], days: 30 }, opts)).toContain('nome');
    expect(keyDraftError({ name: 'x', scopes: [], days: 30 }, opts)).toContain('permissão');
    expect(keyDraftError({ name: 'x', scopes: ['read'], days: 120 }, opts)).toContain('90');
    expect(keyDraftError({ name: 'x', scopes: ['read'], days: 30 }, opts)).toBeNull();
  });

  it('"Tudo" exclui as outras permissões e vice-versa', () => {
    expect(toggleScope(['read', 'base'], 'full')).toEqual(['full']);
    expect(toggleScope(['full'], 'read')).toEqual(['read']);
    expect(toggleScope(['read'], 'read')).toEqual([]);
  });

  it('configurações: positivas e padrão até o máximo', () => {
    const ok = { legacyKeysUntil: null, sessionKeyHours: 12, personalKeyDefaultDays: 30, personalKeyMaxDays: 90, executorKeyDays: 30, jobKeyMaxHours: 6 };
    expect(settingsError(ok)).toBeNull();
    expect(settingsError({ ...ok, personalKeyDefaultDays: 120 })).toContain('máxima');
    expect(settingsError({ ...ok, sessionKeyHours: 0 })).toContain('sessão');
  });

  it('aviso de chave antiga: "Agora não" vale só no mesmo dia e o navegador não conta', () => {
    const today = dayKey(now);
    expect(legacyBannerDismissed(today, now)).toBeTrue();
    expect(legacyBannerDismissed(today, now + DAY)).toBeFalse();
    expect(legacyBannerDismissed(null, now)).toBeFalse();
    const items = [
      { kind: 'api-key', origin: 'navegador', lastSeenAt: iso(now), count: 3, userAgent: null },
      { kind: 'executor', origin: 'executor', lastSeenAt: iso(now), count: 9, userAgent: null },
    ];
    expect(legacyMachineUsages(items).map((u) => u.origin)).toEqual(['executor']);
    expect(legacyMachineUsages(items.slice(0, 1))).toEqual([]);
  });

  it('mostra a validade em palavras (1 ano, 6 meses, dias)', () => {
    expect(dayLabel(365)).toBe('1 ano');
    expect(dayLabel(730)).toBe('2 anos');
    expect(dayLabel(180)).toBe('6 meses');
    expect(dayLabel(30)).toBe('30 dias');
    expect(dayLabel(1)).toBe('1 dia');
  });

  it('aviso de chave antiga: quem tem executor não recebe comando', () => {
    const u = (origin: string) => ({ kind: 'api-key', origin, lastSeenAt: '2026-12-11T10:00:00Z', count: 1 } as any);
    const w = (agentVersion: string, online = true, status = 'active') => ({ agentVersion, online, status });
    expect(versionAtLeast('1.20.0', '1.20.0')).toBeTrue();
    expect(versionAtLeast('1.19.9', '1.20.0')).toBeFalse();
    expect(versionAtLeast('1.21.0-beta', '1.20.0')).toBeTrue();
    expect(legacyBannerState([], [])).toBe('hidden');
    expect(legacyBannerState([u('navegador')], [])).toBe('hidden');
    expect(legacyBannerState([u('skills')], [w('1.20.0')])).toBe('hidden');
    expect(legacyBannerState([u('mcp')], [w('1.19.0')])).toBe('updating');
    expect(legacyBannerState([u('executor')], [w('1.19.0', false)])).toBe('offline');
    expect(legacyBannerState([u('skills')], [w('1.19.0', true, 'revoked')])).toBe('install');
    expect(legacyBannerState([u('skills')], [])).toBe('install');
    expect(legacyBannerState([u('script')], [w('1.20.1')])).toBe('script');
    expect(legacyBannerState([u('script'), u('skills')], [w('1.19.0')])).toBe('updating');
  });
});

