import { connectionLabel, methodLabel, oauthErrorText, parseOAuthReturn, withoutOAuthParams } from './github-connect.logic';

describe('conectar o GitHub — lógica da tela (0108)', () => {
  it('reconhece o retorno do OAuth (código + state, ou erro)', () => {
    expect(parseOAuthReturn('?tab=itens')).toBeNull();
    expect(parseOAuthReturn('?ghOauthCode=abc')).toBeNull(); // sem state não conclui
    expect(parseOAuthReturn('?ghOauthCode=abc&ghOauthState=s.t')).toEqual({ code: 'abc', state: 's.t', error: null });
    expect(parseOAuthReturn('?ghOauthError=access_denied')?.error).toBe('access_denied');
  });

  it('limpa só os parâmetros do OAuth da URL', () => {
    expect(withoutOAuthParams('/bancada/1', '?tab=itens&ghOauthCode=a&ghOauthState=b')).toBe('/bancada/1?tab=itens');
    expect(withoutOAuthParams('/home', '?ghOauthError=state', '#x')).toBe('/home#x');
  });

  it('mostra como está conectado', () => {
    expect(connectionLabel(false, null)).toBe('Não conectado');
    expect(connectionLabel(true, null)).toBe('Conectado · via token'); // token colado antes da 0108
    const base = { account: 'acbonfim', status: 'ok', expiresAt: null, renewable: false, access: null, accessMessage: null, organization: null, checkedAt: null };
    expect(connectionLabel(true, { ...base, method: 'oauth' })).toBe('Conectado como @acbonfim · via GitHub (web)');
    expect(connectionLabel(true, { ...base, method: 'gh' })).toBe('Conectado como @acbonfim · via GitHub desta máquina');
    expect(connectionLabel(false, { ...base, method: 'oauth', status: 'reconnect' })).toContain('conecte de novo');
    expect(methodLabel(undefined)).toBe('token');
  });

  it('explica os erros do retorno', () => {
    expect(oauthErrorText('access_denied')).toContain('cancelou');
    expect(oauthErrorText('state')).toContain('expirou');
  });
});
