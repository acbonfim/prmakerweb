import { Component, computed, inject, input, model, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PmComboComponent } from '../../../../components/pm-combo/pm-combo.component';
import { TeamsGroupsService } from '../../../../services/teams-groups.service';
import { groupOptions, isAvailableGroup } from '../../../../services/teams-groups.logic';
import { SettingField } from '../plugin-settings.model';

/**
 * 0122: editor `teams-group` — combobox com autocomplete só dos grupos do Teams disponíveis (ativos e com a URL do
 * Workflow); o valor gravado é o id do grupo em texto e "Nenhum" grava vazio. Um grupo gravado que deixou de estar
 * disponível aparece marcado, com aviso.
 */
@Component({
  selector: 'app-setting-teams-group-editor',
  standalone: true,
  imports: [MatIconModule, PmComboComponent],
  styleUrls: ['./simple-editors.css'],
  template: `
    <div class="sx">
      <app-pm-combo class="sx__select" [options]="options()" [value]="value() || null" (valueChange)="value.set($event ?? '')"
                    [allowEmpty]="true" emptyLabel="Nenhum" placeholder="Nenhum" icon="forum" [disabled]="disabled()"
                    [loading]="loading()" noOptionsText="Nenhum grupo pronto — cadastre em Grupos do Teams" [ariaLabel]="field().label" />
      @if (unavailable()) {
        <span class="sx__msg sx__msg--warn"><mat-icon>warning_amber</mat-icon>
          O grupo gravado não está disponível (inativo ou sem a URL do Workflow) — nada é enviado até escolher outro.</span>
      }
    </div>
  `,
})
export class SettingTeamsGroupEditorComponent {
  private api = inject(TeamsGroupsService);

  readonly field = input.required<SettingField>();
  readonly value = model.required<string>();
  readonly invalid = output<string | null>();
  readonly disabled = input(false);

  readonly loading = computed(() => this.api.available() === null);
  readonly options = computed(() => groupOptions(this.api.available(), {
    current: this.value(),
    currentName: this.api.all()?.find((g) => `${g.id}` === `${this.value()}`)?.name ?? null
  }));
  readonly unavailable = computed(() => !!this.value() && this.api.available() !== null && !isAvailableGroup(this.api.available(), this.value()));

  constructor() {
    void this.api.loadAvailable();
    void this.api.loadAll();
  }
}
