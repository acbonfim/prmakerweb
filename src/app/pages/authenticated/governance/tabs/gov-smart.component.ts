import { Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { GovernanceStore, SMART_VIEWS, SmartView } from '../governance.store';
import { GovSmartActionsComponent } from './gov-smart-actions.component';
import { GovSmartToolsComponent } from './gov-smart-tools.component';
import { GovSmartHistoryComponent } from './gov-smart-history.component';
import { GovSmartFlowsComponent } from './gov-smart-flows.component';

/**
 * 0112: aba Ações inteligentes — tudo que o PRMake gera com IA ou pelas skills, com os pontos de configuração de cada
 * ação no mesmo lugar (prompt, seção de skill, orientação, ferramenta). Vistas (`?vista=`): ações, ferramentas do
 * especialista (uma a uma, e os tipos de sub-tarefa), fluxos conhecidos (0113) e o histórico das mudanças.
 */
@Component({
  selector: 'app-gov-smart',
  standalone: true,
  imports: [MatIconModule, GovSmartActionsComponent, GovSmartToolsComponent, GovSmartHistoryComponent, GovSmartFlowsComponent],
  template: `
    <div class="smart-nav">
      <div class="seg" role="tablist" aria-label="Vistas das ações inteligentes">
        @for (v of views; track v.key) {
          <button type="button" role="tab" class="seg__item" [class.on]="store.smartView() === v.key" [attr.aria-selected]="store.smartView() === v.key"
                  (click)="setView(v.key)"><mat-icon>{{ v.icon }}</mat-icon>{{ v.label }}</button>
        }
      </div>
      <span class="muted">Mudou aqui, vale na hora para todos — sem deploy. Tudo fica no histórico e volta ao padrão quando quiser.</span>
    </div>
    @switch (store.smartView()) {
      @case ('ferramentas') { <app-gov-smart-tools></app-gov-smart-tools> }
      @case ('fluxos') { <app-gov-smart-flows></app-gov-smart-flows> }
      @case ('historico') { <app-gov-smart-history></app-gov-smart-history> }
      @default { <app-gov-smart-actions></app-gov-smart-actions> }
    }
  `,
  styleUrls: ['../governance-shared.css'],
  styles: [`
    .smart-nav { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .seg__item { display: inline-flex; align-items: center; gap: 6px; }
    .seg__item mat-icon { font-size: 17px; width: 17px; height: 17px; }
  `],
})
export class GovSmartComponent {
  readonly store = inject(GovernanceStore);
  readonly views = SMART_VIEWS;

  setView(v: SmartView): void {
    if (v === this.store.smartView()) return;
    this.store.selectMany({ vista: v === 'acoes' ? null : v, ferramenta: null, fluxo: null });
  }
}
