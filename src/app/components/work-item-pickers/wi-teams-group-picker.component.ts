import { Component, ViewEncapsulation, computed, inject, input, model, output } from '@angular/core';
import { PmComboComponent } from '../pm-combo/pm-combo.component';
import { PmComboOption } from '../pm-combo/pm-combo.logic';
import { TeamsGroupsService } from '../../services/teams-groups.service';
import { groupOptions, isAvailableGroup } from '../../services/teams-groups.logic';
import { PICKER_STYLES } from './picker.styles';

/**
 * 0122: grupo do Teams da sub-tarefa de mensagem — combobox com autocomplete só dos grupos disponíveis (ativos e com a
 * URL do Workflow). O valor é o id do grupo em texto; `pickedName` devolve o nome (gravado em `groupName`). Um grupo
 * gravado que ficou indisponível aparece marcado, com aviso.
 */
@Component({
  selector: 'app-wi-teams-group-picker',
  standalone: true,
  imports: [PmComboComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="wip">
      <app-pm-combo [options]="options()" [value]="value() || null" (valueChange)="value.set($event ?? '')" (picked)="onPicked($event)"
                    [placeholder]="placeholder() || 'Escolha o grupo'" [ariaLabel]="label()" icon="forum" [loading]="loading()"
                    [disabled]="disabled()" [warn]="unavailable()" noOptionsText="Nenhum grupo pronto — cadastre em Grupos do Teams" />
      @if (unavailable()) {
        <span class="wip__hint wip__hint--warn">Este grupo não está disponível (inativo ou sem a URL do Workflow) — escolha outro.</span>
      }
    </div>
  `,
  styles: [PICKER_STYLES]
})
export class WiTeamsGroupPickerComponent {
  private api = inject(TeamsGroupsService);

  readonly value = model<string>('');
  readonly label = input<string>('Grupo do Teams');
  readonly placeholder = input<string | null>(null);
  readonly disabled = input(false);
  /** Nome do grupo escolhido (vazio ao limpar). */
  readonly pickedName = output<string>();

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

  onPicked(o: PmComboOption | null): void {
    this.pickedName.emit(o?.label ?? '');
  }
}
