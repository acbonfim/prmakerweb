import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { DEFAULT_SESSION_SETTINGS, IDLE_CLOCK, IDLE_KEYS, IdleService, normalizeSettings } from './idle.service';
import { formatCountdown } from './idle-warning-dialog.component';
import { StorageService } from '../storage.service';
import { WsService } from '../ws.service';
import { UsageTrackerService } from '../usage/usage-tracker.service';
import { environment } from '../../../environments/environment';

/** 0125: sessão encerrada por inatividade — relógio falso e a "outra aba" simulada pelo evento storage. */
describe('IdleService', () => {
  const MIN = 60_000;
  let clock: number;
  let service: IdleService;
  let http: HttpTestingController;
  let router: jasmine.SpyObj<Router>;
  let dialog: { open: jasmine.Spy; ref: { close: jasmine.Spy } };
  let storage: jasmine.SpyObj<StorageService>;
  let ws: jasmine.SpyObj<WsService>;
  let usage: jasmine.SpyObj<UsageTrackerService>;

  function create(lastActivity?: number): void {
    if (lastActivity !== undefined) localStorage.setItem(IDLE_KEYS.lastActivity, String(lastActivity));
    service = TestBed.inject(IdleService);
    http = TestBed.inject(HttpTestingController);
  }

  const settle = () => new Promise((r) => setTimeout(r, 0));

  async function startAndLoad(settings = DEFAULT_SESSION_SETTINGS): Promise<void> {
    service.start();
    if (service.phase() === 'ended') return;
    http.expectOne(`${environment.apiUrl}Session/settings`).flush(settings);
    await settle();
  }

  function otherTab(key: string, value: string): void {
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
  }

  beforeEach(() => {
    localStorage.removeItem(IDLE_KEYS.lastActivity);
    localStorage.removeItem(IDLE_KEYS.sessionEnd);
    localStorage.removeItem(IDLE_KEYS.settings);
    clock = 1_000_000_000_000;
    router = jasmine.createSpyObj<Router>('Router', ['navigate'], { url: '/auth/workbench?card=79047' });
    router.navigate.and.resolveTo(true);
    const ref = { close: jasmine.createSpy('close') };
    dialog = { open: jasmine.createSpy('open').and.returnValue(ref), ref };
    storage = jasmine.createSpyObj<StorageService>('StorageService', ['cleanAccess', 'cleanItem']);
    ws = jasmine.createSpyObj<WsService>('WsService', ['endConnection']);
    usage = jasmine.createSpyObj<UsageTrackerService>('UsageTrackerService', ['endSession']);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: IDLE_CLOCK, useValue: () => clock },
        { provide: Router, useValue: router },
        { provide: MatDialog, useValue: dialog },
        { provide: StorageService, useValue: storage },
        { provide: WsService, useValue: ws },
        { provide: UsageTrackerService, useValue: usage },
      ],
    });
  });

  afterEach(() => {
    service?.stop();
    TestBed.resetTestingModule();
    localStorage.removeItem(IDLE_KEYS.lastActivity);
    localStorage.removeItem(IDLE_KEYS.sessionEnd);
    localStorage.removeItem(IDLE_KEYS.settings);
  });

  it('avisa faltando o tempo do aviso e encerra no limite, limpando a sessão e voltando para a mesma tela', async () => {
    create(clock);
    await startAndLoad();
    expect(service.phase()).toBe('active');

    clock += 9 * MIN + 1_000; // faltam 59 s
    service.tick();
    expect(service.phase()).toBe('warning');
    expect(service.remainingSeconds()).toBe(59);
    expect(dialog.open).toHaveBeenCalledTimes(1);

    clock += 59_000;
    service.tick();
    expect(service.phase()).toBe('ended');
    expect(storage.cleanAccess).toHaveBeenCalled();
    expect(storage.cleanItem).toHaveBeenCalled();
    expect(ws.endConnection).toHaveBeenCalled();
    expect(usage.endSession).toHaveBeenCalled();
    expect(dialog.ref.close).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'idle', returnUrl: '/auth/workbench?card=79047' } });
    expect(JSON.parse(localStorage.getItem(IDLE_KEYS.sessionEnd)!)).toEqual({ at: clock, reason: 'idle' });
  });

  it('uso da pessoa durante o aviso continua a sessão', async () => {
    create(clock);
    await startAndLoad();
    clock += 9 * MIN + 30_000;
    service.tick();
    expect(service.phase()).toBe('warning');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(service.phase()).toBe('active');
    expect(dialog.ref.close).toHaveBeenCalled();
    expect(Number(localStorage.getItem(IDLE_KEYS.lastActivity))).toBe(clock);
  });

  it('"Continuar conectado" zera a contagem', async () => {
    create(clock);
    await startAndLoad();
    clock += 9 * MIN + 30_000;
    service.tick();
    service.continueSession();
    expect(service.phase()).toBe('active');
    clock += 8 * MIN;
    service.tick();
    expect(service.phase()).toBe('active');
  });

  it('mousemove sem o cursor sair do lugar (tela mudando sozinha) não conta como uso', async () => {
    create(clock);
    await startAndLoad();
    document.dispatchEvent(new MouseEvent('mousemove', { screenX: 10, screenY: 10 }));
    const first = clock;
    clock += 6 * MIN;
    document.dispatchEvent(new MouseEvent('mousemove', { screenX: 10, screenY: 10 }));
    clock += 4 * MIN + 1_000;
    service.tick();
    expect(service.phase()).toBe('ended');
    expect(first).toBeLessThan(clock);
  });

  it('abrir a área logada depois do limite (aba fechada, aparelho dormindo) encerra na hora', async () => {
    create(clock - 11 * MIN);
    service.start();
    expect(service.phase()).toBe('ended');
    expect(router.navigate).toHaveBeenCalled();
  });

  it('voltar à aba depois do limite encerra antes de contar o gesto como uso', async () => {
    create(clock);
    await startAndLoad();
    clock += 30 * MIN; // o intervalo não rodou (aparelho dormindo)
    document.dispatchEvent(new MouseEvent('mousedown'));
    expect(service.phase()).toBe('ended');
  });

  it('uso em outra aba mantém esta aberta', async () => {
    create(clock);
    await startAndLoad();
    clock += 8 * MIN;
    otherTab(IDLE_KEYS.lastActivity, String(clock));
    clock += 5 * MIN;
    service.tick();
    expect(service.phase()).toBe('active');
  });

  it('o aviso some quando a pessoa volta a usar outra aba', async () => {
    create(clock);
    await startAndLoad();
    clock += 9 * MIN + 30_000;
    service.tick();
    expect(service.phase()).toBe('warning');
    otherTab(IDLE_KEYS.lastActivity, String(clock));
    expect(service.phase()).toBe('active');
  });

  it('encerramento em outra aba encerra esta sem repetir o aviso às outras', async () => {
    create(clock);
    await startAndLoad();
    const fromOther = JSON.stringify({ at: 123, reason: 'idle' });
    otherTab(IDLE_KEYS.sessionEnd, fromOther);
    expect(service.phase()).toBe('ended');
    expect(storage.cleanAccess).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], jasmine.objectContaining({ queryParams: jasmine.objectContaining({ reason: 'idle' }) }));
    expect(localStorage.getItem(IDLE_KEYS.sessionEnd)).toBe(fromOther);
  });

  it('0 minutos nas Configurações = nunca encerra', async () => {
    create(clock);
    await startAndLoad({ ...DEFAULT_SESSION_SETTINGS, idleTimeoutMinutes: 0 });
    clock += 600 * MIN;
    service.tick();
    expect(service.phase()).toBe('active');
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('usa o tempo das Configurações e guarda a última leitura', async () => {
    create(clock);
    await startAndLoad({ idleTimeoutMinutes: 2, idleWarningSeconds: 30, passkeyOfferEnabled: false });
    expect(service.settings()).toEqual({ idleTimeoutMinutes: 2, idleWarningSeconds: 30, passkeyOfferEnabled: false });
    expect(JSON.parse(localStorage.getItem(IDLE_KEYS.settings)!).idleTimeoutMinutes).toBe(2);
    clock += 2 * MIN;
    service.tick();
    expect(service.phase()).toBe('ended');
  });

  it('API fora do ar: vale o padrão (10 min)', async () => {
    create(clock);
    service.start();
    http.expectOne(`${environment.apiUrl}Session/settings`).flush('erro', { status: 500, statusText: 'erro' });
    await settle();
    clock += 8 * MIN;
    service.tick();
    expect(service.phase()).toBe('active');
    clock += 2 * MIN;
    service.tick();
    expect(service.phase()).toBe('ended');
  });

  it('formata a contagem e normaliza configurações inválidas', async () => {
    expect(formatCountdown(59)).toBe('0:59');
    expect(formatCountdown(125)).toBe('2:05');
    expect(formatCountdown(-3)).toBe('0:00');
    expect(normalizeSettings({ idleTimeoutMinutes: -1 } as never)).toEqual(DEFAULT_SESSION_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SESSION_SETTINGS);
  });
});
