import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  TeamsGroup, TeamsGroupRequest, TeamsLogEntry, TeamsPreview, TeamsPreviewRequest, TeamsSendRequest, TeamsSendResult,
  TeamsTemplate, TeamsTemplateRequest, TeamsVariable
} from './teams-groups.logic';

/**
 * 0122: grupos do Teams (`api/v1/TeamsGroups`) — cadastro dos grupos (URL do Workflow), modelos de mensagem, variáveis,
 * prévia, envio na hora e histórico. Guarda em memória as listas usadas pelas escolhas (grupos disponíveis, todos os
 * grupos e os modelos) para os nomes aparecerem nas telas sem um GET por campo; `refresh*` força a releitura.
 */
@Injectable({ providedIn: 'root' })
export class TeamsGroupsService {
  private http = inject(HttpClient);
  // environment.apiUrl já termina com /api/v1/
  private baseUrl = `${environment.apiUrl}TeamsGroups`;

  /** Grupos disponíveis (ativos e com URL) — as escolhas. null = ainda não carregou. */
  readonly available = signal<TeamsGroup[] | null>(null);
  /** Todos os grupos (para mostrar o nome de um grupo indisponível). */
  readonly all = signal<TeamsGroup[] | null>(null);
  /** Todos os modelos (ativos e inativos, com o do sistema). */
  readonly templatesCache = signal<TeamsTemplate[] | null>(null);

  private availableLoad: Promise<TeamsGroup[]> | null = null;
  private allLoad: Promise<TeamsGroup[]> | null = null;
  private templatesLoad: Promise<TeamsTemplate[]> | null = null;

  // ── Grupos ──────────────────────────────────────────────────────────────────────────────────

  /** `all=false` (padrão): só os disponíveis, para as escolhas. */
  list(all = false): Observable<TeamsGroup[]> {
    const params = new HttpParams().set('all', `${all}`);
    return this.http.get<TeamsGroup[]>(this.baseUrl, { params }).pipe(tap((list) => {
      if (all) {
        this.all.set(list ?? []);
        this.available.set((list ?? []).filter((g) => g.available));
      } else {
        this.available.set(list ?? []);
      }
    }));
  }

  create(req: TeamsGroupRequest): Observable<TeamsGroup> {
    return this.http.post<TeamsGroup>(this.baseUrl, req).pipe(tap(() => this.invalidate()));
  }

  update(id: number, req: TeamsGroupRequest): Observable<TeamsGroup> {
    return this.http.put<TeamsGroup>(`${this.baseUrl}/${id}`, req).pipe(tap(() => this.invalidate()));
  }

  /** 409 `{error, blockers}` quando o grupo está em uso (`parseDeleteConflict`). */
  remove(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`).pipe(tap(() => this.invalidate()));
  }

  test(id: number): Observable<TeamsSendResult> {
    return this.http.post<TeamsSendResult>(`${this.baseUrl}/${id}/test`, {});
  }

  // ── Modelos ─────────────────────────────────────────────────────────────────────────────────

  templates(opts: { all?: boolean; groupId?: number | null } = {}): Observable<TeamsTemplate[]> {
    let params = new HttpParams().set('all', `${!!opts.all}`);
    if (opts.groupId != null) params = params.set('groupId', `${opts.groupId}`);
    return this.http.get<TeamsTemplate[]>(`${this.baseUrl}/templates`, { params }).pipe(tap((list) => {
      if (opts.all && opts.groupId == null) this.templatesCache.set(list ?? []);
    }));
  }

  createTemplate(req: TeamsTemplateRequest): Observable<TeamsTemplate> {
    return this.http.post<TeamsTemplate>(`${this.baseUrl}/templates`, req).pipe(tap(() => this.invalidate()));
  }

  updateTemplate(id: number, req: TeamsTemplateRequest): Observable<TeamsTemplate> {
    return this.http.put<TeamsTemplate>(`${this.baseUrl}/templates/${id}`, req).pipe(tap(() => this.invalidate()));
  }

  removeTemplate(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/templates/${id}`).pipe(tap(() => this.invalidate()));
  }

  variables(): Observable<TeamsVariable[]> {
    return this.http.get<TeamsVariable[]>(`${this.baseUrl}/variables`);
  }

  preview(req: TeamsPreviewRequest): Observable<TeamsPreview> {
    return this.http.post<TeamsPreview>(`${this.baseUrl}/preview`, req);
  }

  // ── Envio e histórico ───────────────────────────────────────────────────────────────────────

  send(req: TeamsSendRequest): Observable<TeamsSendResult> {
    return this.http.post<TeamsSendResult>(`${this.baseUrl}/send`, req);
  }

  log(opts: { groupId?: number | null; card?: string | null; take?: number } = {}): Observable<TeamsLogEntry[]> {
    let params = new HttpParams().set('take', `${opts.take ?? 50}`);
    if (opts.groupId != null) params = params.set('groupId', `${opts.groupId}`);
    if (opts.card) params = params.set('card', opts.card);
    return this.http.get<TeamsLogEntry[]>(`${this.baseUrl}/log`, { params });
  }

  // ── Listas em memória (escolhas) ────────────────────────────────────────────────────────────

  /** Grupos disponíveis (uma leitura por vez; `force` relê). Falha = lista vazia. */
  loadAvailable(force = false): Promise<TeamsGroup[]> {
    if (!force && this.available()) return Promise.resolve(this.available()!);
    if (!force && this.availableLoad) return this.availableLoad;
    this.availableLoad = firstValueFrom(this.list(false)).catch((e) => {
      console.error('Falha ao carregar os grupos do Teams', e);
      return [] as TeamsGroup[];
    }).finally(() => { this.availableLoad = null; });
    return this.availableLoad;
  }

  /** Todos os grupos (nomes dos indisponíveis). */
  loadAll(force = false): Promise<TeamsGroup[]> {
    if (!force && this.all()) return Promise.resolve(this.all()!);
    if (!force && this.allLoad) return this.allLoad;
    this.allLoad = firstValueFrom(this.list(true)).catch((e) => {
      console.error('Falha ao carregar os grupos do Teams', e);
      return [] as TeamsGroup[];
    }).finally(() => { this.allLoad = null; });
    return this.allLoad;
  }

  /** Todos os modelos (com o do sistema). */
  loadTemplates(force = false): Promise<TeamsTemplate[]> {
    if (!force && this.templatesCache()) return Promise.resolve(this.templatesCache()!);
    if (!force && this.templatesLoad) return this.templatesLoad;
    this.templatesLoad = firstValueFrom(this.templates({ all: true })).catch((e) => {
      console.error('Falha ao carregar os modelos de mensagem do Teams', e);
      return [] as TeamsTemplate[];
    }).finally(() => { this.templatesLoad = null; });
    return this.templatesLoad;
  }

  /** Depois de gravar: relê em segundo plano as listas já carregadas (as escolhas abertas se atualizam sozinhas). */
  private invalidate(): void {
    if (this.available()) void this.loadAvailable(true);
    if (this.all()) void this.loadAll(true);
    if (this.templatesCache()) void this.loadTemplates(true);
  }
}
