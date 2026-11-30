import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SkillsGovernanceService } from '../../../../services/governance/skills-governance.service';
import { ToolsCatalog } from '../../../../services/governance/skills-governance.model';
import {
  filterKinds, filterTools, govApiError, isConflict, newKindJson, newToolJson, parseJsonObject, patchJson, toolFields, validKey, validateKind,
  validateTool,
} from '../../../../services/governance/skills-governance.logic';
import { GovernanceStore } from '../governance.store';

/** Prefixo do `?ferramenta=` quando o aberto é um tipo de sub-tarefa. */
const KIND_PREFIX = 'tipo:';

/**
 * 0112: vista "Ferramentas do especialista" — cada ferramenta (modelo de item de trabalho) editada uma a uma: título,
 * descrição, grupo e "desligada" no formulário; quando aparece, perguntas e sub-tarefas no JSON (validado antes de
 * gravar). Também os tipos de sub-tarefa (a instrução de cada um). A API troca só o elemento do array, com histórico.
 */
@Component({
  selector: 'app-gov-smart-tools',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  templateUrl: './gov-smart-tools.component.html',
  styleUrls: ['../governance-shared.css', './gov-skills.css'],
})
export class GovSmartToolsComponent {
  readonly store = inject(GovernanceStore);
  private readonly api = inject(SkillsGovernanceService);

  readonly catalog = signal<ToolsCatalog | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly tools = computed(() => filterTools(this.catalog()?.templates ?? [], this.search()));
  readonly kinds = computed(() => filterKinds(this.catalog()?.kinds ?? [], this.search()));
  readonly kindNames = computed(() => (this.catalog()?.kinds ?? []).map((k) => k.kind).filter(Boolean));

  /** Chave nova sendo digitada ("Nova ferramenta" / "Novo tipo"). */
  readonly creating = signal<'tool' | 'kind' | null>(null);
  readonly newKey = signal('');

  // ── aberto ──
  readonly selection = computed(() => {
    const id = this.store.selectedTool();
    if (!id) return null;
    const isKind = id.startsWith(KIND_PREFIX);
    const key = isKind ? id.slice(KIND_PREFIX.length) : id;
    const cat = this.catalog();
    const tool = !isKind ? cat?.templates.find((t) => t.key === key) ?? null : null;
    const kind = isKind ? cat?.kinds.find((k) => k.kind === key) ?? null : null;
    return { isKind, key, tool, kind, isNew: !!cat && !tool && !kind };
  });
  readonly json = signal('');
  readonly reason = signal('');
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly check = computed(() => {
    const s = this.selection();
    if (!s) return { value: null, error: null };
    return s.isKind ? validateKind(this.json()) : validateTool(this.json(), this.kindNames());
  });
  readonly parsed = computed(() => parseJsonObject(this.json()).value);
  readonly fields = computed(() => toolFields(this.parsed()));

  constructor() {
    this.load();
    // Trocou o aberto (ou a lista recarregou): o editor parte do JSON gravado.
    effect(() => {
      const s = this.selection();
      untracked(() => {
        this.saveError.set(null);
        if (!s) { this.json.set(''); return; }
        this.json.set(s.tool?.json ?? s.kind?.json ?? (s.isKind ? newKindJson(s.key) : newToolJson(s.key)));
      });
    });
  }

  load(): void {
    this.loading.set(true);
    this.api.tools().subscribe({
      next: (c) => { this.catalog.set(c); this.loading.set(false); },
      error: (e) => { this.error.set(govApiError(e, 'Não foi possível ler as ferramentas.')); this.loading.set(false); },
    });
  }

  openTool(key: string): void {
    this.message.set(null);
    this.reason.set('');
    this.store.select('ferramenta', key);
  }

  openKind(kind: string): void {
    this.openTool(`${KIND_PREFIX}${kind}`);
  }

  isOpen(id: string): boolean {
    return this.store.selectedTool() === id;
  }

  startCreate(what: 'tool' | 'kind'): void {
    this.newKey.set('');
    this.creating.set(what);
  }

  create(): void {
    const key = this.newKey().trim();
    const what = this.creating();
    if (!what || !validKey(key)) return;
    const exists = what === 'tool' ? this.catalog()?.templates.some((t) => t.key === key) : this.catalog()?.kinds.some((k) => k.kind === key);
    this.creating.set(null);
    if (what === 'tool') this.openTool(key);
    else this.openKind(key);
    if (exists) this.message.set('Essa chave já existe — abri a existente.');
  }

  validNewKey(): boolean {
    return validKey(this.newKey());
  }

  /** Campo do formulário → reescreve o JSON (a fonte de verdade do editor). */
  setField(field: string, value: unknown): void {
    const next = patchJson(this.json(), { [field]: value });
    if (next != null) this.json.set(next);
  }

  save(): void {
    const s = this.selection();
    const value = this.check().value;
    if (!s || !value || this.saving()) return;
    const reason = this.reason().trim();
    if (!reason) { this.saveError.set('Diga o motivo (fica no histórico).'); return; }
    this.saving.set(true);
    this.saveError.set(null);
    const call = s.isKind ? this.api.saveKind(s.key, value, reason) : this.api.saveTool(s.key, value, reason);
    call.subscribe({
      next: () => this.done(s.isNew ? 'Criado — o especialista já enxerga.' : 'Gravado — vale na hora para todos.'),
      error: (e) => this.failed(e),
    });
  }

  toggleDisabled(): void {
    const s = this.selection();
    if (!s?.tool || this.saving()) return;
    const disabled = !s.tool.disabled;
    this.saving.set(true);
    this.saveError.set(null);
    this.api.setToolDisabled(s.key, disabled, this.reason().trim() || (disabled ? 'Desligada pela tela.' : 'Religada pela tela.')).subscribe({
      next: () => this.done(disabled ? 'Desligada — some do catálogo do especialista e da tela.' : 'Religada.'),
      error: (e) => this.failed(e),
    });
  }

  private done(text: string): void {
    this.saving.set(false);
    this.reason.set('');
    this.message.set(text);
    this.load();
  }

  private failed(e: unknown): void {
    this.saving.set(false);
    this.saveError.set(isConflict(e)
      ? `${govApiError(e, 'Outra pessoa mudou as ferramentas.')} Recarreguei: confira e grave de novo.`
      : govApiError(e, 'Não foi possível gravar.'));
    if (isConflict(e)) this.load();
  }
}
