import {
  setupBannerView,
  apiOrigin,
  canPrepareAll,
  detectOs,
  installCommand,
  normalizeSetupStatus,
  setupDone,
  setupPollMs,
  setupRunning,
  stepButton,
  stepChip,
  versionAtLeast,
} from './machine-setup.logic';

describe('0132 — instalação por cliques', () => {
  it('escolhe a aba pelo navegador', () => {
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131')).toBe('mac');
    expect(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131')).toBe('windows');
    expect(detectOs('Mozilla/5.0 (X11; Linux x86_64) Chrome/131')).toBe('linux');
    expect(detectOs('')).toBe('mac');
  });

  it('monta a linha igual para todo mundo, sem chave', () => {
    expect(apiOrigin('https://api.softhouse.app.br/api/v1/')).toBe('https://api.softhouse.app.br');
    expect(apiOrigin('http://localhost:5083/api/v1')).toBe('http://localhost:5083');
    expect(installCommand('mac', 'https://api.softhouse.app.br/api/v1/')).toBe('curl -fsSL https://api.softhouse.app.br/install.sh | bash');
    expect(installCommand('linux', 'https://api.softhouse.app.br/api/v1/')).toBe('curl -fsSL https://api.softhouse.app.br/install.sh | bash');
    expect(installCommand('windows', 'https://api.softhouse.app.br/api/v1/')).toBe('irm https://api.softhouse.app.br/install.ps1 | iex');
  });

  it('botão de cada passo pela ação do executor', () => {
    const s = (o: any) => ({ id: 'x', label: 'X', status: 'needs-user', ...o });
    expect(stepButton(s({ id: 'claude-login', action: 'claude-login' }))).toEqual(jasmine.objectContaining({ label: 'Entrar no Claude', step: 'claude-login' }));
    expect(stepButton(s({ id: 'mcp', action: 'claude-connect' }))).toEqual(jasmine.objectContaining({ label: 'Autorizar o Claude Code', step: 'mcp' }));
    expect(stepButton(s({ id: 'deps', action: 'xcode-clt' }))).toEqual(jasmine.objectContaining({ label: 'Instalar ferramentas da Apple', step: 'deps' }));
    expect(stepButton(s({ id: 'skills', status: 'error' }))).toEqual(jasmine.objectContaining({ label: 'Tentar de novo', step: 'skills' }));
    expect(stepButton(s({ id: 'skills', status: 'running', action: 'claude-login' }))).toBeNull();
    expect(stepButton(s({ id: 'deps', status: 'ok' }))).toBeNull();
    expect(stepButton(s({ id: 'github', status: 'needs-user', action: 'desconhecida' }))).toBeNull();
  });

  it('etiqueta de estado em português', () => {
    expect(stepChip('ok').label).toBe('Pronto');
    expect(stepChip('running').label).toBe('Fazendo…');
    expect(stepChip('needs-user').label).toBe('Precisa de você');
    expect(stepChip('error').label).toBe('Erro');
    expect(stepChip('pending').label).toBe('A fazer');
  });

  it('"Preparar tudo" só com passo automático pendente e nada rodando; leitura rápida enquanto roda', () => {
    const st = (running: boolean, steps: any[]) => ({ running, steps });
    expect(canPrepareAll(st(false, [{ id: 'deps', label: 'd', status: 'pending' }]))).toBeTrue();
    expect(canPrepareAll(st(true, [{ id: 'deps', label: 'd', status: 'pending' }]))).toBeFalse();
    expect(canPrepareAll(st(false, [{ id: 'claude-login', label: 'c', status: 'pending', action: 'claude-login' }]))).toBeFalse();
    expect(canPrepareAll(st(false, [{ id: 'deps', label: 'd', status: 'ok' }]))).toBeFalse();
    expect(setupRunning(st(false, [{ id: 'deps', label: 'd', status: 'running' }]))).toBeTrue();
    expect(setupPollMs(st(true, []))).toBe(2000);
    expect(setupPollMs(st(false, []))).toBe(10_000);
    expect(setupDone(st(false, [{ id: 'a', label: 'a', status: 'ok' }]))).toBeTrue();
    expect(setupDone(st(false, []))).toBeFalse();
  });

  it('normaliza o que o executor manda e compara versões', () => {
    const n = normalizeSetupStatus({ running: 1, steps: [{ id: 'deps', status: 'ok' }, { label: 'sem id' }, null, { id: 'mcp', label: 'MCP', action: '' }] });
    expect(n.running).toBeTrue();
    expect(n.steps.map((s) => s.id)).toEqual(['deps', 'mcp']);
    expect(n.steps[0].label).toBe('deps');
    expect(n.steps[1].status).toBe('pending');
    expect(n.steps[1].action).toBeNull();
    expect(normalizeSetupStatus(null)).toEqual({ running: false, steps: [] });
    expect(versionAtLeast('1.22.0', '1.22.0')).toBeTrue();
    expect(versionAtLeast('1.21.9', '1.22.0')).toBeFalse();
    expect(versionAtLeast(null, '1.22.0')).toBeFalse();
  });

  it('aviso global da preparação: andamento, botão da pessoa, erro e pronto', () => {
    const st = (steps: any[], running = false) => ({ running, steps });
    expect(setupBannerView(null, false).kind).toBe('hidden');
    expect(setupBannerView(st([{ id: 'a', label: 'A', status: 'ok' }]), false).kind).toBe('hidden');
    const run = setupBannerView(st([{ id: 'deps', label: 'Ferramentas', status: 'ok' }, { id: 'skills', label: 'Skills', status: 'running' }]), true);
    expect(run).toEqual({ kind: 'running', current: 'Skills', done: 1, total: 2 });
    const user = setupBannerView(st([{ id: 'skills', label: 'Skills', status: 'ok' }, { id: 'mcp', label: 'PRMake no Claude Code', status: 'needs-user', action: 'claude-connect', message: 'Autorize' }]), false);
    expect(user.kind).toBe('needs-user');
    expect((user as any).button.step).toBe('mcp');
    expect(setupBannerView(st([{ id: 'mcp', label: 'X', status: 'needs-user', action: 'claude-connect' }]), true).kind).toBe('hidden');
    expect(setupBannerView(st([{ id: 'skills', label: 'Skills', status: 'running' }]), true).kind).toBe('running');
    const err = setupBannerView(st([{ id: 'skills', label: 'Skills', status: 'error', message: 'falhou' }]), false);
    expect(err.kind).toBe('error');
    expect((err as any).button.label).toBe('Tentar de novo');
  });

  it('0134: código de correção sai do texto e passo opcional não impede o pronto', () => {
    const st = normalizeSetupStatus({ running: false, steps: [
      { id: 'skills', label: 'Skills', status: 'ok' },
      { id: 'aws', label: 'CLI da AWS', status: 'needs-user', optional: true, message: '[fix:aws-cli-missing] A CLI da AWS não está aqui.' },
    ] });
    expect(st.steps[1].message).toBe('A CLI da AWS não está aqui.');
    expect(st.steps[1].fix).toBe('aws-cli-missing');
    expect(st.steps[1].optional).toBeTrue();
    expect(setupDone(st)).toBeTrue();
    expect(setupBannerView(st, false).kind).toBe('hidden');
    const busy = normalizeSetupStatus({ running: true, steps: [
      { id: 'skills', label: 'Skills', status: 'running' }, { id: 'aws', label: 'AWS', status: 'pending', optional: true } ] });
    expect(setupBannerView(busy, false)).toEqual({ kind: 'running', current: 'Skills', done: 0, total: 1 });
    expect(canPrepareAll(normalizeSetupStatus({ running: false, steps: [
      { id: 'skills', label: 'Skills', status: 'ok' }, { id: 'aws', label: 'AWS', status: 'pending', optional: true } ] }))).toBeFalse();
  });
});

