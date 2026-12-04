import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { TranslatorPanelComponent } from './translator-panel.component';
import {
  AUTO, TranslateResult, clipPreview, languageName, sameLanguage, shouldSuggestClipboard, swapLanguages, textHash
} from './translator.logic';

const res = (extra: Partial<TranslateResult> = {}): TranslateResult =>
  ({ text: 'Bom dia', source: 'en', target: 'pt', detected: true, ...extra });

describe('translator (0119)', () => {
  it('names the languages in portuguese', () => {
    expect(languageName('en')).toBe('Inglês');
    expect(languageName('zh-cn')).toBe('Chinês (simplificado)');
    expect(languageName('und')).toBe('Desconhecido');
    expect(languageName('ca')).toBe('Catalão');
  });

  it('compares languages like the API', () => {
    expect(sameLanguage('pt', 'pt-BR')).toBeTrue();
    expect(sameLanguage('zh-CN', 'zh-TW')).toBeFalse();
    expect(sameLanguage('en', null)).toBeFalse();
  });

  it('swaps using the detected source and the resolved target', () => {
    expect(swapLanguages(AUTO, AUTO, res())).toEqual({ source: 'pt', target: 'en' });
    expect(swapLanguages('es', 'fr', null)).toEqual({ source: 'fr', target: 'es' });
    expect(swapLanguages(AUTO, 'fr', null)).toBeNull();
    expect(swapLanguages(AUTO, AUTO, res({ source: 'und' }))).toBeNull();
  });

  it('previews the copied text in one short line', () => {
    expect(clipPreview('  curto\n texto ')).toBe('curto texto');
    const long = 'The quick brown fox jumps over the lazy dog while the cat watches from the window';
    const p = clipPreview(long, 40);
    expect(p.endsWith('…')).toBeTrue();
    expect(p.length).toBeLessThanOrEqual(41);
    expect(p).toBe('The quick brown fox jumps over the lazy…');
  });

  it('suggests only new copied text that is worth translating', () => {
    const clip = 'Please review the pull request';
    expect(shouldSuggestClipboard(clip, null, '', null)).toBeTrue();
    expect(shouldSuggestClipboard(clip, textHash(clip), '', null)).toBeFalse();      // já sugerido
    expect(shouldSuggestClipboard(clip, null, clip, null)).toBeFalse();               // já está no tradutor
    expect(shouldSuggestClipboard(clip, null, '', clip)).toBeFalse();                 // é a tradução copiada
    expect(shouldSuggestClipboard('https://dev.azure.com/x', null, '', null)).toBeFalse();
    expect(shouldSuggestClipboard('12345', null, '', null)).toBeFalse();
    expect(shouldSuggestClipboard('', null, '', null)).toBeFalse();
  });
});

describe('TranslatorPanelComponent (0119)', () => {
  let http: HttpTestingController;
  const url = `${environment.apiUrl}Translation`;

  beforeEach(() => {
    try { localStorage.removeItem('prmake.translator.target'); localStorage.removeItem('prmake.translator.clipSeen'); } catch { /* */ }
    TestBed.configureTestingModule({
      imports: [TranslatorPanelComponent],
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const type = (c: TranslatorPanelComponent, value: string, paste = false) => {
    const p = c as any;
    if (paste) p.onPaste();
    p.onInput(value);
  };

  it('waits for a pause while typing and keeps only the last request', async () => {
    jasmine.clock().install();
    try {
      const c = TestBed.createComponent(TranslatorPanelComponent).componentInstance;
      type(c, 'Good');
      jasmine.clock().tick(100);
      type(c, 'Good morning');
      jasmine.clock().tick(349);
      http.expectNone(url);
      jasmine.clock().tick(1);
      const req = http.expectOne(url);
      expect(req.request.body).toEqual({ text: 'Good morning', source: null, target: null });
      req.flush(res());
      expect(c.result()?.text).toBe('Bom dia');
      expect(c.busy()).toBeFalse();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('translates pasted text at once and repeated text from the cache', () => {
    const c = TestBed.createComponent(TranslatorPanelComponent).componentInstance;
    type(c, 'Hello there', true);
    http.expectOne(url).flush(res({ text: 'Olá' }));
    expect(c.result()?.text).toBe('Olá');

    type(c, '', false);
    expect(c.result()).toBeNull();
    type(c, 'Hello there', false); // mesmo texto: sai do cache, sem esperar a pausa
    http.expectNone(url);
    expect(c.result()?.text).toBe('Olá');
  });

  it('remembers the chosen target and sends the chosen languages', () => {
    const c = TestBed.createComponent(TranslatorPanelComponent).componentInstance as any;
    c.onPaste(); c.onInput('Hola');
    http.expectOne(url).flush(res({ source: 'es', text: 'Olá' }));
    c.setTarget('fr');
    const req = http.expectOne(url);
    expect(req.request.body).toEqual({ text: 'Hola', source: null, target: 'fr' });
    req.flush(res({ source: 'es', target: 'fr', text: 'Salut' }));
    expect(localStorage.getItem('prmake.translator.target')).toBe('fr');
    expect(TestBed.createComponent(TranslatorPanelComponent).componentInstance.target()).toBe('fr');
  });

  it('swap puts the translation in the box and inverts the languages', () => {
    const c = TestBed.createComponent(TranslatorPanelComponent).componentInstance as any;
    c.onPaste(); c.onInput('Good morning');
    http.expectOne(url).flush(res());
    c.swap();
    expect(c.text()).toBe('Bom dia');
    expect([c.source(), c.target()]).toEqual(['pt', 'en']);
    const req = http.expectOne(url);
    expect(req.request.body).toEqual({ text: 'Bom dia', source: 'pt', target: 'en' });
    req.flush(res({ text: 'Good morning', source: 'pt', target: 'en', detected: false }));
  });

  it('shows the server message when the translator is unavailable', () => {
    const c = TestBed.createComponent(TranslatorPanelComponent).componentInstance;
    type(c, 'Hello', true);
    http.expectOne(url).flush({ message: 'O tradutor ainda não está liberado.' }, { status: 503, statusText: 'x' });
    expect(c.error()).toBe('O tradutor ainda não está liberado.');
  });

  it('suggests the copied text once and translates it on click', async () => {
    spyOn(navigator.permissions, 'query').and.resolveTo({ state: 'granted' } as PermissionStatus);
    spyOn(navigator.clipboard, 'readText').and.resolveTo('  Please review the pull request  ');
    const c = TestBed.createComponent(TranslatorPanelComponent).componentInstance as any;

    await c.checkClipboard();
    expect(c.clip()).toBe('Please review the pull request');
    expect(c.clipLabel()).toBe('Please review the pull request');
    c.useClipboard();
    expect(c.clip()).toBeNull();
    const req = http.expectOne(url);
    expect(req.request.body.text).toBe('Please review the pull request');
    req.flush(res({ text: 'Por favor, revise o pull request' }));

    c.clear();
    await c.checkClipboard(); // o mesmo texto copiado não é sugerido de novo
    expect(c.clip()).toBeNull();
  });

  it('browsers without clipboard permission get a paste button', async () => {
    spyOn(navigator.permissions, 'query').and.rejectWith(new TypeError('clipboard-read'));
    const c = TestBed.createComponent(TranslatorPanelComponent).componentInstance;
    await c.checkClipboard();
    expect(c.clip()).toBeNull();
    expect(c.canPaste()).toBeTrue();
  });
});
