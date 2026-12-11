import { DestroyRef, Injectable, InjectionToken, OnDestroy, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { identificadores } from '../../helpers/identificadores';
import { StorageService } from '../storage.service';
import { WsService } from '../ws.service';
import { UsageTrackerService } from '../usage/usage-tracker.service';
import { AccessKeysService } from '../access-keys.service';
import { IdleWarningDialogComponent, IdleWarningDialogData } from './idle-warning-dialog.component';

/** Configurações da sessão (`GET Session/settings`, Configurações → Sessão e acesso). */
export interface SessionSettings {
  /** Minutos sem uso até encerrar; 0 = nunca encerra por inatividade. */
  idleTimeoutMinutes: number;
  /** Segundos antes do fim em que aparece o aviso. */
  idleWarningSeconds: number;
  /** Oferecer entrar com biometria depois do login com senha. */
  passkeyOfferEnabled: boolean;
}

export const DEFAULT_SESSION_SETTINGS: SessionSettings = { idleTimeoutMinutes: 10, idleWarningSeconds: 60, passkeyOfferEnabled: true };

/** Chaves do `localStorage` — compartilhadas entre as abas (evento `storage`). */
export const IDLE_KEYS = {
  /** Última atividade da pessoa (epoch ms), em qualquer aba. */
  lastActivity: 'prmake_last_activity',
  /** `{ at, reason }` — uma aba encerrou a sessão: as outras encerram junto. */
  sessionEnd: 'prmake_session_end',
  /** Última configuração lida (vale até a próxima leitura e quando a API falha). */
  settings: 'prmake_session_settings',
} as const;

export type IdlePhase = 'off' | 'active' | 'warning' | 'ended';
export type SessionEndReason = 'idle';

/** Relógio da inatividade (trocado nos testes). */
export const IDLE_CLOCK = new InjectionToken<() => number>('IDLE_CLOCK', { providedIn: 'root', factory: () => () => Date.now() });

/** A última atividade só vai para o `localStorage` a cada tanto (mousemove dispara dezenas de vezes por segundo). */
const WRITE_EVERY_MS = 5_000;
const SETTINGS_EVERY_MS = 10 * 60_000;
const WARNING_PANEL = 'idle-warning-panel';
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel', 'scroll', 'pointerdown'] as const;

/**
 * 0125: encerra a sessão depois de um tempo sem uso (padrão 10 min, Configurações → Sessão e acesso).
 *
 * - Atividade = mouse, teclado, toque, rolagem e foco na aba — da pessoa. Polling, tempo real e telas que se atualizam
 *   sozinhas não contam (o mousemove "falso" que o navegador dispara quando a tela muda sob o cursor parado é ignorado).
 * - Várias abas = uma sessão: a última atividade fica no `localStorage`; o encerramento numa aba encerra as outras.
 * - Faltando `idleWarningSeconds`, aviso com contagem e "Continuar conectado"; qualquer uso também continua.
 * - Ao abrir a área logada ou acordar o aparelho, se a última atividade passou do limite, encerra na hora.
 *
 * Os ouvintes de atividade ficam ligados desde o início do app (inclusive na tela de login: entrar é atividade); a
 * contagem só roda na área logada (`start`, chamado pelo PageContainer).
 */
@Injectable({ providedIn: 'root' })
export class IdleService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly storage = inject(StorageService);
  private readonly ws = inject(WsService);
  private readonly usage = inject(UsageTrackerService);
  private readonly accessKeys = inject(AccessKeysService);
  private readonly now = inject(IDLE_CLOCK);

  readonly settings = signal<SessionSettings>(readCachedSettings());
  readonly phase = signal<IdlePhase>('off');
  /** Segundos até encerrar (atualizado durante o aviso). */
  readonly remainingSeconds = signal(0);

  private running = false;
  private lastActivity = 0;
  private lastWritten = 0;
  private lastPointer: { x: number; y: number } | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private settingsTimer: ReturnType<typeof setInterval> | null = null;
  private dialogRef: MatDialogRef<IdleWarningDialogComponent> | null = null;
  private readonly cleanups: (() => void)[] = [];

  constructor() {
    this.lastActivity = readLastActivity() ?? 0;
    const onActivity = (e: Event) => this.onActivity(e);
    for (const type of ACTIVITY_EVENTS)
      document.addEventListener(type, onActivity, { capture: true, passive: true });
    const onVisible = () => { if (document.visibilityState === 'visible') this.onActivity(); };
    const onFocus = () => this.onActivity();
    const onStorage = (e: StorageEvent) => this.onStorage(e);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    this.cleanups.push(() => {
      for (const type of ACTIVITY_EVENTS) document.removeEventListener(type, onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
    });
  }

  /** Área logada abriu: começa a contar (encerra na hora se a última atividade já passou do limite). */
  start(destroyRef?: DestroyRef): void {
    if (this.running) return;
    this.running = true;
    this.phase.set('active');
    this.lastActivity = Math.max(this.lastActivity, readLastActivity() ?? 0) || this.now();
    destroyRef?.onDestroy(() => this.stop());
    this.tick();
    if (!this.running) return;
    this.tickTimer = setInterval(() => this.tick(), 1_000);
    void this.loadSettings();
    this.settingsTimer = setInterval(() => void this.loadSettings(), SETTINGS_EVERY_MS);
  }

  /** Saiu da área logada: para de contar (os ouvintes de atividade continuam). */
  stop(): void {
    this.running = false;
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.settingsTimer) clearInterval(this.settingsTimer);
    this.tickTimer = this.settingsTimer = null;
    this.closeWarning();
    if (this.phase() !== 'ended') this.phase.set('off');
  }

  /** Conta como uso agora (ex.: login concluído com a biometria, sem clique na tela). */
  markActive(): void {
    this.lastActivity = this.now();
    this.write(this.lastActivity);
  }

  /** "Continuar conectado" do aviso. */
  continueSession(): void {
    this.markActive();
    this.tick();
  }

  /** Confere o tempo (a cada segundo, ao voltar à aba e em toda atividade). Público para os testes. */
  tick(): void {
    if (!this.running) return;
    this.lastActivity = Math.max(this.lastActivity, readLastActivity() ?? 0);
    const s = this.settings();
    if (s.idleTimeoutMinutes <= 0) {
      this.phase.set('active');
      this.closeWarning();
      return;
    }
    const left = this.lastActivity + s.idleTimeoutMinutes * 60_000 - this.now();
    if (left <= 0) {
      this.end('idle');
      return;
    }
    if (left <= s.idleWarningSeconds * 1_000) {
      this.remainingSeconds.set(Math.ceil(left / 1_000));
      this.phase.set('warning');
      this.openWarning();
    } else {
      this.phase.set('active');
      this.closeWarning();
    }
  }

  /** Encerra a sessão nesta aba (e avisa as outras, se partiu daqui). */
  end(reason: SessionEndReason, broadcast = true): void {
    if (!this.running) return;
    this.stop();
    this.phase.set('ended');
    try { this.usage.endSession(); } catch { /* telemetria não segura o encerramento */ }
    try { this.ws.endConnection(); } catch { /* idem */ }
    // 0130: a aba que encerrou revoga a chave da sessão no servidor (as outras abas só limpam).
    if (broadcast) {
      try {
        const apiKey = this.storage.getItem('apiKey');
        if (typeof apiKey === 'string') void this.accessKeys.revokeSession(apiKey);
      } catch { /* sem chave guardada */ }
    }
    this.storage.cleanAccess();
    this.storage.cleanItem(apiKeyStorageKey());
    if (broadcast) {
      try { localStorage.setItem(IDLE_KEYS.sessionEnd, JSON.stringify({ at: this.now(), reason })); } catch { /* sem storage */ }
    }
    const current = this.router.url || '/auth/dashboard';
    const returnUrl = current.startsWith('/login') ? undefined : current;
    void this.router.navigate(['/login'], { queryParams: { reason, returnUrl } });
  }

  ngOnDestroy(): void {
    this.stop();
    this.cleanups.forEach((c) => c());
  }

  // ------------------------------------------------------------------ internos

  private onActivity(e?: Event): void {
    // Dentro do aviso quem decide são os botões (senão o mousedown fecharia o aviso antes do clique em "Sair agora").
    if (e?.target instanceof Element && e.target.closest(`.${WARNING_PANEL}`)) return;
    if (e?.type === 'mousemove') {
      const m = e as MouseEvent;
      const same = this.lastPointer && this.lastPointer.x === m.screenX && this.lastPointer.y === m.screenY;
      this.lastPointer = { x: m.screenX, y: m.screenY };
      if (same) return;
    }
    if (!this.running) {
      // Área logada abrindo (antes do start): quem decide é o start, com a última atividade de antes.
      if (location.pathname.startsWith('/auth')) return;
      this.lastActivity = this.now();
      this.write(this.lastActivity);
      return;
    }
    if (this.phase() === 'ended') return;
    // Voltou depois do limite (aparelho dormiu, aba parada): encerra antes de contar o gesto como uso.
    this.tick();
    if (!this.running) return;
    const now = this.now();
    this.lastActivity = now;
    const wasWarning = this.phase() === 'warning';
    if (wasWarning || now - this.lastWritten >= WRITE_EVERY_MS) this.write(now);
    if (wasWarning) this.tick();
  }

  private onStorage(e: StorageEvent): void {
    if (e.key === IDLE_KEYS.lastActivity) {
      const at = Number(e.newValue);
      if (Number.isFinite(at) && at > this.lastActivity) {
        this.lastActivity = at;
        if (this.phase() === 'warning') this.tick();
      }
    } else if (e.key === IDLE_KEYS.sessionEnd && e.newValue) {
      let reason: SessionEndReason = 'idle';
      try { reason = (JSON.parse(e.newValue)?.reason as SessionEndReason) || 'idle'; } catch { /* formato antigo */ }
      this.end(reason, false);
    }
  }

  private write(at: number): void {
    this.lastWritten = at;
    try { localStorage.setItem(IDLE_KEYS.lastActivity, String(at)); } catch { /* sem storage: vale só nesta aba */ }
  }

  private async loadSettings(): Promise<void> {
    try {
      const s = await firstValueFrom(this.http.get<SessionSettings>(`${environment.apiUrl}Session/settings`));
      const next = normalizeSettings(s);
      this.settings.set(next);
      try { localStorage.setItem(IDLE_KEYS.settings, JSON.stringify(next)); } catch { /* sem storage */ }
      this.tick();
    } catch {
      /* sem a API: vale a última lida (ou o padrão) */
    }
  }

  private openWarning(): void {
    if (this.dialogRef) return;
    const data: IdleWarningDialogData = {
      remainingSeconds: this.remainingSeconds,
      idleMinutes: () => this.settings().idleTimeoutMinutes,
      onContinue: () => this.continueSession(),
      onExit: () => this.end('idle'),
    };
    this.dialogRef = this.dialog.open(IdleWarningDialogComponent, {
      data, panelClass: WARNING_PANEL, width: '420px', maxWidth: 'calc(100vw - 32px)', disableClose: true, autoFocus: 'first-tabbable', restoreFocus: true,
    });
  }

  private closeWarning(): void {
    this.dialogRef?.close();
    this.dialogRef = null;
  }
}

function readLastActivity(): number | null {
  try {
    const at = Number(localStorage.getItem(IDLE_KEYS.lastActivity));
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

function readCachedSettings(): SessionSettings {
  try {
    const raw = localStorage.getItem(IDLE_KEYS.settings);
    return raw ? normalizeSettings(JSON.parse(raw)) : DEFAULT_SESSION_SETTINGS;
  } catch {
    return DEFAULT_SESSION_SETTINGS;
  }
}

/** Valores fora do esperado viram o padrão (a API já limita; o cache local pode estar velho). */
export function normalizeSettings(s: Partial<SessionSettings> | null | undefined): SessionSettings {
  const int = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);
  return {
    idleTimeoutMinutes: int(s?.idleTimeoutMinutes, DEFAULT_SESSION_SETTINGS.idleTimeoutMinutes),
    idleWarningSeconds: int(s?.idleWarningSeconds, DEFAULT_SESSION_SETTINGS.idleWarningSeconds),
    passkeyOfferEnabled: typeof s?.passkeyOfferEnabled === 'boolean' ? s.passkeyOfferEnabled : DEFAULT_SESSION_SETTINGS.passkeyOfferEnabled,
  };
}

function apiKeyStorageKey(): string {
  return identificadores.find((e) => e.name === 'apiKey')!.hash;
}
