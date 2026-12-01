import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RoleService } from '../../../../services/role.service';
import { FlowsGovernanceService } from '../../../../services/governance/flows-governance.service';
import { FlowDefinition, FlowDetail, FlowStage, FlowType, FlowView } from '../../../../services/governance/flows-governance.model';
import {
  FLOW_EXECUTORS, FLOW_KINDS, FLOW_TYPES, addSignal, askSpecialistText, blankStage, cleanFlow, executorLook, filterFlows, flowBadge, flowDirty,
  flowTypeLabel, groupFlows, moveStage, shortWhen, stageIcon, toDraft, validateFlowDraft,
} from '../../../../services/governance/flows-governance.logic';
import { govApiError, isConflict } from '../../../../services/governance/skills-governance.logic';
import { GovernanceStore } from '../governance.store';

/**
 * 0113: vista "Fluxos" das Ações inteligentes — os fluxos conhecidos de Bug, US e RCA que o plano segue (etapas, quem faz,
 * o que destrava cada uma, estado no DevOps), os desvios conhecidos (o que fazer quando sai do normal) e o fechamento.
 * Admin edita aqui ou pede ao Especialista do PRMake; vale na hora para todos (as skills leem o fluxo vigente), com histórico.
 */
@Component({
  selector: 'app-gov-smart-flows',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  templateUrl: './gov-smart-flows.component.html',
  styleUrls: ['../governance-shared.css', './gov-skills.css', './gov-smart-flows.component.css', './gov-smart-flows-editor.css'],
})
export class GovSmartFlowsComponent {
  readonly store = inject(GovernanceStore);
  private readonly api = inject(FlowsGovernanceService);
  readonly isAdmin = inject(RoleService).isAdmin;

  readonly types = FLOW_TYPES;
  readonly kinds = FLOW_KINDS;
  readonly executors = FLOW_EXECUTORS;
  readonly typeLabel = flowTypeLabel;
  readonly icon = stageIcon;
  readonly who = executorLook;
  readonly badge = flowBadge;
  readonly short = shortWhen;

  // ── lista ──
  readonly flows = signal<FlowView[] | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly typeFilter = signal<FlowType | null>(null);
  readonly groups = computed(() => groupFlows(filterFlows(this.flows() ?? [], this.search(), this.typeFilter())));
  readonly count = computed(() => this.groups().reduce((n, g) => n + g.flows.length, 0));

  // ── aberto ──
  readonly detail = signal<FlowDetail | null>(null);
  readonly detailLoading = signal(false);
  readonly detailError = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly showHistory = signal(false);

  // ── editor ──
  readonly draft = signal<FlowDefinition | null>(null);
  readonly reason = signal('');
  readonly newSignal = signal('');
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly draftError = computed(() => { const d = this.draft(); return d ? validateFlowDraft(d) : null; });
  readonly dirty = computed(() => flowDirty(this.draft(), this.detail()));

  constructor() {
    this.load();
    effect(() => {
      const key = this.store.selectedFlow();
      untracked(() => this.open(key));
    });
  }

  load(): void {
    this.loading.set(true);
    this.api.list().subscribe({
      next: (r) => { this.flows.set(r?.flows ?? []); this.error.set(null); this.loading.set(false); },
      error: (e) => { this.error.set(govApiError(e, 'Não foi possível ler os fluxos.')); this.loading.set(false); if (!this.flows()) this.flows.set([]); },
    });
  }

  private open(key: string | null): void {
    this.draft.set(null);
    this.saveError.set(null);
    this.detailError.set(null);
    this.showHistory.set(false);
    if (!key) { this.detail.set(null); return; }
    if (this.detail()?.key !== key) this.detail.set(null);
    this.detailLoading.set(true);
    this.api.get(key).subscribe({
      next: (d) => { this.detail.set(d); this.detailLoading.set(false); },
      error: (e) => { this.detailError.set(govApiError(e, 'Não foi possível ler o fluxo.')); this.detailLoading.set(false); },
    });
  }

  select(key: string): void {
    this.message.set(null);
    this.reason.set('');
    if (key === this.store.selectedFlow()) return;
    this.store.select('fluxo', key);
  }

  close(): void {
    this.store.select('fluxo', null);
  }

  isOpen(key: string): boolean {
    return this.store.selectedFlow() === key;
  }

  setType(t: FlowType | null): void {
    this.typeFilter.set(this.typeFilter() === t ? null : t);
  }

  ask(f: FlowDefinition): void {
    this.store.askPrmake(askSpecialistText(f));
  }

  // ── editor ──

  edit(): void {
    const d = this.detail();
    if (!d) return;
    this.message.set(null);
    this.saveError.set(null);
    this.reason.set('');
    this.draft.set(toDraft(d));
  }

  cancelEdit(): void {
    this.draft.set(null);
    this.saveError.set(null);
  }

  patch(p: Partial<FlowDefinition>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, ...p });
  }

  patchStage(i: number, p: Partial<FlowStage>): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({ ...d, stages: d.stages.map((s, j) => (j === i ? { ...s, ...p } : s)) });
  }

  addStage(): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, stages: [...d.stages, blankStage()] });
  }

  removeStage(i: number): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, stages: d.stages.filter((_, j) => j !== i) });
  }

  moveStage(i: number, delta: -1 | 1): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, stages: moveStage(d.stages, i, delta) });
  }

  addDetour(): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, detours: [...d.detours, { when: '', then: '' }] });
  }

  patchDetour(i: number, p: Partial<{ when: string; then: string }>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, detours: d.detours.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  }

  removeDetour(i: number): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, detours: d.detours.filter((_, j) => j !== i) });
  }

  addSignal(): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({ ...d, signals: addSignal(d.signals, this.newSignal()) });
    this.newSignal.set('');
  }

  removeSignal(i: number): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, signals: d.signals.filter((_, j) => j !== i) });
  }

  save(): void {
    const d = this.draft();
    const cur = this.detail();
    if (!d || !cur || this.saving() || this.draftError()) return;
    const reason = this.reason().trim();
    if (!reason) { this.saveError.set('Diga o motivo (fica no histórico).'); return; }
    this.saving.set(true);
    this.saveError.set(null);
    this.api.save(cur.key, { flow: cleanFlow(d), reason, expectedRevision: cur.revision ?? null }).subscribe({
      next: () => this.done('Gravado — vale na hora: as skills e o especialista já seguem o fluxo novo.'),
      error: (e) => this.failed(e),
    });
  }

  reset(): void {
    const cur = this.detail();
    if (!cur || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.api.reset(cur.key, this.reason().trim() || 'Voltou ao padrão pela tela.').subscribe({
      next: () => this.done(cur.source === 'custom' ? 'Fluxo desligado.' : 'Voltou ao padrão do PRMake.'),
      error: (e) => this.failed(e),
    });
  }

  restore(revision: number): void {
    const cur = this.detail();
    if (!cur || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.api.restore(cur.key, revision, this.reason().trim() || `Voltou à revisão ${revision} pela tela.`).subscribe({
      next: () => this.done(`Voltou à revisão ${revision}.`),
      error: (e) => this.failed(e),
    });
  }

  private done(text: string): void {
    this.saving.set(false);
    this.reason.set('');
    this.draft.set(null);
    this.message.set(text);
    this.load();
    this.open(this.store.selectedFlow());
  }

  private failed(e: unknown): void {
    this.saving.set(false);
    if (isConflict(e)) {
      this.saveError.set(`${govApiError(e, 'Outra pessoa mudou este fluxo.')} Recarreguei: confira e grave de novo.`);
      const key = this.store.selectedFlow();
      if (key) this.api.get(key).subscribe({ next: (d) => this.detail.set(d), error: () => undefined });
      this.load();
      return;
    }
    this.saveError.set(govApiError(e, 'Não foi possível gravar.'));
  }
}
