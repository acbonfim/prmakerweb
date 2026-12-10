import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { StorageService } from '../storage.service';

/** Passkey cadastrada (GET v2/passkeys). */
export interface PasskeyItem {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  transports: string[];
}

/** Marca local do aparelho: "aqui a pessoa entra com biometria". Nada secreto (só ids). */
export interface PasskeyMark {
  userName: string;
  /** Id da passkey (base64url). Vazio = passkey sincronizada de outro aparelho: o navegador escolhe. */
  credentialId: string | null;
  label: string;
}

/** Resultado do login por passkey. `unknown` = o servidor não conhece mais a passkey (a marca foi limpa). */
export type PasskeyLoginResult =
  | { kind: 'ok'; retorno: any }
  | { kind: 'cancelled' }
  | { kind: 'unknown' }
  | { kind: 'error'; message: string };

export const PASSKEY_MARK_KEY = 'prmake_passkey';
export const PASSKEY_DECLINED_KEY = 'prmake_passkey_declined';

/** Rótulo do recurso do aparelho (Touch ID, Face ID, digital…) — o que a pessoa reconhece. */
export function platformLabel(ua: string, maxTouchPoints = 0): string {
  const isIPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (/iPhone|iPod/.test(ua)) return 'Face ID';
  if (isIPad) return 'Face ID ou Touch ID';
  if (/Android/.test(ua)) return 'digital ou rosto';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Touch ID';
  if (/Windows/.test(ua)) return 'Windows Hello';
  return 'biometria';
}

/** Nome sugerido para a passkey: aparelho · navegador. */
export function deviceName(ua: string, maxTouchPoints = 0): string {
  const isIPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  const device = /iPhone/.test(ua) ? 'iPhone'
    : isIPad ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /Macintosh|Mac OS X/.test(ua) ? 'Mac'
    : /Windows/.test(ua) ? 'Windows'
    : /Linux/.test(ua) ? 'Linux'
    : 'Aparelho';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /CriOS\/|Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : '';
  return browser ? `${device} · ${browser}` : device;
}

// ---- base64url <-> ArrayBuffer (navegadores sem parse*FromJSON / toJSON, ex.: Safari antigo) ----

export function b64urlToBuffer(value: string): ArrayBuffer {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export function bufferToB64url(buffer: ArrayBuffer | ArrayBufferView): string {
  const bytes = buffer instanceof ArrayBuffer
    ? new Uint8Array(buffer)
    : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function creationOptionsFromJSON(o: any): PublicKeyCredentialCreationOptions {
  const PKC: any = (globalThis as any).PublicKeyCredential;
  if (PKC?.parseCreationOptionsFromJSON) return PKC.parseCreationOptionsFromJSON(o);
  return {
    ...o,
    challenge: b64urlToBuffer(o.challenge),
    user: { ...o.user, id: b64urlToBuffer(o.user.id) },
    excludeCredentials: (o.excludeCredentials ?? []).map((c: any) => ({ ...c, id: b64urlToBuffer(c.id) })),
  };
}

export function requestOptionsFromJSON(o: any): PublicKeyCredentialRequestOptions {
  const PKC: any = (globalThis as any).PublicKeyCredential;
  if (PKC?.parseRequestOptionsFromJSON) return PKC.parseRequestOptionsFromJSON(o);
  return {
    ...o,
    challenge: b64urlToBuffer(o.challenge),
    allowCredentials: (o.allowCredentials ?? []).map((c: any) => ({ ...c, id: b64urlToBuffer(c.id) })),
  };
}

export function credentialToJSON(cred: any): any {
  if (typeof cred?.toJSON === 'function') return cred.toJSON();
  const r = cred.response;
  const response: any = { clientDataJSON: bufferToB64url(r.clientDataJSON) };
  if (r.attestationObject) {
    response.attestationObject = bufferToB64url(r.attestationObject);
    response.transports = typeof r.getTransports === 'function' ? r.getTransports() : [];
    if (typeof r.getAuthenticatorData === 'function') response.authenticatorData = bufferToB64url(r.getAuthenticatorData());
    if (typeof r.getPublicKeyAlgorithm === 'function') response.publicKeyAlgorithm = r.getPublicKeyAlgorithm();
    const pk = typeof r.getPublicKey === 'function' ? r.getPublicKey() : null;
    if (pk) response.publicKey = bufferToB64url(pk);
  } else {
    response.authenticatorData = bufferToB64url(r.authenticatorData);
    response.signature = bufferToB64url(r.signature);
    if (r.userHandle) response.userHandle = bufferToB64url(r.userHandle);
  }
  return {
    id: cred.id,
    rawId: bufferToB64url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: typeof cred.getClientExtensionResults === 'function' ? cred.getClientExtensionResults() : {},
    response,
  };
}

/**
 * Entrar com biometria (passkeys / WebAuthn) — Touch ID, Face ID, digital, Windows Hello. A biometria fica no aparelho;
 * a auth guarda só a chave pública. O login por passkey devolve a mesma resposta do login com senha.
 */
@Injectable({ providedIn: 'root' })
export class PasskeyService {
  private readonly http = inject(HttpClient);
  private readonly storage = inject(StorageService);
  private readonly base = `${environment.urlApiAuth}v2/passkeys`;

  /** Recurso do aparelho para os textos ("Entrar com Touch ID"). */
  readonly label = platformLabel(navigator.userAgent, navigator.maxTouchPoints ?? 0);

  /** O navegador sabe fazer passkey (contexto seguro + API). */
  get apiAvailable(): boolean {
    return typeof window !== 'undefined' && window.isSecureContext && !!(window as any).PublicKeyCredential
      && !!navigator.credentials;
  }

  /** O aparelho tem biometria/bloqueio de tela utilizável (Touch ID, Face ID, Windows Hello…). */
  async isSupported(): Promise<boolean> {
    if (!this.apiAvailable) return false;
    try {
      return await (window as any).PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      return false;
    }
  }

  // ---------- marca local ----------

  getMark(): PasskeyMark | null {
    try {
      const raw = localStorage.getItem(PASSKEY_MARK_KEY);
      const mark = raw ? JSON.parse(raw) : null;
      return mark && typeof mark.userName === 'string' ? mark : null;
    } catch {
      return null;
    }
  }

  setMark(mark: PasskeyMark): void {
    try { localStorage.setItem(PASSKEY_MARK_KEY, JSON.stringify(mark)); } catch { /* sem armazenamento: pede a senha */ }
  }

  clearMark(): void {
    try { localStorage.removeItem(PASSKEY_MARK_KEY); } catch { /* idem */ }
  }

  isDeclined(userName: string): boolean {
    try {
      const map = JSON.parse(localStorage.getItem(PASSKEY_DECLINED_KEY) || '{}');
      return !!map[(userName || '').toLowerCase()];
    } catch {
      return false;
    }
  }

  setDeclined(userName: string, declined: boolean): void {
    try {
      const map = JSON.parse(localStorage.getItem(PASSKEY_DECLINED_KEY) || '{}');
      const key = (userName || '').toLowerCase();
      if (declined) map[key] = true; else delete map[key];
      localStorage.setItem(PASSKEY_DECLINED_KEY, JSON.stringify(map));
    } catch { /* idem */ }
  }

  /** Vale oferecer a biometria depois do login com senha? */
  async shouldOffer(userName: string): Promise<boolean> {
    if (!userName || this.isDeclined(userName)) return false;
    const mark = this.getMark();
    if (mark && mark.userName.toLowerCase() === userName.toLowerCase()) return false;
    return this.isSupported();
  }

  // ---------- cerimônias ----------

  /**
   * Ativa a biometria neste aparelho para a pessoa logada. Devolve a passkey criada; `already` quando o aparelho já
   * tem uma passkey desta conta (o navegador recusa duplicar) — a marca é gravada mesmo assim.
   */
  async register(userName: string): Promise<{ kind: 'ok'; passkey: PasskeyItem } | { kind: 'already' } | { kind: 'cancelled' } | { kind: 'error'; message: string }> {
    try {
      const opts: any = await firstValueFrom(this.http.post<any>(`${this.base}/register/options`, {}, { headers: this.bearer() }));
      let cred: any;
      try {
        cred = await navigator.credentials.create({ publicKey: creationOptionsFromJSON(opts.object.options) });
      } catch (e: any) {
        if (e?.name === 'InvalidStateError') {
          this.setMark({ userName, credentialId: null, label: this.label });
          return { kind: 'already' };
        }
        if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return { kind: 'cancelled' };
        throw e;
      }
      if (!cred) return { kind: 'cancelled' };
      const res: any = await firstValueFrom(this.http.post<any>(`${this.base}/register`, {
        challengeId: opts.object.challengeId,
        credential: credentialToJSON(cred),
        name: deviceName(navigator.userAgent, navigator.maxTouchPoints ?? 0),
      }, { headers: this.bearer() }));
      const passkey: PasskeyItem = res.object;
      this.setMark({ userName, credentialId: passkey.id, label: this.label });
      this.setDeclined(userName, false);
      return { kind: 'ok', passkey };
    } catch (e: any) {
      return { kind: 'error', message: e?.error?.message || 'Não consegui ativar a biometria neste aparelho. Tente de novo.' };
    }
  }

  /** Login só com a biometria. Usa a passkey da marca, se houver; senão o navegador oferece as desta conta/domínio. */
  async login(): Promise<PasskeyLoginResult> {
    const mark = this.getMark();
    let opts: any;
    try {
      opts = await firstValueFrom(this.http.post<any>(`${this.base}/login/options`, { credentialId: mark?.credentialId || null }));
    } catch (e: any) {
      if (e?.status === 401) {
        this.clearMark();
        return { kind: 'unknown' };
      }
      return { kind: 'error', message: this.connectionMessage(e) };
    }

    let cred: any;
    try {
      cred = await navigator.credentials.get({ publicKey: requestOptionsFromJSON(opts.object.options) });
    } catch (e: any) {
      return { kind: 'cancelled' };
    }
    if (!cred) return { kind: 'cancelled' };

    try {
      const retorno: any = await firstValueFrom(this.http.post<any>(`${this.base}/login`, {
        challengeId: opts.object.challengeId,
        credential: credentialToJSON(cred),
      }));
      const userName = retorno?.object?.user?.userName || mark?.userName || '';
      this.setMark({ userName, credentialId: cred.id, label: this.label });
      return { kind: 'ok', retorno };
    } catch (e: any) {
      if (e?.status === 401) {
        this.clearMark();
        return { kind: 'unknown' };
      }
      return { kind: 'error', message: e?.error?.message || this.connectionMessage(e) };
    }
  }

  // ---------- gestão (Meu perfil / admin) ----------

  list(): Promise<PasskeyItem[]> {
    return firstValueFrom(this.http.get<any>(this.base, { headers: this.bearer() })).then(r => r?.object ?? []);
  }

  rename(id: string, name: string): Promise<PasskeyItem> {
    return firstValueFrom(this.http.put<any>(`${this.base}/${encodeURIComponent(id)}`, { name }, { headers: this.bearer() }))
      .then(r => r.object);
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.base}/${encodeURIComponent(id)}`, { headers: this.bearer() }));
    const mark = this.getMark();
    if (mark?.credentialId === id) this.clearMark();
  }

  /** Admin: remove todas as passkeys de um usuário (aparelho perdido). */
  removeAllOfUser(externalId: string): Promise<{ removed: number; message: string }> {
    return firstValueFrom(this.http.delete<any>(`${this.base}/user/${encodeURIComponent(externalId)}`, { headers: this.bearer() }))
      .then(r => ({ removed: r?.object?.removed ?? 0, message: r?.message ?? '' }));
  }

  /** A passkey da marca é esta? (para o "Este aparelho" na lista). */
  isThisDevice(id: string): boolean {
    return this.getMark()?.credentialId === id;
  }

  private connectionMessage(e: any): string {
    return e?.status === 0
      ? 'Não foi possível conectar ao servidor de autenticação. Tente novamente.'
      : 'Não foi possível entrar com a biometria. Use a senha.';
  }

  // A auth usa Bearer; em rotas auth/* o interceptor só põe x-api-key, então o Bearer vai explícito (como no AuthService).
  private bearer(): HttpHeaders {
    const access: any = this.storage.getAccess();
    return new HttpHeaders({ Authorization: `Bearer ${access?.accessToken ?? ''}` });
  }
}
