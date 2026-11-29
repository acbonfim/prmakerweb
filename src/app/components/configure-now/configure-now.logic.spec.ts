import { HttpErrorResponse } from '@angular/common/http';
import { actionText, configureNeed, isAiPlugin, needKey, offersDialog, recentlyDismissed } from './configure-now.logic';

const http = (status: number, error: any) => new HttpErrorResponse({ status, error });

describe('configure-now.logic (0111 — configurar na hora do uso)', () => {
  it('403 de integração pessoal vira oferta com os plugins', () => {
    expect(configureNeed(http(403, { code: 'PERSONAL_INTEGRATION_REQUIRED', plugins: ['Github Configurations'] })))
      .toEqual({ kind: 'integration', plugins: ['Github Configurations'] });
  });

  it('409 da IA pelo executor vira oferta de ligar o executor ou configurar uma chave', () => {
    const need = configureNeed(http(409, { code: 'AI_EXECUTOR_UNAVAILABLE', error: 'O executor de mac está offline' }));
    expect(need).toEqual({ kind: 'ai-executor', code: 'AI_EXECUTOR_UNAVAILABLE', message: 'O executor de mac está offline' });
  });

  it('outros erros não viram oferta', () => {
    expect(configureNeed(http(403, { error: 'sem permissão' }))).toBeNull();
    expect(configureNeed(http(409, { code: 'NO_EXECUTOR' }))).toBeNull();
    expect(configureNeed(http(500, { code: 'AI_EXECUTOR_UNAVAILABLE' }))).toBeNull();
    expect(configureNeed(new Error('x'))).toBeNull();
  });

  it('só ações abrem o diálogo; leituras seguem com o aviso discreto', () => {
    expect(offersDialog('POST')).toBeTrue();
    expect(offersDialog('put')).toBeTrue();
    expect(offersDialog('GET')).toBeFalse();
  });

  it('texto da ação pela rota ou pelo plugin', () => {
    expect(actionText('https://api/api/v1/Teams/approval', ['Teams Configurations'])).toBe('pedir a aprovação no Teams');
    expect(actionText('https://api/api/v1/AI/generate', ['Claude Plugin'])).toBe('gerar o texto com IA');
    expect(actionText('https://api/api/v1/PullRequest/78000/github', ['Github Configurations'])).toBe('abrir e acompanhar os PRs no GitHub');
    expect(actionText('https://api/x', [])).toBe('continuar');
  });

  it('IA e chave da oferta', () => {
    expect(isAiPlugin('Claude Plugin')).toBeTrue();
    expect(isAiPlugin('AI Configurations')).toBeTrue();
    expect(isAiPlugin('Github Configurations')).toBeFalse();
    expect(needKey({ kind: 'integration', plugins: ['b', 'a'] })).toBe('i:a|b');
    expect(recentlyDismissed(1000, 1000 + 59_000)).toBeTrue();
    expect(recentlyDismissed(1000, 1000 + 61_000)).toBeFalse();
    expect(recentlyDismissed(undefined, 5)).toBeFalse();
  });
});
