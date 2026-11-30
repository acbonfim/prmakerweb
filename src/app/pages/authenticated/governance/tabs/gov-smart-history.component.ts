import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SkillsGovernanceService } from '../../../../services/governance/skills-governance.service';
import { ConfigHistoryRow } from '../../../../services/governance/skills-governance.model';
import { MODE_SHORT, ORIGIN_LABEL, fold, govApiError } from '../../../../services/governance/skills-governance.logic';
import { formatDateTime } from '../../../../services/usage/usage.model';
import { GovernanceStore } from '../governance.store';

/**
 * 0112: vista "Histórico" da aba Ações inteligentes — as mudanças recentes nos prompts das ações, nas ferramentas e
 * tipos de sub-tarefa (configurações) e nos ajustes das skills (revisões), com quem, quando, por quê e o antes/depois.
 */
@Component({
  selector: 'app-gov-smart-history',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    @if (error()) { <div class="notice">{{ error() }}</div> }
    <section class="panel">
      <div class="panel__head">
        <h2>Mudanças recentes</h2>
        <span class="muted">{{ visible().length }} de {{ rows().length }}</span>
        @if (loading()) { <mat-spinner diameter="16"></mat-spinner> }
        <span class="ms-auto"></span>
        <input class="f-search" type="search" placeholder="Buscar (chave, ajuste, pessoa, motivo)" [ngModel]="search()" (ngModelChange)="search.set($event)"
               aria-label="Buscar no histórico" data-usage-ignore>
        <button mat-icon-button type="button" (click)="load()" aria-label="Atualizar"><mat-icon>refresh</mat-icon></button>
      </div>
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Tipo</th><th>Motivo / detalhe</th></tr></thead>
          <tbody>
            @for (r of visible(); track $index) {
              <tr>
                <td>{{ when(r.at) }}</td>
                <td>{{ r.by ?? '—' }}</td>
                <td class="wrap">{{ r.title }}</td>
                <td>
                  @if (r.kind === 'skill') {
                    <span class="badge">skill · rev. {{ r.revision }}</span>
                    @if (r.status === 'disabled') { <span class="badge badge--off">desligado</span> }
                    @else if (r.mode) { <span class="badge">{{ modeShort[r.mode] }}</span> }
                  } @else {
                    <span class="badge">configuração</span>
                  }
                </td>
                <td class="wrap">
                  @if (r.reason) { <div>{{ r.reason }}</div> }
                  @if (r.origin) { <div class="muted">{{ origin(r.origin) }}</div> }
                  @if (r.kind === 'setting') {
                    <details><summary>Antes / depois</summary>
                      <div class="hist-cmp">
                        <div><b class="muted">Antes</b><div class="pre">{{ r.before ?? '(sem valor — padrão)' }}</div></div>
                        <div><b class="muted">Depois</b><div class="pre">{{ r.after ?? '(removida — padrão)' }}</div></div>
                      </div>
                    </details>
                  } @else if (r.after) {
                    <details><summary>Texto</summary><div class="pre">{{ r.after }}</div></details>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">{{ loading() ? 'Carregando…' : 'Nenhuma mudança.' }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
  styleUrls: ['../governance-shared.css', './gov-skills.css'],
  styles: [`
    .tbl td { vertical-align: top; }
    .hist-cmp { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; min-width: 420px; }
    .pre { max-height: 220px; }
  `],
})
export class GovSmartHistoryComponent {
  readonly store = inject(GovernanceStore);
  private readonly api = inject(SkillsGovernanceService);

  readonly modeShort = MODE_SHORT;
  readonly when = formatDateTime;
  readonly rows = signal<ConfigHistoryRow[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly visible = computed(() => {
    const q = fold(this.search().trim());
    return q ? this.rows().filter((r) => fold(`${r.title} ${r.by ?? ''} ${r.reason ?? ''} ${r.key ?? ''}`).includes(q)) : this.rows();
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.history(100).subscribe({
      next: (r) => { this.rows.set(r ?? []); this.loading.set(false); },
      error: (e) => { this.error.set(govApiError(e, 'Não foi possível ler o histórico.')); this.loading.set(false); },
    });
  }

  origin(o: string): string {
    return ORIGIN_LABEL[o] ?? o;
  }
}
