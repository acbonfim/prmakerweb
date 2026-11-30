import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PlanMarkdownPipe } from '../../../../components/execution-plan/plan-markdown.pipe';
import { SkillsGovernanceService } from '../../../../services/governance/skills-governance.service';
import { SkillOverrideMode, SmartAction, SmartActionsCatalog, SmartPoint } from '../../../../services/governance/skills-governance.model';
import {
  MODE_LABEL, POINT_KIND_LABEL, PointDraft, cleanHeading, govApiError, groupActions, isConflict, pointDirty, pointDraft, pointResetBody,
  pointSaveBody, validatePointDraft,
} from '../../../../services/governance/skills-governance.logic';
import { formatDateTime } from '../../../../services/usage/usage.model';
import { GovernanceStore } from '../governance.store';

/** Mensagem por ponto (depois de gravar ou ao falhar). */
interface PointMessage {
  ok: boolean;
  text: string;
}

/**
 * 0112: vista "Ações" da aba Ações inteligentes — catálogo por grupo (onde roda, quantos pontos personalizados) e,
 * na ação aberta (`?acao=`), cada ponto de configuração com o editor do tipo dele: prompt das configurações (com
 * variáveis e o padrão), seção de skill (substituir/acrescentar), orientação compartilhada (texto + skills),
 * ferramenta/tipo de sub-tarefa (leva à vista Ferramentas) e a seção relacionada só para ler.
 */
@Component({
  selector: 'app-gov-smart-actions',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule, PlanMarkdownPipe],
  templateUrl: './gov-smart-actions.component.html',
  styleUrls: ['../governance-shared.css', './gov-skills.css'],
})
export class GovSmartActionsComponent {
  readonly store = inject(GovernanceStore);
  private readonly api = inject(SkillsGovernanceService);

  readonly modeLabel = MODE_LABEL;
  readonly kindLabel = POINT_KIND_LABEL;
  readonly sectionModes: SkillOverrideMode[] = ['replace', 'append'];
  readonly when = formatDateTime;
  readonly heading = cleanHeading;

  readonly catalog = signal<SmartActionsCatalog | null>(null);
  readonly loadingList = signal(false);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly groups = computed(() => groupActions(this.catalog(), this.search()));

  readonly action = signal<SmartAction | null>(null);
  readonly loading = signal(false);
  readonly drafts = signal<Record<string, PointDraft>>({});
  readonly messages = signal<Record<string, PointMessage>>({});
  readonly busy = signal<string | null>(null);
  /** Seções em que a pessoa está vendo o texto do deploy em vez do vigente. */
  readonly showBase = signal<Set<string>>(new Set());

  constructor() {
    this.store.ensureSkillList();
    this.loadList();
    effect(() => {
      const key = this.store.selectedAction();
      untracked(() => (key ? this.loadAction(key) : this.action.set(null)));
    });
  }

  loadList(): void {
    this.loadingList.set(true);
    this.api.actions().subscribe({
      next: (c) => { this.catalog.set(c); this.loadingList.set(false); },
      error: (e) => { this.error.set(govApiError(e, 'Não foi possível ler as ações inteligentes.')); this.loadingList.set(false); },
    });
  }

  loadAction(key: string, keepMessages = false): void {
    this.loading.set(true);
    this.api.action(key).subscribe({
      next: (a) => {
        this.action.set(a);
        this.drafts.set(Object.fromEntries(a.points.map((p) => [p.id, pointDraft(p)])));
        if (!keepMessages) this.messages.set({});
        this.loading.set(false);
      },
      error: (e) => { this.action.set(null); this.error.set(govApiError(e, 'Não foi possível ler a ação.')); this.loading.set(false); },
    });
  }

  open(a: SmartAction): void {
    this.error.set(null);
    this.store.select('acao', this.store.selectedAction() === a.key ? null : a.key);
  }

  // ── rascunho ──

  draft(p: SmartPoint): PointDraft {
    return this.drafts()[p.id] ?? pointDraft(p);
  }

  patch(p: SmartPoint, change: Partial<PointDraft>): void {
    this.drafts.update((m) => ({ ...m, [p.id]: { ...this.draft(p), ...change } }));
  }

  dirty(p: SmartPoint): boolean {
    return pointDirty(p, this.draft(p));
  }

  problem(p: SmartPoint): string | null {
    return validatePointDraft(p, this.draft(p));
  }

  insertVariable(p: SmartPoint, name: string): void {
    const d = this.draft(p);
    this.patch(p, { value: `${d.value}{${name}}` });
  }

  toggleSkill(p: SmartPoint, name: string): void {
    const d = this.draft(p);
    this.patch(p, { skills: d.skills.includes(name) ? d.skills.filter((s) => s !== name) : [...d.skills, name] });
  }

  toggleBase(p: SmartPoint): void {
    const s = new Set(this.showBase());
    if (s.has(p.id)) s.delete(p.id);
    else s.add(p.id);
    this.showBase.set(s);
  }

  // ── gravar ──

  save(p: SmartPoint): void {
    if (this.problem(p) || this.busy()) return;
    this.write(p, pointSaveBody(p, this.draft(p)), 'Gravado — vale na hora para todos.');
  }

  reset(p: SmartPoint): void {
    if (this.busy()) return;
    const done = p.kind === 'setting' ? 'Voltou ao padrão.' : p.kind === 'orientation' ? 'Orientação removida.' : 'Voltou ao texto da skill.';
    this.write(p, pointResetBody(p, this.draft(p).reason), done);
  }

  private write(p: SmartPoint, body: ReturnType<typeof pointSaveBody>, done: string): void {
    this.busy.set(p.id);
    this.api.savePoint(body).subscribe({
      next: (updated) => {
        this.busy.set(null);
        const a = this.action();
        if (a) this.action.set({ ...a, points: a.points.map((x) => (x.id === p.id ? updated : x)) });
        this.drafts.update((m) => ({ ...m, [p.id]: pointDraft(updated) }));
        this.say(p, { ok: true, text: done });
        this.loadList();
      },
      error: (e) => {
        this.busy.set(null);
        if (isConflict(e)) {
          this.say(p, { ok: false, text: `${govApiError(e, 'Outra pessoa mudou este ponto.')} Recarreguei o valor atual.` });
          const key = this.store.selectedAction();
          if (key) this.loadAction(key, true);
        } else {
          this.say(p, { ok: false, text: govApiError(e, 'Não foi possível gravar.') });
        }
      },
    });
  }

  private say(p: SmartPoint, m: PointMessage): void {
    this.messages.update((all) => ({ ...all, [p.id]: m }));
  }

  // ── navegação ──

  openInSkills(p: SmartPoint): void {
    if (p.skill) this.store.openSkill(p.skill, p.file ?? null);
  }

  editTool(p: SmartPoint): void {
    const id = p.kind === 'kind' ? `tipo:${p.taskKind}` : p.tool;
    if (id) this.store.selectMany({ vista: 'ferramentas', ferramenta: id });
  }
}
