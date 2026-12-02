import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CaseChatService } from '../../services/case-chat.service';
import { deleteThreadText } from './case-composer.service';
import { CaseThread, DEFAULT_THREAD_TITLE, cleanTitle, isThreadOf, recallThread, relativeTime, rememberThread, sortThreads, supportsThreads,
  threadTitle } from './case-threads';

const thread = (key: string, lastActivityAt: string, extra: Partial<CaseThread> = {}): CaseThread => ({
  key, caseKey: key.split('~')[0], number: key.includes('~') ? Number(key.split('~')[1]) : 1, main: !key.includes('~'),
  title: key.includes('~') ? 'Conversa ' + key : null, titleSource: key.includes('~') ? 'message' : null,
  createdAt: lastActivityAt, createdByName: 'Alex', lastActivityAt, lastMessage: null, running: false, ...extra
});

/** 0116: várias conversas com o especialista (Mesa de gestão e Especialista do PRMake). */
describe('case-threads (0116)', () => {
  it('só épico e PRMAKE têm conversas a mais (a Bancada não)', () => {
    expect(supportsThreads('epic')).toBeTrue();
    expect(supportsThreads('prmake')).toBeTrue();
    expect(supportsThreads('bug')).toBeFalse();
    expect(supportsThreads('user-story' as any)).toBeFalse();
  });

  it('reconhece a conversa a mais do caso', () => {
    expect(isThreadOf('E1092~2', 'E1092')).toBeTrue();
    expect(isThreadOf('PRMAKE~3', 'PRMAKE')).toBeTrue();
    expect(isThreadOf('E1092', 'E1092')).toBeFalse();
    expect(isThreadOf('E10920~2', 'E1092')).toBeFalse();
    expect(isThreadOf('E1093~2', 'E1092')).toBeFalse();
    expect(isThreadOf('E1092~x', 'E1092')).toBeFalse();
    expect(isThreadOf(null, 'E1092')).toBeFalse();
  });

  it('principal fixa no topo, as outras da última interação para a mais antiga', () => {
    const sorted = sortThreads([
      thread('E1~2', '2026-12-01T10:00:00Z'),
      thread('E1~4', '2026-12-01T12:00:00Z'),
      thread('E1', '2026-11-01T00:00:00Z'),
      thread('E1~3', '2026-12-01T11:00:00Z'),
    ]);
    expect(sorted.map((t) => t.key)).toEqual(['E1', 'E1~4', 'E1~3', 'E1~2']);
  });

  it('título: a principal leva o nome do especialista; sem título, "Novo chat"', () => {
    expect(threadTitle(thread('E1', '2026-12-01T00:00:00Z'), 'Especialista de gestão')).toBe('Especialista de gestão');
    expect(threadTitle(thread('E1~2', '2026-12-01T00:00:00Z', { title: '' }), 'X')).toBe(DEFAULT_THREAD_TITLE);
    expect(threadTitle(thread('E1~2', '2026-12-01T00:00:00Z', { title: 'Tipos aceitos no OPL' }), 'X')).toBe('Tipos aceitos no OPL');
  });

  it('título digitado: espaços limpos, até 80, vazio não grava', () => {
    expect(cleanTitle('  Relatório   de  bugs ')).toBe('Relatório de bugs');
    expect(cleanTitle('   ')).toBeNull();
    expect(cleanTitle('a'.repeat(120))!.length).toBe(80);
  });

  it('tempo relativo curto', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(relativeTime('2026-12-01T11:59:40Z', now)).toBe('agora');
    expect(relativeTime('2026-12-01T11:55:00Z', now)).toBe('5 min');
    expect(relativeTime('2026-12-01T09:00:00Z', now)).toBe('3 h');
    expect(relativeTime('2026-11-30T09:00:00Z', now)).toBe('ontem');
    expect(relativeTime('', now)).toBe('');
  });

  it('lembra a conversa aberta por caso (só chave da conversa a mais do próprio caso)', () => {
    rememberThread('E77', 'E77~3');
    expect(recallThread('E77')).toBe('E77~3');
    rememberThread('E77', null);
    expect(recallThread('E77')).toBeNull();
    rememberThread('E77', 'E78~2');
    expect(recallThread('E77')).toBeNull();
  });

  it('texto da confirmação de excluir a conversa', () => {
    const text = deleteThreadText('Tipos aceitos');
    expect(text).toContain('"Tipos aceitos"');
    expect(text).toContain('fotografias de código');
    expect(text).toContain('Não dá para desfazer');
  });
});

describe('CaseChatService — conversas (0116)', () => {
  let api: CaseChatService;
  let ctl: HttpTestingController;
  const base = `${environment.apiUrl}CaseChat`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(CaseChatService);
    ctl = TestBed.inject(HttpTestingController);
  });

  afterEach(() => ctl.verify());

  it('lista e cria pelo caso', async () => {
    const list = firstValueFrom(api.threads('E1092'));
    ctl.expectOne((r) => r.method === 'GET' && r.url === `${base}/E1092/threads`).flush([]);
    expect(await list).toEqual([]);
    const created = firstValueFrom(api.newThread('PRMAKE'));
    ctl.expectOne((r) => r.method === 'POST' && r.url === `${base}/PRMAKE/threads`).flush(thread('PRMAKE~2', '2026-12-01T00:00:00Z'));
    expect((await created).key).toBe('PRMAKE~2');
  });

  it('título e exclusão pela chave da conversa (codificada)', async () => {
    const rename = firstValueFrom(api.renameThread('E1092~2', 'Relatório'));
    const req = ctl.expectOne((r) => r.method === 'PATCH' && r.url === `${base}/${encodeURIComponent('E1092~2')}/title`);
    expect(req.request.body).toEqual({ title: 'Relatório' });
    req.flush(null);
    await rename;
    const del = firstValueFrom(api.deleteThread('E1092~2'));
    ctl.expectOne((r) => r.method === 'DELETE' && r.url === `${base}/${encodeURIComponent('E1092~2')}`).flush(null);
    await del;
  });

  it('as rotas da conversa aceitam a chave da conversa a mais', () => {
    api.get('E1092~2').subscribe();
    ctl.expectOne((r) => r.method === 'GET' && r.url === `${base}/${encodeURIComponent('E1092~2')}`).flush({});
  });
});
