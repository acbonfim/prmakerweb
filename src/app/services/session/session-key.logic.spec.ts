import {
  apiKeyRejectionOf,
  decodeJwt,
  isRegisteredKey,
  keyExpiresAt,
  keyIdOf,
  rejectionEndsSession,
  sanitizeRememberedLogin,
  sessionEndedMessage,
  sessionKeyNeedsRenewal,
} from './session-key.logic';

function b64url(o: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(o));
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fakeJwt(header: object, payload: object): string {
  return `${b64url(header)}.${b64url(payload)}.assinatura`;
}

describe('0130 — chave da sessão', () => {
  const now = Date.UTC(2026, 11, 11, 12, 0, 0);
  const sec = (ms: number) => Math.floor(ms / 1000);
  const fresh = fakeJwt({ alg: 'HS512', kid: 'k1' }, { jti: 'a1b2', exp: sec(now + 12 * 3600_000), unique_name: 'joão' });
  const legacy = fakeJwt({ alg: 'HS512' }, { exp: sec(now - 86400_000), unique_name: 'joão' });

  it('decodifica cabeçalho e corpo (com acento) e recusa o que não é JWT', () => {
    expect(decodeJwt(fresh)?.payload['unique_name']).toBe('joão');
    expect(decodeJwt('nada')).toBeNull();
    expect(decodeJwt(null)).toBeNull();
    expect(decodeJwt('x.!!!')).toBeNull();
  });

  it('chave nova tem kid, id e validade; a antiga não', () => {
    expect(isRegisteredKey(fresh)).toBeTrue();
    expect(keyIdOf(fresh)).toBe('a1b2');
    expect(keyExpiresAt(fresh)).toBe(sec(now + 12 * 3600_000) * 1000);
    expect(isRegisteredKey(legacy)).toBeFalse();
    expect(keyIdOf(legacy)).toBeNull();
    expect(keyExpiresAt(legacy)).toBeNull();
  });

  it('renova faltando menos de 30 min; a antiga nunca pede renovação', () => {
    expect(sessionKeyNeedsRenewal(fresh, now)).toBeFalse();
    expect(sessionKeyNeedsRenewal(fresh, now + 11.6 * 3600_000)).toBeTrue();
    expect(sessionKeyNeedsRenewal(fresh, now + 13 * 3600_000)).toBeTrue();
    expect(sessionKeyNeedsRenewal(legacy, now)).toBeFalse();
    expect(sessionKeyNeedsRenewal(null, now)).toBeFalse();
  });

  it('lê o motivo do 401 (objeto ou texto) e decide se encerra a sessão', () => {
    expect(apiKeyRejectionOf(401, { error: 'expired', message: 'x' })).toBe('expired');
    expect(apiKeyRejectionOf(401, '{"error":"legacy_disabled"}')).toBe('legacy_disabled');
    expect(apiKeyRejectionOf(401, { error: 'unavailable' })).toBe('unavailable');
    expect(apiKeyRejectionOf(401, 'Unauthorized: X-API-Key header not found')).toBeNull();
    expect(apiKeyRejectionOf(403, { error: 'revoked' })).toBeNull();
    expect(apiKeyRejectionOf(401, { error: 'outro' })).toBeNull();
    expect(rejectionEndsSession('revoked')).toBeTrue();
    expect(rejectionEndsSession('unavailable')).toBeFalse();
    expect(rejectionEndsSession(null)).toBeFalse();
    expect(sessionEndedMessage('expired')).toContain('Entre de novo');
    expect(sessionEndedMessage('legacy_disabled')).toContain('antigo');
  });

  it('"Lembrar login" guarda só o usuário e regrava o formato antigo sem a senha', () => {
    expect(sanitizeRememberedLogin({ username: 'ana@solvace.com', password: 'Segredo#1' }))
      .toEqual({ value: { username: 'ana@solvace.com' }, rewrite: true });
    expect(sanitizeRememberedLogin({ username: 'ana@solvace.com' })).toEqual({ value: { username: 'ana@solvace.com' }, rewrite: false });
    expect(sanitizeRememberedLogin({ username: '  ', password: 'x' })).toEqual({ value: null, rewrite: true });
    expect(sanitizeRememberedLogin(null)).toEqual({ value: null, rewrite: false });
    expect(sanitizeRememberedLogin('')).toEqual({ value: null, rewrite: false });
    expect(sanitizeRememberedLogin('lixo')).toEqual({ value: null, rewrite: true });
  });
});
