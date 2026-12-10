import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TeamsGroupsService } from '../../../services/teams-groups.service';

/**
 * 0122: bloco da seção Teams das Configurações — explica o envio automático nos fluxos, leva aos Grupos do Teams e
 * avisa quando nenhum grupo está pronto (ativo e com a URL do Workflow).
 */
@Component({
  selector: 'app-teams-settings-info',
  standalone: true,
  imports: [RouterLink, MatButtonModule, MatIconModule],
  template: `
    <div class="tsi">
      <mat-icon class="tsi__ico">forum</mat-icon>
      <div class="tsi__main">
        <b>Envios automáticos nos fluxos</b>
        <span>Cada PR aberto pelo PRMake ganha a sub-tarefa "Pedir aprovação no Teams" para o grupo escolhido abaixo. O grupo de cada
          sub-tarefa pode ser trocado antes do envio. Os grupos e os modelos de mensagem ficam em Grupos do Teams.</span>
        @if (noGroup()) {
          <span class="tsi__warn"><mat-icon>warning_amber</mat-icon>Nenhum grupo está pronto ainda: cadastre um grupo e cole a URL do Workflow do Teams.</span>
        }
      </div>
      <a mat-stroked-button routerLink="/auth/teams-groups"><mat-icon>open_in_new</mat-icon>Grupos do Teams</a>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .tsi { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 10px 14px; padding: 10px 14px; border-radius: 10px; font-size: 13px;
      background: color-mix(in srgb, var(--lt-7f85f5, #7f85f5) 8%, transparent); border: 1px solid color-mix(in srgb, var(--lt-7f85f5, #7f85f5) 28%, transparent); }
    .tsi__ico { color: var(--lt-7f85f5, #7f85f5); flex: none; }
    .tsi__main { flex: 1 1 280px; min-width: 0; display: flex; flex-direction: column; gap: 4px; line-height: 1.45; }
    .tsi__main > span { color: var(--cc-text-2); }
    .tsi__warn { display: flex; align-items: center; gap: 6px; color: var(--lt-d29922, #d29922) !important; font-size: 12.5px; }
    .tsi__warn mat-icon { font-size: 16px; width: 16px; height: 16px; }
    a mat-icon { margin-right: 4px; }
  `]
})
export class TeamsSettingsInfoComponent {
  private api = inject(TeamsGroupsService);
  readonly noGroup = computed(() => this.api.available() !== null && this.api.available()!.length === 0);

  constructor() {
    void this.api.loadAvailable(true);
  }
}
