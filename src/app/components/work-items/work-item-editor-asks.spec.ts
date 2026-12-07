import { withoutOpenAsks } from './work-item-editor-dialog.component';

describe('0122: modelo no editor do item — perguntas sem resposta', () => {
  it('param que é só a pergunta fica vazio; o resto fica como veio', () => {
    expect(withoutOpenAsks({ group: '{ask:group}', template: ' {ask:template} ', branch: '{branch}{suffix:@target}', repository: 'edv' }))
      .toEqual({ group: '', template: '', branch: '{branch}{suffix:@target}', repository: 'edv' });
    expect(withoutOpenAsks(null)).toEqual({});
  });
});
