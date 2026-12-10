import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { FlowsGovernanceService } from '../../services/governance/flows-governance.service';
import { FlowView } from '../../services/governance/flows-governance.model';
import { executorLook, stageIcon } from '../../services/governance/flows-governance.logic';
import { WorkTask } from './work-item.model';
import { FlowStageView, flowProgress, flowStateLabel } from './work-item-flow.logic';

/** Fluxos vigentes, lidos uma vez por sessão da página (a Governança muda pouco; recarregar a página relê). */
let cache: Promise<FlowView[]> | null = null;

/**
 * 0113: "onde estou no fluxo" — o fluxo conhecido que o plano do item segue (Governança → Fluxos), com cada etapa feita,
 * a atual e as que faltam. O nome leva ao fluxo na Governança (desvios conhecidos, quem faz o quê).
 */
@Component({
  selector: 'app-work-item-flow',
  standalone: true,
  imports: [RouterLink, MatIconModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (flow(); as f) {
      <div class="wif" role="group" [attr.aria-label]="'Fluxo ' + f.title">
        <a class="wif__name" [routerLink]="['/auth/governance']" [queryParams]="{ aba: 'acoes', vista: 'fluxos', fluxo: f.key }"
           matTooltip="Fluxo conhecido que este plano segue — abre na Governança com os desvios conhecidos">
          <mat-icon>account_tree</mat-icon><span>{{ f.title }}</span>
        </a>
        <ol class="wif__stages">
          @for (s of progress().stages; track s.stage.key; let last = $last) {
            <li class="wif__st wif__st--{{ s.state }}" [class.wif__st--opt]="s.stage.optional"
                [style.--wif-c]="color(s)" [matTooltip]="tip(s)">
              <mat-icon class="wif__ico">{{ s.state === 'done' ? 'check_circle' : icon(s) }}</mat-icon>
              <span class="wif__lbl">{{ s.stage.title }}</span>
            </li>
            @if (!last) { <li class="wif__sep" aria-hidden="true">›</li> }
          }
        </ol>
        @if (progress().outside.length) {
          <span class="wif__out" [matTooltip]="outsideTip()">
            <mat-icon>alt_route</mat-icon>{{ progress().outside.length }} fora do fluxo
          </span>
        }
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .wif { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0 0 8px; font-size: 12px; }
    .wif__name { display: inline-flex; align-items: center; gap: 4px; color: var(--cc-text-2, inherit); text-decoration: none; font-weight: 600; }
    .wif__name:hover { text-decoration: underline; }
    .wif__name mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .wif__stages { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px; list-style: none; margin: 0; padding: 0; min-width: 0; }
    .wif__st { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 10px; border: 1px solid transparent;
               color: var(--cc-text-2, inherit); max-width: 220px; }
    .wif__lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wif__ico { font-size: 14px; width: 14px; height: 14px; flex: none; }
    .wif__st--done { opacity: .75; }
    .wif__st--done .wif__ico { color: var(--lt-2e7d32, #2e7d32); }
    .wif__st--current { border-color: var(--wif-c); color: var(--wif-c); font-weight: 600;
                        background: color-mix(in srgb, var(--wif-c) 12%, transparent); }
    .wif__st--absent { opacity: .45; text-decoration: line-through; }
    .wif__st--opt.wif__st--absent { text-decoration: none; }
    .wif__sep { color: var(--cc-text-2, inherit); opacity: .5; }
    .wif__out { display: inline-flex; align-items: center; gap: 3px; color: var(--cc-text-2, inherit); }
    .wif__out mat-icon { font-size: 14px; width: 14px; height: 14px; }
    @media (max-width: 560px) { .wif__st:not(.wif__st--current) .wif__lbl { display: none; } }
  `],
})
export class WorkItemFlowComponent {
  private readonly api = inject(FlowsGovernanceService);

  readonly flowKey = input<string | null | undefined>(null);
  readonly tasks = input<readonly WorkTask[]>([]);

  private readonly flows = signal<FlowView[]>([]);
  readonly flow = computed(() => {
    const key = this.flowKey();
    return key ? this.flows().find((f) => f.key === key) ?? null : null;
  });
  readonly progress = computed(() => flowProgress(this.flow() ?? { stages: [] }, this.tasks()));

  constructor() {
    cache ??= new Promise<FlowView[]>((resolve) =>
      this.api.list().subscribe({ next: (r) => resolve(r?.flows ?? []), error: () => { cache = null; resolve([]); } }));
    void cache.then((list) => this.flows.set(list));
  }

  icon(s: FlowStageView): string {
    return stageIcon(s.stage.kind);
  }

  color(s: FlowStageView): string {
    return executorLook(s.stage.executor).color;
  }

  tip(s: FlowStageView): string {
    const who = executorLook(s.stage.executor).label;
    const nums = s.tasks.map((t) => `#${t.number}`).join(', ');
    return `${s.stage.title} — ${flowStateLabel(s.state)} · ${who}` +
      (s.stage.unblock ? `\nSai quando: ${s.stage.unblock}` : '') + (nums ? `\nSub-tarefas: ${nums}` : '');
  }

  outsideTip(): string {
    return 'Etapas do plano que não estão no fluxo: ' +
      this.progress().outside.map((t) => `#${t.number} ${t.title}`).join('; ');
  }
}
