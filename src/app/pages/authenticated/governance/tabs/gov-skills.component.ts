import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PlanMarkdownPipe } from '../../../../components/execution-plan/plan-markdown.pipe';
import { SkillsGovernanceService } from '../../../../services/governance/skills-governance.service';
import { SkillDetail, SkillOverride, SkillOverrideMode } from '../../../../services/governance/skills-governance.model';
import {
  MODE_LABEL, MODE_SHORT, ORIGIN_LABEL, OutlineRow, OverrideDraft, PreviewRow, buildOutline, cleanHeading, filterSkills, govApiError, isConflict,
  orientationDraft, overridesOfSection, previewRows, sameHeading, sectionBody, sectionDraft, sectionMarkdown, sectionOverride, validateDraft,
} from '../../../../services/governance/skills-governance.logic';
import { formatDateTime } from '../../../../services/usage/usage.model';
import { GovernanceStore } from '../governance.store';

/** Pedido de motivo antes de desligar um ajuste ou voltar a uma revisão. */
interface PendingAction {
  kind: 'disable' | 'restore';
  id: number;
  revision?: number;
}

/**
 * 0112: aba Skills da Governança — cada skill na versão vigente (a do deploy + os ajustes da governança, que todo mundo
 * instala), o texto de cada `.md` por seção (principais regras primeiro) e os ajustes sem deploy: substituir ou
 * acrescentar numa seção, orientação nova no fim, com prévia, histórico, voltar revisão e desligar.
 */
@Component({
  selector: 'app-gov-skills',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule, PlanMarkdownPipe],
  templateUrl: './gov-skills.component.html',
  styleUrls: ['../governance-shared.css', './gov-skills.css'],
})
export class GovSkillsComponent {
  readonly store = inject(GovernanceStore);
  private readonly api = inject(SkillsGovernanceService);

  readonly modeLabel = MODE_LABEL;
  readonly modeShort = MODE_SHORT;
  readonly when = formatDateTime;
  readonly sectionModes: SkillOverrideMode[] = ['replace', 'append'];

  // ── lista ──
  readonly search = signal('');
  readonly visible = computed(() => filterSkills(this.store.skillList() ?? [], this.search()));
  readonly loadingList = computed(() => this.store.skillList() === null);

  // ── detalhe ──
  readonly detail = signal<SkillDetail | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly outline = computed(() => buildOutline(this.detail()?.sections ?? []));
  /** Seção aberta (pelo título, para sobreviver ao recarregar). */
  readonly sectionHeading = signal<string | null>(null);
  readonly section = computed<OutlineRow | null>(() => {
    const o = this.outline();
    const h = this.sectionHeading();
    return (h ? o.rows.find((r) => r.heading === h) ?? o.rows.find((r) => sameHeading(r.heading, h)) : null) ?? o.main[0] ?? o.rows[0] ?? null;
  });
  readonly sectionText = computed(() => {
    const d = this.detail();
    return d ? sectionMarkdown(d.effective, d.sections, this.section()) : '';
  });
  readonly activeOverrides = computed(() => (this.detail()?.overrides ?? []).filter((o) => o.status === 'active'));
  readonly sectionOverrides = computed(() => overridesOfSection(this.activeOverrides(), this.section()?.heading));
  readonly missingIds = computed(() => new Set(this.detail()?.missing ?? []));

  // ── histórico e ações nos ajustes ──
  readonly historyOpen = signal<number | null>(null);
  readonly pending = signal<PendingAction | null>(null);
  readonly reason = signal('');
  readonly acting = signal(false);

  // ── editor ──
  readonly draft = signal<OverrideDraft | null>(null);
  readonly draftError = signal<string | null>(null);
  readonly validation = computed(() => validateDraft(this.draft()));
  readonly preview = signal<PreviewRow[] | null>(null);
  readonly previewing = signal(false);
  readonly saving = signal(false);

  constructor() {
    this.store.ensureSkillList();
    effect(() => {
      const skill = this.store.selectedSkill();
      const file = this.store.selectedSkillFile();
      untracked(() => {
        this.draft.set(null);
        this.preview.set(null);
        this.pending.set(null);
        this.historyOpen.set(null);
        this.sectionHeading.set(null);
        if (skill) this.load(skill, file);
        else this.detail.set(null);
      });
    });
    // Sem skill escolhida: abre a primeira da lista.
    effect(() => {
      const list = this.visible();
      if (!this.store.selectedSkill() && list.length && this.store.tab() === 'skills') untracked(() => this.open(list[0].name));
    });
  }

  load(skill: string, file: string | null): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.skill(skill, file).subscribe({
      next: (d) => { this.detail.set(d); this.loading.set(false); },
      error: (e) => { this.detail.set(null); this.error.set(govApiError(e, 'Não foi possível ler a skill.')); this.loading.set(false); },
    });
  }

  reload(): void {
    const s = this.store.selectedSkill();
    if (s) this.load(s, this.store.selectedSkillFile());
    this.store.ensureSkillList(true);
  }

  open(name: string): void {
    if (name === this.store.selectedSkill()) return;
    this.notice.set(null);
    this.store.selectMany({ skill: name, arquivo: null });
  }

  setFile(file: string): void {
    this.store.select('arquivo', file === 'SKILL.md' ? null : file);
  }

  pickSection(row: OutlineRow): void {
    this.sectionHeading.set(row.heading);
  }

  hasOverride(row: OutlineRow): boolean {
    return overridesOfSection(this.activeOverrides(), row.heading).length > 0;
  }

  origin(o: { origin: string }): string {
    return ORIGIN_LABEL[o.origin] ?? o.origin;
  }

  heading(h: string): string {
    return cleanHeading(h);
  }

  // ── ajustes: histórico, desligar, voltar revisão ──

  toggleHistory(o: SkillOverride): void {
    this.historyOpen.set(this.historyOpen() === o.id ? null : o.id);
  }

  ask(kind: PendingAction['kind'], id: number, revision?: number): void {
    this.reason.set('');
    this.pending.set({ kind, id, revision });
  }

  confirm(): void {
    const p = this.pending();
    const reason = this.reason().trim();
    if (!p || !reason || this.acting()) return;
    this.acting.set(true);
    const call = p.kind === 'disable' ? this.api.disable(p.id, reason) : this.api.restore(p.id, p.revision!, reason);
    call.subscribe({
      next: (o) => {
        this.acting.set(false);
        this.pending.set(null);
        this.notice.set(p.kind === 'disable' ? `${o.code} desligado — a skill volta ao texto do deploy nesse ponto.` : `${o.code} voltou à revisão ${p.revision} (agora revisão ${o.revision}).`);
        this.reload();
      },
      error: (e) => { this.acting.set(false); this.error.set(govApiError(e, 'Não foi possível gravar.')); },
    });
  }

  // ── editor ──

  adjustSection(): void {
    const d = this.detail();
    const s = this.section();
    if (!d || !s) return;
    this.openEditor(sectionDraft(d.skill, d.file, s.heading, sectionOverride(this.activeOverrides(), s.heading)));
  }

  editOverride(o: SkillOverride): void {
    const d = this.detail();
    if (!d) return;
    this.openEditor({ id: o.id, skills: o.skills, file: o.file, heading: o.heading, mode: o.mode, text: o.text, reason: '', expectedRevision: o.revision });
  }

  newOrientation(): void {
    const d = this.detail();
    if (d) this.openEditor(orientationDraft(d.skill, d.file));
  }

  private openEditor(d: OverrideDraft): void {
    this.pending.set(null);
    this.preview.set(null);
    this.draftError.set(null);
    this.draft.set(d);
  }

  patch(p: Partial<OverrideDraft>): void {
    const d = this.draft();
    if (!d) return;
    this.preview.set(null);
    this.draft.set({ ...d, ...p });
  }

  /** Substituir com o campo vazio: começa do texto atual da seção (a pessoa edita em cima). */
  setMode(mode: SkillOverrideMode): void {
    const d = this.draft();
    if (!d || d.mode === mode) return;
    const det = this.detail();
    const sec = det?.sections.find((s) => sameHeading(s.heading, d.heading));
    const text = mode === 'replace' && !d.text.trim() && det && sec ? sectionBody(det.effective, det.sections, sec) : d.text;
    this.patch({ mode, text });
  }

  toggleSkill(name: string): void {
    const d = this.draft();
    if (!d) return;
    this.patch({ skills: d.skills.includes(name) ? d.skills.filter((s) => s !== name) : [...d.skills, name] });
  }

  runPreview(): void {
    const d = this.draft();
    if (!d || this.previewing()) return;
    this.previewing.set(true);
    this.draftError.set(null);
    this.api.preview({ id: d.id, skills: d.skills, file: d.file, heading: d.heading.trim(), mode: d.mode, text: d.text }).subscribe({
      next: (r) => { this.preview.set(previewRows(r ?? [])); this.previewing.set(false); },
      error: (e) => { this.draftError.set(govApiError(e, 'Não foi possível montar a prévia.')); this.previewing.set(false); },
    });
  }

  save(): void {
    const d = this.draft();
    if (!d || this.validation() || this.saving()) return;
    this.saving.set(true);
    this.draftError.set(null);
    this.api.save({
      id: d.id, skills: d.skills, file: d.file, heading: d.heading.trim(), mode: d.mode, text: d.text, reason: d.reason.trim(),
      expectedRevision: d.expectedRevision,
    }).subscribe({
      next: (r) => {
        this.saving.set(false);
        this.draft.set(null);
        this.preview.set(null);
        this.notice.set(`Gravado: ${r.override.code} (revisão ${r.override.revision})${r.version ? ` — versão vigente ${r.version}` : ''}. ` +
          'O SessionStart e o executor instalam a nova versão; as sessões abertas leem nas regras.');
        if (d.mode !== 'add') this.sectionHeading.set(r.override.heading);
        this.reload();
      },
      error: (e) => {
        this.saving.set(false);
        if (isConflict(e)) {
          const current = (e?.error as { current?: SkillOverride } | null)?.current;
          this.draftError.set(`${govApiError(e, 'Outra pessoa mudou este ajuste.')} Recarreguei: confira o texto atual e grave de novo.`);
          if (current) this.patch({ id: current.id, expectedRevision: current.revision });
          this.reload();
        } else {
          this.draftError.set(govApiError(e, 'Não foi possível gravar o ajuste.'));
        }
      },
    });
  }
}
