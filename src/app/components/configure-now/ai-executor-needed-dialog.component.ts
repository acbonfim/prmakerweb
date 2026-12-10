import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';

export interface AiExecutorNeededData {
  code: string;
  message: string;
}

/**
 * 0111: a ação de IA ia rodar pelo executor da pessoa e ele não está disponível (ou não respondeu a tempo). Nunca cai na
 * chave de outra pessoa: oferece ligar o executor (Meus executores), configurar uma chave de IA ou tentar de novo — e a
 * ação continua sozinha ("retry") depois.
 */
@Component({
  selector: 'app-ai-executor-needed-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  template: `
    <div class="an">
      <header class="an__head">
        <mat-icon class="an__icon">{{ timeout ? 'hourglass_bottom' : 'power_off' }}</mat-icon>
        <span class="an__title">{{ timeout ? 'O executor não respondeu a tempo' : 'IA pelo executor indisponível' }}</span>
      </header>
      <p class="an__msg">{{ data.message }}</p>
      <p class="an__hint">Sem chave de API, as ações de IA rodam pelo <b>Claude Code da sua máquina</b> (o executor do PRMake) — nunca na chave
        de outra pessoa. Ligue o executor ou configure uma chave sua; depois, a ação continua.</p>
      @if (saved()) { <p class="an__ok"><mat-icon>check_circle</mat-icon>Chave salva — continuando…</p> }
      <div class="an__actions">
        <button mat-button (click)="ref.close()">Fechar</button>
        <span class="an__spacer"></span>
        <button mat-stroked-button (click)="openExecutors()"><mat-icon>dns</mat-icon>Meus executores</button>
        <button mat-stroked-button (click)="configureKey()"><mat-icon>key</mat-icon>Configurar uma chave</button>
        <button mat-flat-button color="primary" (click)="ref.close('retry')"><mat-icon>refresh</mat-icon>Tentar de novo</button>
      </div>
    </div>
  `,
  styles: [`
    .an { padding: 16px 18px 12px; display: flex; flex-direction: column; gap: 8px; }
    .an__head { display: flex; align-items: center; gap: 10px; }
    .an__icon { color: var(--lt-d29922, #d29922); }
    .an__title { font-weight: 600; font-size: 15px; }
    .an__msg { margin: 0; font-size: 13px; line-height: 1.5; }
    .an__hint { margin: 0; font-size: 12.5px; opacity: .75; line-height: 1.5; }
    .an__ok { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--lt-3fb950, #3fb950); font-size: 12.5px; }
    .an__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
    .an__spacer { flex: 1; }
  `]
})
export class AiExecutorNeededDialogComponent {
  readonly data = inject<AiExecutorNeededData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<AiExecutorNeededDialogComponent, 'retry' | undefined>);
  private readonly dialog = inject(MatDialog);
  readonly saved = signal(false);
  readonly timeout = this.data.code === 'AI_EXECUTOR_TIMEOUT';

  async openExecutors(): Promise<void> {
    const { ExecutorsDialogComponent } = await import('../executors-dialog/executors-dialog.component');
    this.dialog.open(ExecutorsDialogComponent, { width: '760px', maxWidth: '96vw', maxHeight: '92vh', panelClass: 'custom-dialog-container', autoFocus: false });
  }

  /** Abre a chave do provedor (com a escolha do provedor e da "IA da tela") e, salva, repete a ação. */
  async configureKey(): Promise<void> {
    const { MyIntegrationsDialogComponent } = await import('../my-integrations-dialog/my-integrations-dialog.component');
    const ref = this.dialog.open(MyIntegrationsDialogComponent, {
      width: '640px', maxWidth: '94vw', maxHeight: '90vh', panelClass: 'custom-dialog-container',
      data: { focus: 'Claude Plugin', only: ['AI Configurations', 'Claude Plugin', 'Gemini Plugin', 'OpenAI Plugin'], reason: 'gerar o texto com IA', closeWhenConfigured: true, executorAlternative: true }
    });
    if ((await firstValueFrom(ref.afterClosed())) === 'configured') {
      this.saved.set(true);
      setTimeout(() => this.ref.close('retry'), 400);
    }
  }
}
