import { agentAtLeast, claudeBannerView, claudeMcpCommands, connectProgress, needsClaudeAuthorization } from './claude-connect.logic';

describe('0131 — aviso "Autorizar o Claude Code desta máquina"', () => {
  const st = (o: any) => ({ claudeFound: true, mcp: 'header', connected: false, ...o });
  const base = { agentVersion: '1.21.0', status: st({}), dismissedToday: false, legacyBannerVisible: false };

  it('compara a versão do executor', () => {
    expect(agentAtLeast('1.21.0', '1.21.0')).toBeTrue();
    expect(agentAtLeast('1.20.9', '1.21.0')).toBeFalse();
    expect(agentAtLeast('2.0.0-beta', '1.21.0')).toBeTrue();
    expect(agentAtLeast(null, '1.21.0')).toBeFalse();
  });

  it('pede autorização só com Claude Code e sem o OAuth conectado', () => {
    expect(needsClaudeAuthorization(st({}))).toBeTrue();
    expect(needsClaudeAuthorization(st({ mcp: 'none' }))).toBeTrue();
    expect(needsClaudeAuthorization(st({ mcp: 'oauth', connected: false }))).toBeTrue();
    expect(needsClaudeAuthorization(st({ mcp: 'oauth', connected: true }))).toBeFalse();
    expect(needsClaudeAuthorization(st({ claudeFound: false }))).toBeFalse();
    expect(needsClaudeAuthorization(null)).toBeFalse();
  });

  it('mostra o aviso só com executor 1.21+, sem dispensa e sem o aviso da chave antiga', () => {
    expect(claudeBannerView(base)).toBe('ask');
    expect(claudeBannerView({ ...base, agentVersion: '1.20.0' })).toBe('hidden');
    expect(claudeBannerView({ ...base, dismissedToday: true })).toBe('hidden');
    expect(claudeBannerView({ ...base, legacyBannerVisible: true })).toBe('hidden');
    expect(claudeBannerView({ ...base, status: st({ mcp: 'oauth', connected: true }) })).toBe('hidden');
    expect(claudeBannerView({ ...base, status: st({ running: true }) })).toBe('waiting');
  });

  it('acompanha a autorização até pronto ou erro', () => {
    expect(connectProgress(null)).toBe('waiting');
    expect(connectProgress(st({ running: true, step: 'aguardando-permitir' }))).toBe('waiting');
    expect(connectProgress(st({ running: false, step: 'pronto', mcp: 'oauth', connected: true }))).toBe('done');
    expect(connectProgress(st({ running: false, mcp: 'oauth', connected: true }))).toBe('done');
    expect(connectProgress(st({ running: false, step: 'erro', error: 'cancelado' }))).toBe('error');
    expect(connectProgress(st({ running: false, error: 'tempo esgotado' }))).toBe('error');
  });

  it('monta os comandos sem o executor a partir da API', () => {
    expect(claudeMcpCommands('https://api.softhouse.app.br/api/v1/')).toEqual([
      'claude mcp add --transport http --scope user prmake https://api.softhouse.app.br/mcp --client-id prmake-claude-code --callback-port 47631',
      'claude mcp login prmake',
    ]);
    expect(claudeMcpCommands('http://localhost:5083/api/v1/')[0]).toContain('http://localhost:5083/mcp');
  });
});
