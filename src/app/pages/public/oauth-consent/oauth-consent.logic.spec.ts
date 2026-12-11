import { consentErrorPhase, defaultConsentScopes, isLoopbackRedirect, readConsentRequest } from './oauth-consent.logic';
import { loginReturnUrl } from '../../../services/session/session-key.logic';

describe('0131 — tela do Permitir (consentimento do Claude Code)', () => {
  it('permissões iniciais: as pedidas conhecidas, "full" sozinha, ou Skills e executor', () => {
    expect(defaultConsentScopes(undefined)).toEqual(['skills']);
    expect(defaultConsentScopes([])).toEqual(['skills']);
    expect(defaultConsentScopes(['mcp', 'x'])).toEqual(['skills']);
    expect(defaultConsentScopes(['READ', 'base', 'read'])).toEqual(['read', 'base']);
    expect(defaultConsentScopes(['skills', 'full'])).toEqual(['full']);
  });

  it('pedido vencido/inválido vira "expirou"; o resto, erro', () => {
    expect(consentErrorPhase(400)).toBe('expired');
    expect(consentErrorPhase(410)).toBe('expired');
    expect(consentErrorPhase(500)).toBe('error');
    expect(consentErrorPhase(0)).toBe('error');
  });

  it('só volta para o Claude Code local', () => {
    expect(isLoopbackRedirect('http://localhost:47631/callback?code=a&state=b')).toBeTrue();
    expect(isLoopbackRedirect('http://127.0.0.1:47631/callback?code=a')).toBeTrue();
    expect(isLoopbackRedirect('https://localhost:47631/callback')).toBeFalse();
    expect(isLoopbackRedirect('http://evil.com/callback')).toBeFalse();
    expect(isLoopbackRedirect('javascript:alert(1)')).toBeFalse();
    expect(isLoopbackRedirect(null)).toBeFalse();
  });

  it('lê o pedido da URL', () => {
    expect(readConsentRequest('?req=abc.def')).toBe('abc.def');
    expect(readConsentRequest('?x=1')).toBeNull();
    expect(readConsentRequest('')).toBeNull();
  });

  it('login volta só para telas internas e para o Permitir', () => {
    expect(loginReturnUrl('/auth/dashboard')).toBe('/auth/dashboard');
    expect(loginReturnUrl('/oauth/consent?req=abc')).toBe('/oauth/consent?req=abc');
    expect(loginReturnUrl('//evil.com/x')).toBeNull();
    expect(loginReturnUrl('https://evil.com')).toBeNull();
    expect(loginReturnUrl('/login')).toBeNull();
    expect(loginReturnUrl(undefined)).toBeNull();
  });
});
