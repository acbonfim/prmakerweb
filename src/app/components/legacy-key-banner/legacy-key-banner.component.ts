import { Component, DestroyRef, OnInit, effect, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AccessKeysService } from '../../services/access-keys.service';
import { ExecutionQueueService } from '../../services/execution-queue.service';
import { KeyBannersState } from '../../services/session/key-banners.state';
import { SetupGuideService } from '../setup-guide/setup-guide.service';
import { AccessKeysDialogComponent } from '../access-keys-dialog/access-keys-dialog.component';
import {
  LEGACY_CHECK_EVERY_MS, LegacyBannerState, dayKey, legacyBannerDismissed, legacyBannerState,
} from '../access-keys-dialog/access-keys.logic';

const DISMISS_KEY = 'prmake.legacyKeyBanner.dismissed';

/**
 * 0130: aviso para quem ainda usa a chave antiga (sem validade). Quem tem executor não faz nada — ele se atualiza e troca
 * a chave sozinho; o aviso só diz o que está acontecendo (ou pede para ligar a máquina). Comando só para quem não tem
 * executor; script próprio com chave antiga → Minhas chaves. Confere ao entrar e a cada 3 h; "Agora não" esconde até o
 * fim do dia.
 */
@Component({
  selector: 'app-legacy-key-banner',
  standalone: true,
  imports: [MatIconModule],
  template: `
    @if (state() !== 'hidden') {
      <div class="lkb" role="status">
        <mat-icon>{{ state() === 'updating' ? 'sync' : 'key_off' }}</mat-icon>
        @switch (state()) {
          @case ('updating') {
            <span class="lkb__text">Sua máquina está trocando a chave antiga do PRMake pela nova sozinha. Não precisa fazer nada.</span>
          }
          @case ('offline') {
            <span class="lkb__text">Sua máquina ainda usa a chave antiga do PRMake. Ligue o computador com o PRMake e ela se atualiza sozinha.</span>
          }
          @case ('install') {
            <span class="lkb__text">Esta máquina usa a chave antiga do PRMake e não tem o executor para se atualizar sozinha.</span>
            <button class="ds-btn ds-btn--sm ds-btn--primary" (click)="install()">Instalar o executor</button>
          }
          @case ('script') {
            <span class="lkb__text">Um script ou integração sua ainda usa a chave antiga do PRMake. Crie uma chave nova e troque nele.</span>
            <button class="ds-btn ds-btn--sm ds-btn--primary" (click)="openKeys()">Minhas chaves</button>
          }
        }
        <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="dismiss()">{{ state() === 'updating' ? 'Ok' : 'Agora não' }}</button>
      </div>
    }
  `,
  styles: [`
    .lkb { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin: 6px 12px 0; padding: 8px 12px;
      border-radius: var(--ds-r-md); font-size: var(--ds-fs-sm); color: var(--ds-text-1);
      background: color-mix(in srgb, var(--ds-amber) 12%, var(--ds-surface-1));
      border: 1px solid color-mix(in srgb, var(--ds-amber) 40%, transparent); }
    .lkb mat-icon { color: var(--ds-amber); flex: none; }
    .lkb__text { flex: 1; min-width: 220px; }
  `],
})
export class LegacyKeyBannerComponent implements OnInit {
  private readonly api = inject(AccessKeysService);
  private readonly queue = inject(ExecutionQueueService);
  private readonly dialog = inject(MatDialog);
  private readonly setupGuide = inject(SetupGuideService);
  private readonly destroyRef = inject(DestroyRef);
  readonly state = signal<LegacyBannerState>('hidden');
  private readonly banners = inject(KeyBannersState);

  constructor() {
    // 0131: com este aviso na tela, o "Autorizar o Claude Code" espera.
    effect(() => this.banners.legacyVisible.set(this.state() !== 'hidden'));
  }

  ngOnInit(): void {
    this.check();
    const timer = setInterval(() => this.check(), LEGACY_CHECK_EVERY_MS);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  private check(): void {
    if (legacyBannerDismissed(readDismissed(), Date.now())) { this.state.set('hidden'); return; }
    forkJoin({
      usages: this.api.legacyMine(),
      workers: this.queue.myWorkers().pipe(catchError(() => of([]))),
    }).subscribe({
      next: ({ usages, workers }) =>
        this.state.set(legacyBannerDismissed(readDismissed(), Date.now()) ? 'hidden' : legacyBannerState(usages, workers)),
      // Auth sem a 0130 (404) ou fora do ar: sem aviso.
      error: () => this.state.set('hidden'),
    });
  }

  dismiss(): void {
    try { localStorage.setItem(DISMISS_KEY, dayKey(Date.now())); } catch { /* sem storage */ }
    this.state.set('hidden');
  }

  /** 0132: sem executor → Primeiros passos na etapa do executor (uma linha no Terminal + Permitir; o resto pela tela). */
  install(): void {
    void this.setupGuide.open('executor');
  }

  openKeys(): void {
    this.dialog.open(AccessKeysDialogComponent, {
      width: '860px', maxWidth: '96vw', maxHeight: '92vh', panelClass: 'custom-dialog-container', autoFocus: false,
    });
  }
}

function readDismissed(): string | null {
  try { return localStorage.getItem(DISMISS_KEY); } catch { return null; }
}
