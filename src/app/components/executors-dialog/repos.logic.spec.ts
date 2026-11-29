import { cloneMessage, isThisMachine, originText, validRepoName } from './repos.logic';

describe('Repositórios gerenciados — lógica da tela (0110)', () => {
  it('origem: meu clone × gerenciado pelo executor', () => {
    expect(originText('managed')).toBe('gerenciado pelo executor');
    expect(originText('manual')).toBe('meu clone (fixado)');
    expect(originText('env')).toBe('meu clone (variável)');
    expect(originText('scan', true)).toBe('meu clone (busca, confirmado)');
    expect(originText(null)).toBe('meu clone (busca)');
  });

  it('só nomes de repositório (nada de caminho)', () => {
    expect(validRepoName('edv-solvace')).toBeTrue();
    expect(validRepoName('electradv/revamp-auditoria')).toBeTrue();
    expect(validRepoName('../etc')).toBeFalse();
    expect(validRepoName('a/b/c')).toBeFalse();
    expect(validRepoName('.git')).toBeFalse();
    expect(validRepoName('')).toBeFalse();
  });

  it('mensagens de clonar agora', () => {
    expect(cloneMessage({ state: 'mapped', repo: 'x', path: '/meu/x' }, 'x')).toContain('o seu clone');
    expect(cloneMessage({ state: 'cloning', repo: 'x' }, 'x')).toContain('segundo plano');
    expect(cloneMessage({ state: 'refused', error: 'fora das regras' }, 'x')).toBe('fora das regras');
  });

  it('a linha é desta máquina só quando o executor local responde com o mesmo nome', () => {
    expect(isThisMachine('MacBook-Alex', 'macbook-alex')).toBeTrue();
    expect(isThisMachine('MacBook-Alex', 'outra')).toBeFalse();
    expect(isThisMachine('MacBook-Alex', null)).toBeFalse();
  });
});
