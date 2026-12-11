import { normalizePairingCode, pairErrorPhase, phaseFromStatus, readPairingCode, systemLabel } from './machine-pair.logic';
import { isPermitPage, loginReturnUrl } from '../../../services/session/session-key.logic';

describe('0132 — "Conectar esta máquina ao seu PRMake?"', () => {
  it('normaliza o código do terminal', () => {
    expect(normalizePairingCode('abcd2345')).toBe('ABCD-2345');
    expect(normalizePairingCode(' abcd - 2345 ')).toBe('ABCD-2345');
    expect(normalizePairingCode('ABCD-2345')).toBe('ABCD-2345');
    expect(normalizePairingCode('ab')).toBeNull();
    expect(normalizePairingCode(null)).toBeNull();
    expect(readPairingCode('?code=wxyz-6789')).toBe('WXYZ-6789');
    expect(readPairingCode('')).toBeNull();
  });

  it('estado do pedido → fase da tela', () => {
    expect(phaseFromStatus('pending')).toBe('ask');
    expect(phaseFromStatus('approved')).toBe('approved');
    expect(phaseFromStatus('denied')).toBe('denied');
    expect(phaseFromStatus('expired')).toBe('expired');
    expect(phaseFromStatus('used')).toBe('used');
    expect(phaseFromStatus('estranho')).toBe('error');
  });

  it('erros da API viram mensagens simples', () => {
    expect(pairErrorPhase(404)).toBe('notfound');
    expect(pairErrorPhase(410, { status: 'used' })).toBe('used');
    expect(pairErrorPhase(410, { status: 'denied' })).toBe('denied');
    expect(pairErrorPhase(410)).toBe('expired');
    expect(pairErrorPhase(400)).toBe('expired');
    expect(pairErrorPhase(500)).toBe('error');
    expect(pairErrorPhase(0)).toBe('error');
  });

  it('sistema em palavras', () => {
    expect(systemLabel('macOS', 'arm64')).toBe('macOS · Apple Silicon');
    expect(systemLabel('osx', 'x64')).toBe('macOS · Intel');
    expect(systemLabel('Windows', 'x64')).toBe('Windows · 64 bits');
    expect(systemLabel('linux', 'arm64')).toBe('Linux · ARM 64 bits');
    expect(systemLabel(null, null)).toBe('Sistema desconhecido');
  });

  it('o login volta para o Permitir da máquina (e nada abre por cima)', () => {
    expect(loginReturnUrl('/maquina/conectar?code=ABCD-2345')).toBe('/maquina/conectar?code=ABCD-2345');
    expect(loginReturnUrl('/oauth/consent?req=x')).toBe('/oauth/consent?req=x');
    expect(loginReturnUrl('//evil.com/maquina/conectar')).toBeNull();
    expect(loginReturnUrl('/outra')).toBeNull();
    expect(isPermitPage('/maquina/conectar?code=X')).toBeTrue();
    expect(isPermitPage('/oauth/consent?req=x')).toBeTrue();
    expect(isPermitPage('/auth/dashboard')).toBeFalse();
    expect(isPermitPage(null)).toBeFalse();
  });
});
