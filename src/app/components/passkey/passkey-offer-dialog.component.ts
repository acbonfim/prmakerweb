import { Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { PasskeyService } from '../../services/passkey/passkey.service';
import { GlobalService } from '../../services/global.service';

export interface PasskeyOfferData {
  userName: string;
}

/** Resultado da oferta: ativou, agora não, ou não perguntar mais neste aparelho. */
export type PasskeyOfferResult = 'enabled' | 'later' | 'never';

/**
 * Oferta depois do login com senha: "Entrar mais rápido neste aparelho?". Ativou → nas próximas vezes a tela de login
 * pede só a biometria.
 */
@Component({
  selector: 'app-passkey-offer-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    <div class="pko">
      <div class="pko__icon"><mat-icon>fingerprint</mat-icon></div>
      <h2 mat-dialog-title>Entrar mais rápido neste aparelho?</h2>
      <mat-dialog-content>
        <p>Use <strong>{{ label }}</strong> para entrar no PRMake. Na próxima vez, é só confirmar — sem digitar a senha.</p>
        <p class="pko__note">Sua digital ou seu rosto não saem do aparelho. A senha continua valendo.</p>
        @if (error()) { <p class="pko__error">{{ error() }}</p> }
      </mat-dialog-content>
      <mat-dialog-actions>
        <button mat-raised-button color="primary" class="pko__main" [disabled]="busy()" (click)="enable()">
          @if (busy()) { <mat-spinner diameter="18"></mat-spinner> } @else { <span>Ativar {{ label }}</span> }
        </button>
        <button mat-button [disabled]="busy()" (click)="close('later')">Agora não</button>
        <button mat-button class="pko__never" [disabled]="busy()" (click)="never()">Não perguntar neste aparelho</button>
      </mat-dialog-actions>
    </div>
  `,
  styles: [`
    :host { color: var(--mat-sys-on-surface); }
    .pko { text-align: center; max-width: 400px; }
    .pko__icon { display: flex; justify-content: center; margin-top: 20px; }
    .pko__icon mat-icon { font-size: 48px; width: 48px; height: 48px; color: var(--mat-sys-primary); }
    h2[mat-dialog-title] { text-align: center; }
    .pko__note { font-size: 13px; opacity: .72; }
    .pko__error { color: var(--mat-sys-error); font-size: 13px; }
    mat-dialog-actions { display: flex; flex-direction: column; align-items: stretch; gap: 6px; padding: 0 24px 20px; }
    mat-dialog-actions button { margin: 0 !important; }
    .pko__main { height: 44px; }
    .pko__main mat-spinner { margin: 0 auto; }
    .pko__never { font-size: 12px; opacity: .75; }
  `],
})
export class PasskeyOfferDialogComponent {
  private readonly ref = inject(MatDialogRef<PasskeyOfferDialogComponent, PasskeyOfferResult>);
  private readonly data = inject<PasskeyOfferData>(MAT_DIALOG_DATA);
  private readonly passkeys = inject(PasskeyService);
  private readonly global = inject(GlobalService);

  readonly label = this.passkeys.label;
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async enable(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    const r = await this.passkeys.register(this.data.userName);
    this.busy.set(false);
    if (r.kind === 'ok' || r.kind === 'already') {
      this.global.sendAlert(`${this.label} ativado. Na próxima vez é só confirmar.`, 'OK');
      this.close('enabled');
    } else if (r.kind === 'error') {
      this.error.set(r.message);
    }
    // cancelled: a pessoa fechou o pedido do sistema — a janela continua para tentar de novo ou dispensar.
  }

  never(): void {
    this.passkeys.setDeclined(this.data.userName, true);
    this.close('never');
  }

  close(result: PasskeyOfferResult): void {
    this.ref.close(result);
  }
}
