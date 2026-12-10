import { ChangeDetectionStrategy, Component, Signal, computed, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

export interface IdleWarningDialogData {
  remainingSeconds: Signal<number>;
  idleMinutes: () => number;
  onContinue: () => void;
  onExit: () => void;
}

/** 0125: aviso antes de a sessão encerrar por inatividade (o IdleService abre e fecha). */
@Component({
  selector: 'app-idle-warning-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title class="idle__title"><mat-icon>schedule</mat-icon> Você ainda está aí?</h2>
    <mat-dialog-content>
      <p class="idle__count" aria-live="polite">Sua sessão vai encerrar em <strong>{{ countdown() }}</strong></p>
      <p class="idle__why">Por segurança, o PRMake encerra a sessão depois de {{ minutesText() }} sem uso.</p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="data.onExit()">Sair agora</button>
      <button mat-flat-button color="primary" type="button" (click)="data.onContinue()">Continuar conectado</button>
    </mat-dialog-actions>
  `,
  styles: `
    .idle__title { display: flex; align-items: center; gap: 8px; }
    .idle__count { font-size: 1.05rem; margin: 0 0 8px; }
    .idle__count strong { font-variant-numeric: tabular-nums; }
    .idle__why { margin: 0; opacity: .8; }
  `,
})
export class IdleWarningDialogComponent {
  readonly data = inject<IdleWarningDialogData>(MAT_DIALOG_DATA);

  readonly countdown = computed(() => formatCountdown(this.data.remainingSeconds()));

  minutesText(): string {
    const m = this.data.idleMinutes();
    return m === 1 ? '1 minuto' : `${m} minutos`;
  }
}

/** 59 → "0:59"; 125 → "2:05". */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
