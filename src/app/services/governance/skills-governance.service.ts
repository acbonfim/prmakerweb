import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ConfigHistoryRow, SkillDetail, SkillOverride, SkillOverrideInput, SkillPreview, SkillSaveResult, SkillSummary, SmartAction,
  SmartActionsCatalog, SmartPoint, SmartPointSave, ToolsCatalog,
} from './skills-governance.model';

/**
 * 0112: skills e ações inteligentes na Governança. Ler as skills vale para qualquer pessoa autenticada; gravar ajuste,
 * voltar revisão, desligar e tudo das ações inteligentes/ferramentas é de admin (a API confere).
 */
@Injectable({ providedIn: 'root' })
export class SkillsGovernanceService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}Governance`;

  // ── Skills ──────────────────────────────────────────────────────────────────────────────────

  skills(): Observable<SkillSummary[]> {
    return this.http.get<SkillSummary[]>(`${this.base}/skills`);
  }

  skill(name: string, file: string | null): Observable<SkillDetail> {
    let p = new HttpParams();
    if (file) p = p.set('file', file);
    return this.http.get<SkillDetail>(`${this.base}/skills/${encodeURIComponent(name)}`, { params: p });
  }

  /** Todos os ajustes (também os desligados) — histórico. */
  overrides(skill: string | null): Observable<SkillOverride[]> {
    let p = new HttpParams();
    if (skill) p = p.set('skill', skill);
    return this.http.get<SkillOverride[]>(`${this.base}/skills/overrides`, { params: p });
  }

  preview(input: SkillOverrideInput): Observable<SkillPreview[]> {
    return this.http.post<SkillPreview[]>(`${this.base}/skills/preview`, input);
  }

  save(input: SkillOverrideInput): Observable<SkillSaveResult> {
    return this.http.post<SkillSaveResult>(`${this.base}/skills/overrides`, input);
  }

  restore(id: number, revision: number, reason: string): Observable<SkillOverride> {
    return this.http.post<SkillOverride>(`${this.base}/skills/overrides/${id}/restore`, { revision, reason });
  }

  disable(id: number, reason: string): Observable<SkillOverride> {
    return this.http.post<SkillOverride>(`${this.base}/skills/overrides/${id}/disable`, { reason });
  }

  // ── Ações inteligentes ──────────────────────────────────────────────────────────────────────

  actions(): Observable<SmartActionsCatalog> {
    return this.http.get<SmartActionsCatalog>(`${this.base}/smart-actions`);
  }

  action(key: string): Observable<SmartAction> {
    return this.http.get<SmartAction>(`${this.base}/smart-actions/${encodeURIComponent(key)}`);
  }

  /** Grava um ponto (o id vai no corpo: tem ":" e espaços). Devolve o ponto como ficou. */
  savePoint(body: SmartPointSave): Observable<SmartPoint> {
    return this.http.put<SmartPoint>(`${this.base}/smart-actions/points`, body);
  }

  // ── Ferramentas do especialista ─────────────────────────────────────────────────────────────

  tools(): Observable<ToolsCatalog> {
    return this.http.get<ToolsCatalog>(`${this.base}/tools`);
  }

  saveTool(key: string, value: Record<string, unknown>, reason: string): Observable<Record<string, unknown>> {
    return this.http.put<Record<string, unknown>>(`${this.base}/tools/${encodeURIComponent(key)}`, { value, reason });
  }

  setToolDisabled(key: string, disabled: boolean, reason: string): Observable<Record<string, unknown>> {
    return this.http.post<Record<string, unknown>>(`${this.base}/tools/${encodeURIComponent(key)}/disabled`, { disabled, reason });
  }

  saveKind(kind: string, value: Record<string, unknown>, reason: string): Observable<Record<string, unknown>> {
    return this.http.put<Record<string, unknown>>(`${this.base}/tool-kinds/${encodeURIComponent(kind)}`, { value, reason });
  }

  // ── Histórico ───────────────────────────────────────────────────────────────────────────────

  history(take = 100): Observable<ConfigHistoryRow[]> {
    return this.http.get<ConfigHistoryRow[]>(`${this.base}/config-history`, { params: new HttpParams().set('take', take) });
  }
}
