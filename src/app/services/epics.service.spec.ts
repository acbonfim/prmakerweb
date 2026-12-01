import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { EpicsService, epicApiError } from './epics.service';
import { WsService } from './ws.service';
import { EPIC_DELETE_TEXT, epicDeleteConfirmed } from '../components/epics/epic-delete-dialog.component';
import { CLEAR_CONFIRM_TEXT } from '../components/case-chat/case-composer.service';

/** 0115: excluir épico (`DELETE Epics/{n}`), confirmação pela chave e o texto do `/clear`. */
describe('EpicsService.delete (0115)', () => {
  let api: EpicsService;
  let ctl: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: WsService, useValue: {} },
      ],
    });
    api = TestBed.inject(EpicsService);
    ctl = TestBed.inject(HttpTestingController);
  });

  afterEach(() => ctl.verify());

  it('DELETE Epics/{n}', async () => {
    const done = firstValueFrom(api.delete(1092));
    const req = ctl.expectOne(`${environment.apiUrl}Epics/1092`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await done;
  });

  it('409 (item rodando) traz o erro do backend', async () => {
    const done = firstValueFrom(api.delete(7)).catch((e) => e);
    ctl.expectOne(`${environment.apiUrl}Epics/7`).flush({ error: 'O item #12 está rodando — cancele antes de excluir.' },
      { status: 409, statusText: 'Conflict' });
    expect(epicApiError(await done, 'x')).toBe('O item #12 está rodando — cancele antes de excluir.');
  });
});

describe('Excluir épico e /clear — textos (0115)', () => {
  it('só libera com a chave E<n> digitada', () => {
    expect(epicDeleteConfirmed('E1092', 1092)).toBeTrue();
    expect(epicDeleteConfirmed('  e1092 ', 1092)).toBeTrue();
    expect(epicDeleteConfirmed('1092', 1092)).toBeFalse();
    expect(epicDeleteConfirmed('E109', 1092)).toBeFalse();
    expect(epicDeleteConfirmed('', 1092)).toBeFalse();
    expect(epicDeleteConfirmed(null, 1092)).toBeFalse();
  });

  it('o diálogo diz o que some e que não dá para desfazer', () => {
    expect(EPIC_DELETE_TEXT).toContain('só o vínculo — os cards do DevOps não mudam');
    expect(EPIC_DELETE_TEXT).toContain('fotografias de código');
    expect(EPIC_DELETE_TEXT).toContain('itens de trabalho do épico com os arquivos e entregas');
    expect(EPIC_DELETE_TEXT).toContain('Não dá para desfazer.');
  });

  it('o /clear avisa que arquivos e fotografias da conversa são apagados de vez', () => {
    expect(CLEAR_CONFIRM_TEXT).toContain('arquivos da conversa e as fotografias de código geradas nela são apagados de vez');
    expect(CLEAR_CONFIRM_TEXT).toContain('O plano, os itens de trabalho e o card não mudam');
    expect(CLEAR_CONFIRM_TEXT).toContain('o que ficou num item de trabalho continua');
  });
});
