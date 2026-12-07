import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PmComboComponent } from '../../../components/pm-combo/pm-combo.component';
import { ConfirmDialogComponent } from '../../../components/confirmDialog/confirmDialog.component';
import { RoleService } from '../../../services/role.service';
import { TeamsGroupsService } from '../../../services/teams-groups.service';
import {
  TeamsGroup, TeamsLogEntry, TeamsTemplate, groupChips, groupNameOf, groupOptions, sortGroups, teamsApiError, toId
} from '../../../services/teams-groups.logic';
import { openTeamsGroupDialog } from './teams-group-dialog.component';
import { openTeamsGroupDeleteDialog } from './teams-group-delete-dialog.component';
import { openTeamsTemplateDialog } from './teams-template-dialog.component';
import { openTeamsSendDialog } from './teams-send-dialog.component';
import { TeamsWebhookHelpComponent } from './teams-webhook-help.component';

export type TeamsTab = 'grupos' | 'modelos' | 'envios';

export const TEAMS_TABS: readonly { key: TeamsTab; label: string; icon: string }[] = [
  { key: 'grupos', label: 'Grupos', icon: 'groups' },
  { key: 'modelos', label: 'Modelos', icon: 'article' },
  { key: 'envios', label: 'Envios', icon: 'history' }
];

/**
 * 0122: Grupos do Teams (todos os usuários) — abas na query `?aba=`: Grupos (cadastro com a URL do Workflow, situação,
 * testar, enviar agora, editar/remover para quem criou ou admin), Modelos (mensagens prontas, o do sistema fica em
 * Configurações → Teams) e Envios (histórico, com filtro por grupo em `?grupo=`).
 */
@Component({
  selector: 'app-teams-groups-page',
  standalone: true,
  imports: [DatePipe, RouterLink, MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule, PmComboComponent, TeamsWebhookHelpComponent],
  templateUrl: './teams-groups-page.component.html',
  styleUrls: ['./teams-groups-page.component.css']
})
export class TeamsGroupsPageComponent {
  private api = inject(TeamsGroupsService);
  private dialog = inject(MatDialog);
  private snack = inject(MatSnackBar);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private roles = inject(RoleService);

  readonly tabs = TEAMS_TABS;
  readonly tab = signal<TeamsTab>('grupos');
  readonly isAdmin = this.roles.isAdmin;

  readonly groups = signal<TeamsGroup[] | null>(null);
  readonly templates = signal<TeamsTemplate[] | null>(null);
  readonly log = signal<TeamsLogEntry[] | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly logError = signal<string | null>(null);
  readonly testing = signal<number | null>(null);
  readonly logGroup = signal<string | null>(null);

  readonly sortedGroups = computed(() => sortGroups(this.groups()));
  readonly availableCount = computed(() => (this.groups() ?? []).filter((g) => g.available).length);
  readonly systemTemplates = computed(() => (this.templates() ?? []).filter((t) => t.system));
  readonly userTemplates = computed(() => (this.templates() ?? []).filter((t) => !t.system)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })));
  readonly logGroupOpts = computed(() => groupOptions(this.groups(), { includeUnavailable: true, current: this.logGroup() }));
  readonly chips = groupChips;

  constructor() {
    const sub = this.route.queryParamMap.subscribe((q) => {
      const aba = q.get('aba') as TeamsTab | null;
      const next = TEAMS_TABS.some((t) => t.key === aba) ? aba! : 'grupos';
      const grupo = q.get('grupo');
      const groupChanged = (grupo || null) !== this.logGroup();
      this.logGroup.set(grupo || null);
      this.tab.set(next);
      if (next === 'envios' && (groupChanged || !this.log())) this.loadLog();
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    this.load();
  }

  setTab(t: TeamsTab, grupo?: string | null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { aba: t === 'grupos' ? null : t, grupo: t === 'envios' ? (grupo ?? this.logGroup()) : null },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [groups, templates] = await Promise.all([
        firstValueFrom(this.api.list(true)),
        firstValueFrom(this.api.templates({ all: true }))
      ]);
      this.groups.set(groups ?? []);
      this.templates.set(templates ?? []);
    } catch (e) {
      this.error.set(teamsApiError(e, 'Não foi possível carregar os grupos do Teams.'));
    } finally {
      this.loading.set(false);
    }
    if (this.tab() === 'envios') this.loadLog();
  }

  loadLog(): void {
    this.logError.set(null);
    this.api.log({ groupId: toId(this.logGroup()), take: 100 }).subscribe({
      next: (l) => this.log.set(l ?? []),
      error: (e) => { this.log.set([]); this.logError.set(teamsApiError(e, 'Não foi possível carregar os envios.')); }
    });
  }

  pickLogGroup(v: string | null): void {
    this.setTab('envios', v);
  }

  groupName(id: number | null | undefined, fallback?: string | null): string {
    return groupNameOf(this.groups(), id, fallback);
  }

  templateGroups(t: TeamsTemplate): string {
    const ids = t.groupIds ?? [];
    return ids.length ? ids.map((id) => this.groupName(id)).join(', ') : 'Todos os grupos';
  }

  // ── Grupos ──────────────────────────────────────────────────────────────────────────────────

  async newGroup(): Promise<void> {
    const saved = await openTeamsGroupDialog(this.dialog, { group: null, templates: this.templates() ?? [] });
    if (saved) { this.snack.open(`Grupo "${saved.name}" criado.`, 'Ok', { duration: 3000 }); void this.load(); }
  }

  async editGroup(g: TeamsGroup): Promise<void> {
    if (!g.canEdit) return;
    const saved = await openTeamsGroupDialog(this.dialog, { group: g, templates: this.templates() ?? [] });
    if (saved) { this.snack.open(`Grupo "${saved.name}" salvo.`, 'Ok', { duration: 3000 }); void this.load(); }
  }

  async removeGroup(g: TeamsGroup): Promise<void> {
    if (!g.canEdit) return;
    const removed = await openTeamsGroupDeleteDialog(this.dialog, g);
    if (removed) { this.snack.open(`Grupo "${g.name}" removido.`, 'Ok', { duration: 3000 }); void this.load(); }
  }

  testGroup(g: TeamsGroup): void {
    if (this.testing() != null) return;
    this.testing.set(g.id);
    this.api.test(g.id).subscribe({
      next: (r) => {
        this.testing.set(null);
        this.snack.open(r?.sent === false ? `O Teams não aceitou a mensagem de teste em "${g.name}".` : `Mensagem de teste enviada em "${r?.groupName || g.name}".`, 'Ok', { duration: 5000 });
        void this.load();
      },
      error: (e) => {
        this.testing.set(null);
        this.snack.open(teamsApiError(e, 'Não foi possível enviar o teste.'), 'Fechar', { duration: 8000 });
        void this.load();
      }
    });
  }

  async sendNow(g: TeamsGroup): Promise<void> {
    if (!g.available) return;
    const res = await openTeamsSendDialog(this.dialog, { group: g, templates: this.templates() ?? [] });
    if (res) { this.snack.open(`Mensagem enviada em "${res.groupName || g.name}".`, 'Ok', { duration: 4000 }); void this.load(); }
  }

  // ── Modelos ─────────────────────────────────────────────────────────────────────────────────

  async newTemplate(): Promise<void> {
    const saved = await openTeamsTemplateDialog(this.dialog, { template: null, groups: this.groups() ?? [] });
    if (saved) { this.snack.open(`Modelo "${saved.name}" criado.`, 'Ok', { duration: 3000 }); void this.load(); }
  }

  async openTemplate(t: TeamsTemplate): Promise<void> {
    if (t.system) return;
    const saved = await openTeamsTemplateDialog(this.dialog, { template: t, groups: this.groups() ?? [], readOnly: !t.canEdit });
    if (saved) { this.snack.open(`Modelo "${saved.name}" salvo.`, 'Ok', { duration: 3000 }); void this.load(); }
  }

  async removeTemplate(t: TeamsTemplate): Promise<void> {
    if (!t.canEdit || t.id == null) return;
    const ok = await firstValueFrom(this.dialog.open(ConfirmDialogComponent, {
      data: {
        title: 'Remover o modelo?',
        description: `O modelo "${t.name}" deixa de aparecer nas escolhas. Sub-tarefas que já usam o modelo passam a mandar só o título e o texto delas.`,
        labelCancel: 'Cancelar',
        labelConfirm: 'Remover'
      }
    }).afterClosed());
    if (!ok) return;
    this.api.removeTemplate(t.id).subscribe({
      next: () => { this.snack.open(`Modelo "${t.name}" removido.`, 'Ok', { duration: 3000 }); void this.load(); },
      error: (e) => this.snack.open(teamsApiError(e, 'Não foi possível remover o modelo.'), 'Fechar', { duration: 8000 })
    });
  }

  // ── Envios ──────────────────────────────────────────────────────────────────────────────────

  logWhere(l: TeamsLogEntry): string {
    const parts: string[] = [];
    if (l.card) parts.push(`Card ${l.card}`);
    if (l.itemNumber != null) parts.push(`item #${l.itemNumber}`);
    if (l.taskNumber != null) parts.push(`sub-tarefa #${l.taskNumber}`);
    return parts.join(' · ');
  }
}
