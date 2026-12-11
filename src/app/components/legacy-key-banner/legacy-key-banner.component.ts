import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { AccessKeysService } from '../../services/access-keys.service';
import { SkillsDialogComponent } from '../skills-dialog/skills-dialog.component';
import { LEGACY_CHECK_EVERY_MS, dayKey, legacyBannerDismissed, legacyMachineUsages } from '../access-keys-dialog/access-keys.logic';

const DISMISS_KEY = 'prmake.legacyKeyBanner.dismissed';

/**
 * 0130: aviso para quem ainda usa a chave antiga (sem validade) numa máquina — skills, executor, Claude Code. Confere
 * ao entrar e a cada 3 h; "Agora não" esconde até o fim do dia. "Atualizar" abre o comando de instalação/atualização.
 */
@Component({
  selector: 'app-legacy-key-banner',
  standalone: true,
  imports: [MatIconModule],
  template: `
    @if (show()) {
      <div class="lkb" role="status">
        <mat-icon>key_off</mat-icon>
        <span class="lkb__text">Sua máquina ainda usa a chave antiga do PRMake. Atualize para continuar funcionando depois da data de corte.</span>
        <button class="ds-btn ds-btn--sm ds-btn--primary" (click)="update()">Atualizar</button>
        <button class="ds-btn ds-btn--sm ds-btn--ghost" (click)="dismiss()">Agora não</button>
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
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  readonly show = signal(false);

  ngOnInit(): void {
    this.check();
    const timer = setInterval(() => this.check(), LEGACY_CHECK_EVERY_MS);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  private check(): void {
    if (legacyBannerDismissed(readDismissed(), Date.now())) { this.show.set(false); return; }
    this.api.legacyMine().subscribe({
      next: (items) => this.show.set(legacyMachineUsages(items).length > 0 && !legacyBannerDismissed(readDismissed(), Date.now())),
      // Auth sem a 0130 (404) ou fora do ar: sem aviso.
      error: () => this.show.set(false),
    });
  }

  dismiss(): void {
    try { localStorage.setItem(DISMISS_KEY, dayKey(Date.now())); } catch { /* sem storage */ }
    this.show.set(false);
  }

  update(): void {
    this.dialog.open(SkillsDialogComponent, {
      width: '680px', maxWidth: '94vw', maxHeight: '92vh', panelClass: 'custom-dialog-container', autoFocus: false,
    });
  }
}

function readDismissed(): string | null {
  try { return localStorage.getItem(DISMISS_KEY); } catch { return null; }
}
