import { UserIntegration } from '../../services/user-integration.service';
import { AiRunnerInfo } from '../../services/ai-runner.service';
import { essentialErrors, isRequiredToStart, laterItems } from './setup-steps.logic';

const integ = (description: string, extra: Partial<UserIntegration> = {}): UserIntegration =>
  ({ pluginId: description.length, description, configured: false, fields: [], updatedAt: null, ...extra });
const runner = (extra: Partial<AiRunnerInfo> = {}): AiRunnerInfo => ({
  mode: 'auto', route: 'provider', provider: 'Claude', hasProviderKey: false, hasExecutor: false, executorOnline: false,
  executorName: null, executorReason: null, ...extra
});

describe('setup-steps.logic (0111 — primeiros passos só com o necessário)', () => {
  it('obrigatório para começar: só o Azure DevOps (GitHub, Teams e IA ficam para quando precisar)', () => {
    expect(isRequiredToStart(integ('AzureDevOps Configurations', { optional: true }))).toBeTrue();
    expect(isRequiredToStart(integ('Github Configurations', { optional: false }))).toBeFalse();
    expect(isRequiredToStart(integ('Teams Configurations'))).toBeFalse();
    expect(isRequiredToStart(integ('AI Configurations', { optional: false }))).toBeFalse();
    expect(isRequiredToStart(integ('Claude Plugin', { optional: false }))).toBeFalse();
    // integração desconhecida: vale o que o admin marcou
    expect(isRequiredToStart(integ('Jira Configurations', { optional: false }))).toBeTrue();
    expect(isRequiredToStart(integ('Jira Configurations', { optional: true }))).toBeFalse();
  });

  it('executor pronto = Claude Code, login, skills e api-key ok (o resto do doctor não impede começar)', () => {
    const doctor = [
      { name: 'Claude Code', ok: true }, { name: 'Login do Claude Code', ok: false, message: 'faça /login' },
      { name: 'Mapa de repositórios', ok: false }, { name: 'Skills do PRMake', ok: false, severity: 'warning' }
    ] as any;
    expect(essentialErrors(doctor).map((c) => c.name)).toEqual(['Login do Claude Code']);
    expect(essentialErrors(null)).toEqual([]);
  });

  it('IA pelo executor sem chave conta como pronta; sem chave e sem executor não', () => {
    const list = [integ('AI Configurations'), integ('Claude Plugin', { optional: true })];
    const viaExecutor = laterItems(list, false, runner({ route: 'executor', hasExecutor: true, executorOnline: true, executorName: 'mac-alex' }), []);
    const ai = viaExecutor.find((i) => i.key === 'ai')!;
    expect(ai.done).toBeTrue();
    expect(ai.detail).toContain('mac-alex');
    const none = laterItems(list, false, runner(), []).find((i) => i.key === 'ai')!;
    expect(none.done).toBeFalse();
    expect(none.plugin).toBe('Claude Plugin');
    expect(laterItems(list, false, runner({ hasProviderKey: true }), []).find((i) => i.key === 'ai')!.done).toBeTrue();
  });

  it('quem já tem tudo configurado vê os itens como feitos', () => {
    const list = [
      integ('Github Configurations', { configured: true, connection: { method: 'oauth', account: 'alex' } as any }),
      integ('Teams Configurations', { configured: true }), integ('Claude Plugin', { configured: true })
    ];
    const items = laterItems(list, false, runner({ hasProviderKey: true }), [{ name: 'Banco prod1', ok: true }] as any);
    expect(items.map((i) => [i.key, i.done])).toEqual([['github', true], ['ai', true], ['teams', true], ['accesses', true]]);
    expect(items[0].detail).toContain('@alex');
  });

  it('Sentry (0118) é opcional, fica em "quando precisar" e aparece também para a Gestão', () => {
    const sentry = integ('Sentry Configurations', { optional: true });
    expect(isRequiredToStart({ description: 'Sentry Configurations', optional: false })).toBeFalse();
    const dev = laterItems([sentry], false, runner(), []);
    expect(dev.map((i) => i.key)).toEqual(['ai', 'sentry', 'accesses']);
    expect(dev[1].done).toBeFalse();
    expect(dev[1].plugin).toBe('Sentry Configurations');
    const desk = laterItems([integ('Sentry Configurations', { configured: true })], true, runner(), []);
    expect(desk.map((i) => [i.key, i.done])).toEqual([['ai', false], ['sentry', true]]);
  });

  it('Gestão vê só a IA; GitHub/Teams não cadastrados não aparecem', () => {
    expect(laterItems([integ('Github Configurations')], true, runner(), []).map((i) => i.key)).toEqual(['ai']);
    expect(laterItems([], false, runner(), []).map((i) => i.key)).toEqual(['ai', 'accesses']);
  });
});
