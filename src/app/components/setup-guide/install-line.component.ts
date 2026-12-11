import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { environment } from '../../../environments/environment';
import { GlobalService } from '../../services/global.service';
import { InstallOs, detectOs, installCommand, installWhere } from './machine-setup.logic';

/**
 * 0132: a linha de instalação — igual para todo mundo, sem chave nem código. Abas por sistema (a do navegador já vem
 * escolhida) e Copiar. A linha baixa o executor e abre o navegador para a pessoa clicar em Permitir.
 */
@Component({
  selector: 'app-install-line',
  standalone: true,
  imports: [MatIconModule, MatTooltipModule],
  template: `
    <div class="il">
      <nav class="ds-seg il__tabs" role="tablist" aria-label="Sistema da máquina">
        <button class="ds-seg__tab" role="tab" [class.on]="os() === 'mac'" (click)="os.set('mac')"><mat-icon>laptop_mac</mat-icon> macOS</button>
        <button class="ds-seg__tab" role="tab" [class.on]="os() === 'linux'" (click)="os.set('linux')"><mat-icon>terminal</mat-icon> Linux</button>
        <button class="ds-seg__tab" role="tab" [class.on]="os() === 'windows'" (click)="os.set('windows')"><mat-icon>desktop_windows</mat-icon> Windows</button>
      </nav>
      <div class="il__cmd">
        <code>{{ command() }}</code>
        <button class="ds-btn ds-btn--sm" (click)="copy()" [matTooltip]="copied() ? 'Copiado' : 'Copiar'">
          <mat-icon>{{ copied() ? 'check' : 'content_copy' }}</mat-icon> {{ copied() ? 'Copiado' : 'Copiar' }}
        </button>
      </div>
      <p class="il__hint">{{ where() }} Ele abre o navegador para você clicar em <b>Permitir</b>; o resto é aqui na tela.</p>
    </div>
  `,
  styles: [`
    .il { display: flex; flex-direction: column; gap: 8px; }
    .il__tabs { align-self: flex-start; }
    .il__cmd { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-radius: var(--ds-r-md);
      background: var(--ds-surface-2); border: 1px solid var(--ds-border); }
    .il__cmd code { flex: 1; min-width: 0; font-family: var(--ds-mono, 'JetBrains Mono', monospace); font-size: 12.5px; word-break: break-all;
      color: var(--ds-text-1); background: none; padding: 0; }
    .il__cmd mat-icon { font-size: 16px; width: 16px; height: 16px; vertical-align: -3px; }
    .il__hint { margin: 0; font-size: 12.5px; color: var(--ds-text-2); line-height: 1.5; }
  `],
})
export class InstallLineComponent {
  private readonly global = inject(GlobalService);
  readonly os = signal<InstallOs>(detectOs(typeof navigator !== 'undefined' ? navigator.userAgent : ''));
  readonly command = computed(() => installCommand(this.os(), environment.apiUrl));
  readonly where = computed(() => installWhere(this.os()));
  readonly copied = signal(false);

  copy(): void {
    this.global.copyToClipBoard(this.command());
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }
}
