import { Component, OnInit, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PasskeyItem, PasskeyService } from '../../services/passkey/passkey.service';
import { GlobalService } from '../../services/global.service';

/** Meu perfil → Biometria: aparelhos com a biometria ativa (listar, renomear, remover, ativar neste). */
@Component({
  selector: 'app-passkey-devices',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, MatIconModule, MatInputModule, MatFormFieldModule, MatProgressSpinnerModule, MatTooltipModule],
  template: `
    <div class="pkd">
      <p class="pkd__hint">
        Entre no PRMake com {{ label }} (ou o recurso do aparelho), sem digitar a senha. A biometria não sai do aparelho.
      </p>

      @if (loading()) {
        <div class="pkd__loading"><mat-spinner diameter="22"></mat-spinner></div>
      } @else {
        @if (items().length === 0) {
          <p class="pkd__empty">Nenhum aparelho com a biometria ativa.</p>
        }
        <ul class="pkd__list">
          @for (p of items(); track p.id) {
            <li class="pkd__item">
              <mat-icon class="pkd__dev">{{ icon(p.name) }}</mat-icon>
              @if (editing() === p.id) {
                <mat-form-field appearance="outline" class="pkd__name-field" subscriptSizing="dynamic">
                  <input matInput [ngModel]="draft()" (ngModelChange)="draft.set($event)" maxlength="64"
                         (keydown.enter)="saveName(p)" (keydown.escape)="editing.set(null)" aria-label="Nome do aparelho">
                </mat-form-field>
                <button mat-icon-button (click)="saveName(p)" aria-label="Salvar nome"><mat-icon>check</mat-icon></button>
              } @else {
                <div class="pkd__info">
                  <strong>{{ p.name }} @if (isThisDevice(p.id)) { <span class="pkd__this">este aparelho</span> }</strong>
                  <span>
                    Ativada em {{ p.createdAt | date: 'dd/MM/yyyy' }}
                    · @if (p.lastUsedAt) { último uso {{ p.lastUsedAt | date: 'dd/MM/yyyy HH:mm' }} } @else { ainda não usada }
                  </span>
                </div>
                <button mat-icon-button (click)="startEdit(p)" matTooltip="Renomear" aria-label="Renomear"><mat-icon>edit</mat-icon></button>
                <button mat-icon-button (click)="remove(p)" matTooltip="Remover" aria-label="Remover" [disabled]="busy()">
                  <mat-icon>delete</mat-icon>
                </button>
              }
            </li>
          }
        </ul>
      }

      @if (supported()) {
        <button mat-raised-button color="primary" class="pkd__add" [disabled]="busy()" (click)="enableHere()">
          <span class="pkd__add-in">
            @if (busy()) { <mat-spinner diameter="18"></mat-spinner> } @else { <mat-icon>fingerprint</mat-icon> <span>Ativar {{ label }} neste aparelho</span> }
          </span>
        </button>
      } @else {
        <p class="pkd__empty">Este aparelho ou navegador não tem biometria disponível.</p>
      }
    </div>
  `,
  styles: [`
    .pkd { display: flex; flex-direction: column; gap: 10px; padding: 18px 4px 4px; }
    .pkd__hint { font-size: 13px; opacity: .72; margin: 0; }
    .pkd__loading { display: flex; justify-content: center; padding: 12px; }
    .pkd__empty { font-size: 13px; opacity: .7; margin: 4px 0; text-align: center; }
    .pkd__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .pkd__item { display: flex; align-items: center; gap: 8px; padding: 8px 6px 8px 10px; border-radius: 10px;
      border: 1px solid var(--mat-sys-outline-variant); }
    .pkd__dev { color: var(--mat-sys-primary); flex-shrink: 0; }
    .pkd__info { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .pkd__info strong { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pkd__info span { font-size: 12px; opacity: .7; }
    .pkd__this { font-size: 11px; font-weight: 500; padding: 1px 6px; border-radius: 8px; margin-left: 4px;
      background: var(--mat-sys-primary-container); color: var(--mat-sys-on-primary-container); }
    .pkd__name-field { flex: 1; }
    .pkd__add { margin-top: 6px; }
    .pkd__add-in { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
  `],
})
export class PasskeyDevicesComponent implements OnInit {
  readonly userName = input.required<string>();

  private readonly passkeys = inject(PasskeyService);
  private readonly global = inject(GlobalService);

  readonly label = this.passkeys.label;
  readonly items = signal<PasskeyItem[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly supported = signal(false);
  readonly editing = signal<string | null>(null);
  readonly draft = signal('');

  async ngOnInit(): Promise<void> {
    this.supported.set(await this.passkeys.isSupported());
    await this.reload();
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await this.passkeys.list());
    } catch {
      this.global.sendAlertError('Não consegui carregar os aparelhos com biometria.', 'OK');
    } finally {
      this.loading.set(false);
    }
  }

  isThisDevice(id: string): boolean {
    return this.passkeys.isThisDevice(id);
  }

  icon(name: string): string {
    return /iPhone|Android/i.test(name) ? 'smartphone' : /iPad/i.test(name) ? 'tablet_mac' : 'laptop_mac';
  }

  async enableHere(): Promise<void> {
    this.busy.set(true);
    const r = await this.passkeys.register(this.userName());
    this.busy.set(false);
    if (r.kind === 'ok') {
      this.global.sendAlert(`${this.label} ativado neste aparelho.`, 'OK');
      await this.reload();
    } else if (r.kind === 'already') {
      this.global.sendAlert('Este aparelho já tem a biometria ativa para a sua conta.', 'OK');
    } else if (r.kind === 'error') {
      this.global.sendAlertError(r.message, 'OK');
    }
  }

  startEdit(p: PasskeyItem): void {
    this.draft.set(p.name);
    this.editing.set(p.id);
  }

  async saveName(p: PasskeyItem): Promise<void> {
    const name = this.draft().trim();
    if (!name) return;
    try {
      const updated = await this.passkeys.rename(p.id, name);
      this.items.update(list => list.map(i => (i.id === p.id ? { ...i, name: updated.name } : i)));
      this.editing.set(null);
    } catch (e: any) {
      this.global.sendAlertError(e?.error?.message || 'Não consegui renomear.', 'OK');
    }
  }

  async remove(p: PasskeyItem): Promise<void> {
    this.busy.set(true);
    try {
      await this.passkeys.remove(p.id);
      this.items.update(list => list.filter(i => i.id !== p.id));
      this.global.sendAlert(`Biometria removida de "${p.name}".`, 'OK');
    } catch (e: any) {
      this.global.sendAlertError(e?.error?.message || 'Não consegui remover.', 'OK');
    } finally {
      this.busy.set(false);
    }
  }
}
