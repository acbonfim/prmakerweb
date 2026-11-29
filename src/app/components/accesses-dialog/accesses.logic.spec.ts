import {
  databaseDraftError,
  databasePayload,
  environmentDraftError,
  environmentPayload,
  keyFromUrl,
  knownEnvironment,
  parseHosts,
  permissionWarning,
  suggestedUsers,
  testTone,
} from './accesses.logic';

describe('Meus acessos — lógica da tela (0109)', () => {
  it('senha só vai no corpo quando foi digitada (vazio = o executor mantém a atual)', () => {
    const edit = databasePayload({ originalAlias: 'prod', alias: 'prod', hosts: 'a.example.com, b.example.com', user: ' ro ', password: '' });
    expect(edit).toEqual({ alias: 'prod', hosts: ['a.example.com', 'b.example.com'], user: 'ro', originalAlias: 'prod' });
    expect('password' in edit).toBeFalse();
    expect(databasePayload({ originalAlias: null, alias: 'p4', hosts: 'h', user: 'u', password: 'x y' })['password']).toBe('x y');

    const env = environmentPayload({ originalEnv: null, originalUser: null, env: '', url: 'https://mondelez.solvacelabs.com/', user: 'AdminCor@SolvaceLabs.com', password: 's' });
    expect(env).toEqual({ env: 'mondelez', url: 'https://mondelez.solvacelabs.com/', user: 'admincor@solvacelabs.com', password: 's' });
  });

  it('valida o que falta antes de salvar', () => {
    expect(databaseDraftError({ originalAlias: null, alias: 'prod', hosts: 'h', user: 'u', password: '' })).toContain('senha');
    expect(databaseDraftError({ originalAlias: 'prod', alias: 'prod', hosts: 'h', user: 'u', password: '' })).toBeNull();
    expect(databaseDraftError({ originalAlias: null, alias: 'com espaço', hosts: 'h', user: 'u', password: 'p' })).toContain('alias');
    expect(environmentDraftError({ originalEnv: null, originalUser: null, env: 'qa', url: 'qa', user: 'a@b.com', password: 'p' })).toContain('URL');
    expect(environmentDraftError({ originalEnv: null, originalUser: null, env: 'qa', url: 'https://qa.solvacelabs.com/', user: 'admin<sigla>@solvacelabs.com', password: 'p' })).toContain('sigla');
    expect(environmentDraftError({ originalEnv: 'qa', originalUser: 'a@b.com', env: 'qa', url: 'https://qa.solvacelabs.com/', user: 'a@b.com', password: '' })).toBeNull();
  });

  it('ajudantes: hosts, chave pela URL, ambiente conhecido, sugestões e avisos', () => {
    expect(parseHosts('a, b\nc;;')).toEqual(['a', 'b', 'c']);
    expect(keyFromUrl('https://qa.solvacelabs.com/')).toBe('qa');
    expect(keyFromUrl('não é url')).toBeNull();
    const known = [{ key: 'qa', label: 'QA', url: 'https://qa.solvacelabs.com/', user: 'admin@ewcm.com.br', readOnly: false, kind: 'qa' }];
    expect(knownEnvironment(known, 'outro', 'https://qa.solvacelabs.com/x')?.key).toBe('qa');
    expect(knownEnvironment(known, 'QA', null)?.key).toBe('qa');
    expect(suggestedUsers(known[0], 'admin{plant}@solvacelabs.com')).toEqual(['admin@ewcm.com.br', 'admin<sigla>@solvacelabs.com']);
    expect(testTone('ok')).toBe('ok');
    expect(testTone('auth')).toBe('bad');
    expect(testTone('network')).toBe('warn');
    expect(permissionWarning({ file: '/x', exists: true, valid: true, mode: '644', restricted: false })).toContain('chmod 600');
    expect(permissionWarning({ file: '/x', exists: true, valid: true, mode: '600', restricted: true })).toBeNull();
  });
});
