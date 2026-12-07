import { Component, ViewEncapsulation, computed, inject, input, model } from '@angular/core';
import { PmComboComponent } from '../pm-combo/pm-combo.component';
import { TeamsGroupsService } from '../../services/teams-groups.service';
import { NO_TEMPLATE_LABEL, templateOptions } from '../../services/teams-groups.logic';
import { PICKER_STYLES } from './picker.styles';

/**
 * 0122: modelo da mensagem no Teams — os modelos ativos que valem para o grupo escolhido (os ligados a ele primeiro) e
 * "Sem modelo" (título e texto livres). O valor é o id do modelo em texto (vazio = sem modelo).
 */
@Component({
  selector: 'app-wi-teams-template-picker',
  standalone: true,
  imports: [PmComboComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wip">
      <app-pm-combo [options]="options()" [value]="value() || null" (valueChange)="value.set($event ?? '')"
                    [allowEmpty]="true" [emptyLabel]="noTemplate" [placeholder]="placeholder() || noTemplate" [ariaLabel]="label()"
                    icon="article" [loading]="loading()" [disabled]="disabled()" />
    </div>
  `,
  styles: [PICKER_STYLES]
})
export class WiTeamsTemplatePickerComponent {
  private api = inject(TeamsGroupsService);

  readonly value = model<string>('');
  /** Grupo da sub-tarefa (id em texto) — filtra os modelos. */
  readonly group = input<string | null>(null);
  readonly label = input<string>('Modelo');
  readonly placeholder = input<string | null>(null);
  readonly disabled = input(false);

  readonly noTemplate = NO_TEMPLATE_LABEL;
  readonly loading = computed(() => this.api.templatesCache() === null);
  readonly options = computed(() => templateOptions(this.api.templatesCache(), { groupId: this.group(), current: this.value() }));

  constructor() {
    void this.api.loadTemplates();
  }
}
