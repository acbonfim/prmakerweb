import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  PASSKEY_DECLINED_KEY, PASSKEY_MARK_KEY, PasskeyService, b64urlToBuffer, bufferToB64url, credentialToJSON,
  creationOptionsFromJSON, deviceName, platformLabel,
} from './passkey.service';
import { StorageService } from '../storage.service';
import { environment } from '../../../environments/environment';

const UA = {
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  windowsEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
};

/** 0125: entrar com biometria — rótulos, base64url, marca local, oferta e o login por passkey. */
describe('PasskeyService', () => {
  describe('rótulo e nome do aparelho', () => {
    it('usa o nome do recurso de cada plataforma', () => {
      expect(platformLabel(UA.mac)).toBe('Touch ID');
      expect(platformLabel(UA.iphone)).toBe('Face ID');
      expect(platformLabel(UA.macSafari, 5)).toBe('Face ID ou Touch ID'); // iPad se apresenta como Mac
      expect(platformLabel(UA.android)).toBe('digital ou rosto');
      expect(platformLabel(UA.windowsEdge)).toBe('Windows Hello');
      expect(platformLabel('curl/8')).toBe('biometria');
    });

    it('sugere aparelho · navegador', () => {
      expect(deviceName(UA.mac)).toBe('Mac · Chrome');
      expect(deviceName(UA.macSafari)).toBe('Mac · Safari');
      expect(deviceName(UA.iphone)).toBe('iPhone · Safari');
      expect(deviceName(UA.android)).toBe('Android · Chrome');
      expect(deviceName(UA.windowsEdge)).toBe('Windows · Edge');
    });
  });

  describe('base64url', () => {
    it('ida e volta sem + / =', () => {
      const bytes = new Uint8Array([0xfb, 0xff, 0x00, 0x10, 0x3e, 0x3f, 0x7f]);
      const s = bufferToB64url(bytes);
      expect(s).not.toMatch(/[+/=]/);
      expect(new Uint8Array(b64urlToBuffer(s))).toEqual(bytes);
    });

    it('converte as opções de cadastro quando o navegador não tem parseCreationOptionsFromJSON', () => {
      const PKC: any = (globalThis as any).PublicKeyCredential;
      const original = PKC?.parseCreationOptionsFromJSON;
      if (PKC) PKC.parseCreationOptionsFromJSON = undefined;
      try {
        const o: any = creationOptionsFromJSON({
          challenge: 'AAEC', user: { id: 'AQ', name: 'a', displayName: 'A' }, excludeCredentials: [{ id: 'Ag', type: 'public-key' }],
          rp: { id: 'localhost', name: 'x' }, pubKeyCredParams: [],
        });
        expect(new Uint8Array(o.challenge)).toEqual(new Uint8Array([0, 1, 2]));
        expect(new Uint8Array(o.user.id)).toEqual(new Uint8Array([1]));
        expect(new Uint8Array(o.excludeCredentials[0].id)).toEqual(new Uint8Array([2]));
      } finally {
        if (PKC) PKC.parseCreationOptionsFromJSON = original;
      }
    });

    it('serializa a resposta do login sem toJSON', () => {
      const buf = (n: number[]) => new Uint8Array(n).buffer;
      const json = credentialToJSON({
        id: 'AQ', rawId: buf([1]), type: 'public-key', authenticatorAttachment: 'platform',
        getClientExtensionResults: () => ({}),
        response: { clientDataJSON: buf([2]), authenticatorData: buf([3]), signature: buf([4]), userHandle: buf([5]) },
      });
      expect(json.response).toEqual({ clientDataJSON: 'Ag', authenticatorData: 'Aw', signature: 'BA', userHandle: 'BQ' });
      expect(json.rawId).toBe('AQ');
    });
  });

  describe('marca local, oferta e login', () => {
    let service: PasskeyService;
    let http: HttpTestingController;

    beforeEach(() => {
      localStorage.removeItem(PASSKEY_MARK_KEY);
      localStorage.removeItem(PASSKEY_DECLINED_KEY);
      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: StorageService, useValue: { getAccess: () => ({ accessToken: 'tok' }) } },
        ],
      });
      service = TestBed.inject(PasskeyService);
      http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
      http.verify();
      localStorage.removeItem(PASSKEY_MARK_KEY);
      localStorage.removeItem(PASSKEY_DECLINED_KEY);
    });

    it('guarda e limpa a marca', () => {
      expect(service.getMark()).toBeNull();
      service.setMark({ userName: 'ana', credentialId: 'AQ', label: 'Touch ID' });
      expect(service.getMark()?.credentialId).toBe('AQ');
      expect(service.isThisDevice('AQ')).toBeTrue();
      service.clearMark();
      expect(service.getMark()).toBeNull();
    });

    it('marca corrompida vale como sem marca', () => {
      localStorage.setItem(PASSKEY_MARK_KEY, '{x');
      expect(service.getMark()).toBeNull();
    });

    it('"Não perguntar neste aparelho" vale por pessoa, sem diferenciar maiúsculas', () => {
      service.setDeclined('Ana', true);
      expect(service.isDeclined('ana')).toBeTrue();
      expect(service.isDeclined('bia')).toBeFalse();
      service.setDeclined('ANA', false);
      expect(service.isDeclined('ana')).toBeFalse();
    });

    it('não oferece para quem recusou, para quem já tem a marca, nem sem biometria', async () => {
      spyOn(service, 'isSupported').and.resolveTo(true);
      expect(await service.shouldOffer('ana')).toBeTrue();
      service.setDeclined('ana', true);
      expect(await service.shouldOffer('ana')).toBeFalse();
      service.setDeclined('ana', false);
      service.setMark({ userName: 'ANA', credentialId: 'AQ', label: 'Touch ID' });
      expect(await service.shouldOffer('ana')).toBeFalse();
      expect(await service.shouldOffer('')).toBeFalse();
      (service.isSupported as jasmine.Spy).and.resolveTo(false);
      expect(await service.shouldOffer('bia')).toBeFalse();
    });

    it('passkey que o servidor não conhece mais: limpa a marca e devolve unknown', async () => {
      service.setMark({ userName: 'ana', credentialId: 'AQ', label: 'Touch ID' });
      const result = service.login();
      const req = http.expectOne(`${environment.urlApiAuth}v2/passkeys/login/options`);
      expect(req.request.body).toEqual({ credentialId: 'AQ' });
      req.flush({ message: 'Passkey não reconhecida' }, { status: 401, statusText: 'Unauthorized' });
      expect((await result).kind).toBe('unknown');
      expect(service.getMark()).toBeNull();
    });

    it('cancelar o pedido do sistema não apaga a marca', async () => {
      service.setMark({ userName: 'ana', credentialId: 'AQ', label: 'Touch ID' });
      spyOn(navigator.credentials, 'get').and.rejectWith(new DOMException('cancel', 'NotAllowedError'));
      const result = service.login();
      http.expectOne(`${environment.urlApiAuth}v2/passkeys/login/options`)
        .flush({ object: { challengeId: 'c1', options: { challenge: 'AAEC', allowCredentials: [{ id: 'AQ', type: 'public-key' }] } } });
      expect((await result).kind).toBe('cancelled');
      expect(service.getMark()?.credentialId).toBe('AQ');
    });

    it('cadastro manda o Bearer, o nome do aparelho e grava a marca', async () => {
      const fake: any = {
        id: 'BQ', rawId: new Uint8Array([5]).buffer, type: 'public-key',
        toJSON: () => ({ id: 'BQ', rawId: 'BQ', type: 'public-key', response: {} }),
      };
      spyOn(navigator.credentials, 'create').and.resolveTo(fake);
      const result = service.register('ana');
      const opts = http.expectOne(`${environment.urlApiAuth}v2/passkeys/register/options`);
      expect(opts.request.headers.get('Authorization')).toBe('Bearer tok');
      opts.flush({ object: { challengeId: 'c2', options: {
        challenge: 'AAEC', rp: { id: 'localhost', name: 'x' }, user: { id: 'AQ', name: 'ana', displayName: 'Ana' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      } } });
      await new Promise(r => setTimeout(r));
      const reg = http.expectOne(`${environment.urlApiAuth}v2/passkeys/register`);
      expect(reg.request.body.challengeId).toBe('c2');
      expect(reg.request.body.credential.id).toBe('BQ');
      expect(typeof reg.request.body.name).toBe('string');
      reg.flush({ object: { id: 'BQ', name: 'Mac · Chrome', createdAt: '2026-12-10T12:00:00Z', lastUsedAt: null, transports: [] } });
      const r = await result;
      expect(r.kind).toBe('ok');
      expect(service.getMark()).toEqual({ userName: 'ana', credentialId: 'BQ', label: service.label });
    });

    it('aparelho que já tem a passkey desta conta: grava a marca sem id (o navegador escolhe)', async () => {
      spyOn(navigator.credentials, 'create').and.rejectWith(new DOMException('dup', 'InvalidStateError'));
      const result = service.register('ana');
      http.expectOne(`${environment.urlApiAuth}v2/passkeys/register/options`).flush({ object: { challengeId: 'c3', options: {
        challenge: 'AAEC', rp: { id: 'localhost', name: 'x' }, user: { id: 'AQ', name: 'ana', displayName: 'Ana' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      } } });
      expect((await result).kind).toBe('already');
      expect(service.getMark()).toEqual({ userName: 'ana', credentialId: null, label: service.label });
    });
  });
});
