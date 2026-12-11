import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../environments/environment';
import { UsageTrackerService } from '../services/usage/usage-tracker.service';
import { UsageInterceptor } from './usage.interceptor';

describe('0135 interceptor de uso: chamada automática não é ação da pessoa', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let interacted = true;
  const recorded: string[] = [];
  const busy: string[] = [];

  beforeEach(() => {
    recorded.length = 0;
    busy.length = 0;
    const tracker = {
      interactedWithin: () => interacted,
      busy: (label: string) => { busy.push(label); return () => undefined; },
      record: (kind: string) => { recorded.push(kind); },
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: UsageTrackerService, useValue: tracker },
        { provide: HTTP_INTERCEPTORS, useClass: UsageInterceptor, multi: true },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });

  it('POST depois de um clique vira ação', () => {
    interacted = true;
    http.post(`${environment.apiUrl}Azure/cards/summary/save`, {}).subscribe();
    ctrl.expectOne(() => true).flush({});
    expect(recorded).toEqual(['action']);
  });

  it('POST automático (aba parada) não vira ação nem "executando"', (done) => {
    interacted = false;
    http.post(`${environment.apiUrl}Azure/cards/summary`, {}).subscribe();
    const req = ctrl.expectOne(() => true);
    setTimeout(() => {
      req.flush({});
      expect(recorded).toEqual([]);
      expect(busy).toEqual([]);
      done();
    }, 1_700);
  });

  it('erro de chamada automática continua registrado', () => {
    interacted = false;
    http.get(`${environment.apiUrl}Vpn`).subscribe({ error: () => undefined });
    ctrl.expectOne(() => true).flush('x', { status: 500, statusText: 'erro' });
    expect(recorded).toEqual(['error']);
  });
});
