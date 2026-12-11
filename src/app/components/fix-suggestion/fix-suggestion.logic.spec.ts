import {
  FIX_CATALOG, elsewhereText, fixEntry, fixPhase, fixStartError, isOtherMachine, parseFix, stripFix, visibleButtons,
} from './fix-suggestion.logic';

describe('0134 correção sugerida (lógica)', () => {
  it('separa o código do texto no começo e depois do contexto', () => {
    expect(parseFix('[fix:aws-cli-missing] A CLI da AWS não está nesta máquina.'))
      .toEqual({ code: 'aws-cli-missing', text: 'A CLI da AWS não está nesta máquina.' });
    expect(parseFix('A coleta falhou: ERRO: [fix:aws-cli-slow] A CLI da AWS demorou'))
      .toEqual({ code: 'aws-cli-slow', text: 'A coleta falhou: A CLI da AWS demorou' });
    expect(parseFix('ERRO: [FIX:Claude-Login]  sem login')).toEqual({ code: 'claude-login', text: 'sem login' });
  });

  it('sem código (ou código no meio da frase) devolve o texto como está', () => {
    expect(parseFix('A coleta falhou: sem credencial')).toEqual({ code: null, text: 'A coleta falhou: sem credencial' });
    expect(parseFix('veja [fix:x] aqui')).toEqual({ code: null, text: 'veja [fix:x] aqui' });
    expect(parseFix(null)).toEqual({ code: null, text: '' });
    expect(stripFix('[fix:repos-missing] Falta o mapa')).toBe('Falta o mapa');
  });

  it('catálogo cobre todos os códigos da spec', () => {
    for (const code of ['aws-cli-missing', 'aws-cli-slow', 'aws-sso-expired', 'aws-no-profile', 'claude-missing', 'claude-login',
      'mcp-auth', 'gh-missing', 'skills-missing', 'repos-missing']) {
      expect(FIX_CATALOG[code]).withContext(code).toBeDefined();
    }
    expect(fixEntry('aws-cli-missing')!.buttons[0].label).toBe('Instalar a CLI da AWS');
    expect(fixEntry('desconhecido')).toBeNull();
  });

  it('"Tentar de novo" só aparece quando dá para repetir a ação', () => {
    expect(visibleButtons(fixEntry('aws-cli-slow'), false)).toEqual([]);
    expect(visibleButtons(fixEntry('aws-cli-slow'), true)[0].kind).toBe('retry');
    expect(visibleButtons(fixEntry('aws-sso-expired'), false)[0].label).toBe('Entrar na AWS');
  });

  it('fases do andamento e erros ao pedir a correção', () => {
    expect(fixPhase({ running: true })).toBe('running');
    expect(fixPhase({ status: 'ok' })).toBe('ok');
    expect(fixPhase({ status: 'error' })).toBe('error');
    expect(fixPhase({ status: 'needs-user' })).toBe('needs-user');
    expect(fixStartError(409).phase).toBe('busy');
    expect(fixStartError(404).text).toContain('Atualize o executor');
    expect(isOtherMachine('A', 'a')).toBeFalse();
    expect(isOtherMachine('a', 'b')).toBeTrue();
    expect(isOtherMachine(null, 'b')).toBeFalse();
    expect(elsewhereText('MacBook Pro')).toBe('Abra o PRMake na máquina MacBook Pro para corrigir.');
  });
});
