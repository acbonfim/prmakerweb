import { EventEmitter, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { WsService } from '../../services/ws.service';
import { StorageService } from '../../services/storage.service';
import { VpnLauncherComponent } from './vpn-launcher.component';
import { VpnSetupComponent } from './vpn-setup.component';
import { LocalExecutorService } from '../../services/local-executor.service';
import {
  VpnWorker, canConnect, canDisconnect, cleanCode, headline, needsSetup, pickWorker, sinceLabel, tone,
} from './vpn.logic';

const W = (over: Partial<VpnWorker> = {}, vpn: Partial<VpnWorker['vpn']> = {}): VpnWorker => ({
  workerId: 'w1', name: 'MacBook do Alex', online: true, supported: true, agentVersion: '1.14.0', pending: null,
  ...over,
  vpn: { configured: true, state: 'disconnected', ...vpn },
});

describe('VPN (0121) — lógica', () => {
  it('green when connected, red when disconnected, amber while busy, grey without executor', () => {
    expect(tone(W({}, { state: 'connected', via: 'prmake' }))).toBe('on');
    expect(tone(W({}, { state: 'connected', via: 'openvpn-connect', configured: false }))).toBe('on');
    expect(tone(W())).toBe('off');
    expect(tone(W({}, { state: 'needs_code' }))).toBe('busy');
    expect(tone(W({ pending: { action: 'connect', requestedAt: '', claimed: false } }))).toBe('busy');
    expect(tone(W({ online: false }, { state: 'connected' }))).toBe('idle');
    expect(tone(W({ supported: false }))).toBe('idle');
    expect(tone(W({}, { configured: false }))).toBe('off'); // desconectada é vermelho mesmo sem o preparo
    expect(tone(null)).toBe('idle');
  });

  it('says where the VPN was connected', () => {
    expect(headline(W({}, { state: 'connected', via: 'prmake' }))).toBe('VPN conectada pelo PRMake');
    expect(headline(W({}, { state: 'connected', via: 'openvpn-connect' }))).toBe('VPN conectada pelo OpenVPN Connect');
    expect(headline(W({}, { state: 'connected', via: 'system', viaName: 'Solvace IKEv2' }))).toBe('VPN conectada (Solvace IKEv2)');
    expect(headline(W({}, { configured: false }))).toBe('VPN não preparada nesta máquina');
    expect(headline(W({ online: false }))).toBe('VPN: executor desligado');
  });

  it('only offers what the machine can do', () => {
    expect(canConnect(W())).toBeTrue();
    expect(canConnect(W({}, { state: 'needs_code' }))).toBeTrue();
    expect(canConnect(W({}, { state: 'connected', via: 'prmake' }))).toBeFalse();
    expect(canConnect(W({}, { configured: false }))).toBeFalse();
    expect(canConnect(W({ online: false }))).toBeFalse();
    expect(canDisconnect(W({}, { state: 'connected', via: 'prmake' }))).toBeTrue();
    expect(canDisconnect(W({}, { state: 'connected', via: 'openvpn-connect' }))).toBeFalse();
    expect(needsSetup(W({}, { configured: false }))).toBeTrue();
    expect(needsSetup(W({}, { configured: false, state: 'connected', via: 'openvpn-connect' }))).toBeFalse();
  });

  it('cleans the code and picks the machine', () => {
    expect(cleanCode(' 123 456 ')).toBe('123456');
    expect(cleanCode('123-456')).toBe('123456');
    expect(cleanCode('12345')).toBeNull();
    expect(cleanCode('12a456')).toBeNull();
    const a = W({ workerId: 'a' }), b = W({ workerId: 'b' });
    expect(pickWorker([a, b], 'b')).toBe(b);
    expect(pickWorker([a, b], 'sumiu')).toBe(a);
    expect(pickWorker([], null)).toBeNull();
  });

  it('since label', () => {
    const now = new Date('2026-12-04T15:00:00');
    expect(sinceLabel(new Date('2026-12-04T14:32:00').toISOString(), now)).toBe('desde 14:32');
    expect(sinceLabel(new Date('2026-12-03T09:05:00').toISOString(), now)).toBe('desde 03/12 09:05');
    expect(sinceLabel(null, now)).toBe('');
  });
});

describe('VpnLauncherComponent (0121)', () => {
  let http: HttpTestingController;
  const url = `${environment.apiUrl}Vpn`;
  const handlers = new Map<string, (p?: unknown) => void>();
  const ws = {
    startConnection: () => undefined, addToGroup: () => undefined, removeFromGroup: () => undefined,
    on: (e: string, h: (p?: unknown) => void) => handlers.set(e, h), off: () => undefined, _resynced: new EventEmitter<void>(),
  };

  beforeEach(() => {
    handlers.clear();
    TestBed.configureTestingModule({
      imports: [VpnLauncherComponent],
      providers: [
        provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting(),
        { provide: WsService, useValue: ws },
        { provide: StorageService, useValue: { getAccess: () => ({ user: { externalId: 'ME' } }) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  function create() {
    const f = TestBed.createComponent(VpnLauncherComponent);
    f.detectChanges();
    return f;
  }

  it('is hidden without an executor and shows the colored circle with one', async () => {
    const f = create();
    http.expectOne(url).flush([]);
    await f.whenStable();
    expect(f.nativeElement.querySelector('.vl')).toBeNull();

    f.componentInstance.load();
    http.expectOne(url).flush([W({}, { state: 'connected', via: 'prmake' })]);
    await f.whenStable();
    const btn = f.nativeElement.querySelector('.vl') as HTMLElement;
    expect(btn.classList).toContain('vl--on');
    expect(btn.getAttribute('aria-label')).toBe('VPN conectada pelo PRMake');
    f.destroy();
  });

  it('sends the code to the own machine and shows the request as pending', () => {
    const f = create();
    http.expectOne(url).flush([W()]);
    const c = f.componentInstance;
    c.code.set('123 456');
    c.connect();
    const req = http.expectOne(`${url}/w1/connect`);
    expect(req.request.body).toEqual({ code: '123456' });
    req.flush(W({ pending: { action: 'connect', requestedAt: '2026-12-04T20:00:00Z', claimed: false } }));
    expect(c.tone()).toBe('busy');
    expect(c.code()).toBe('');
    f.destroy();
  });

  it('shows the server message when the executor is off', () => {
    const f = create();
    http.expectOne(url).flush([W()]);
    const c = f.componentInstance;
    c.code.set('123456');
    c.connect();
    http.expectOne(`${url}/w1/connect`).flush({ error: 'O executor de MacBook está desligado.', code: 'NO_EXECUTOR' }, { status: 409, statusText: 'Conflict' });
    http.expectOne(url).flush([W({ online: false })]);
    expect(c.error()).toBe('O executor de MacBook está desligado.');
    expect(c.tone()).toBe('idle');
    f.destroy();
  });

  it('reloads on the realtime signal only for its own user', () => {
    const f = create();
    http.expectOne(url).flush([W()]);
    handlers.get('vpnChanged')!({ userId: 'outra-pessoa' });
    http.expectNone(url);
    handlers.get('vpnChanged')!({ userId: 'me' });
    http.expectOne(url).flush([W({}, { state: 'connected', via: 'openvpn-connect' })]);
    expect(f.componentInstance.tone()).toBe('on');
    f.destroy();
  });
});

describe('VpnSetupComponent (0121) — preparar pela tela', () => {
  let calls: { method: string; action: string; body?: unknown }[];
  let hello: { hello: unknown; reason: string | null };
  let job = { running: true, step: 'Instalando o programa da VPN…', ok: false } as { running: boolean; step: string; ok: boolean; error?: string };
  const info = { workerId: 'W1', configured: false, engineInstalled: false, job: { running: false },
    profiles: [{ id: 'a.ovpn', name: 'alex.carlos@securityaccess.solvacelabs.com', username: 'alex.carlos', needsPassword: true }] };

  beforeEach(() => {
    calls = [];
    hello = { hello: { worker: 'MacBook do Alex', version: '1.14.1', protocol: 1, features: ['vpn'] }, reason: null };
    job = { running: true, step: 'Instalando o programa da VPN…', ok: false };
    TestBed.configureTestingModule({
      imports: [VpnSetupComponent],
      providers: [provideZonelessChangeDetection(), {
        provide: LocalExecutorService, useValue: {
          hello: async () => hello,
          call: async (_p: string, method: string, action: string, body?: unknown) => {
            calls.push({ method, action, body });
            if (action === 'info') return info;
            if (method === 'POST') return { started: true };
            return job;
          },
        },
      }],
    });
  });

  function create(worker = W({ workerId: 'w1' }, { configured: false })) {
    const f = TestBed.createComponent(VpnSetupComponent);
    f.componentRef.setInput('worker', worker);
    f.detectChanges();
    return f;
  }

  it('from another device it explains where to prepare', async () => {
    hello = { hello: null, reason: 'offline' };
    const c = create().componentInstance;
    await c.check();
    expect(c.phase()).toBe('elsewhere');
    expect(c.message()).toContain('MacBook do Alex');
  });

  it('on another executor machine it does not prepare this one', async () => {
    const c = create(W({ workerId: 'outro' }, { configured: false })).componentInstance;
    await c.check();
    expect(c.phase()).toBe('elsewhere');
    expect(calls.some((x) => x.method === 'POST')).toBeFalse();
  });

  it('on the executor machine: user from the profile, password straight to the executor, progress until done', async () => {
    jasmine.clock().install();
    try {
      const f = create();
      const c = f.componentInstance;
      let prepared = 0;
      c.prepared.subscribe(() => prepared++);
      await c.check();
      expect(c.phase()).toBe('form');
      expect(c.username()).toBe('alex.carlos');
      c.password.set('s3nha');
      await c.start();
      expect(calls.find((x) => x.method === 'POST')!.body).toEqual({ profileId: 'a.ovpn', username: 'alex.carlos', password: 's3nha' });
      expect(c.password()).toBe('');
      expect(c.phase()).toBe('running');

      jasmine.clock().tick(1600); await Promise.resolve(); await Promise.resolve();
      expect(c.step()).toContain('Instalando');
      job = { running: false, step: 'Pronto', ok: true };
      jasmine.clock().tick(1600); await Promise.resolve(); await Promise.resolve();
      expect(c.phase()).toBe('done');
      expect(prepared).toBe(1);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('old executor without the button waits for the update', async () => {
    hello = { hello: { worker: 'MacBook do Alex', version: '1.14.0', protocol: 1, features: ['github'] }, reason: null };
    const c = create().componentInstance;
    await c.check();
    expect(c.message()).toContain('atualizando');
  });
});
