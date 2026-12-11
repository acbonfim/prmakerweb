import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { MAKO_EVENT } from './mako.logic';
import { WsService } from './ws.service';

/** 0133: revisões de um PR (a última de cada pessoa vale). */
export interface PrReviewSummary {
  approvedBy: string[];
  changesRequestedBy: string[];
  commentedBy: string[];
  /** A sua última revisão (APPROVED, CHANGES_REQUESTED, COMMENTED) — null = ainda não revisou. */
  mine?: string | null;
}

/** Uma ação do PR: liberada pelo GitHub ou não, e por quê. */
export interface PrActionRule { ok: boolean; why?: string | null; }

export type MergeMethod = 'merge' | 'squash' | 'rebase';

/** O que o GitHub deixa fazer agora (proteção da branch, permissão, métodos de merge, auto-merge). */
export interface PrInboxRules {
  approve: PrActionRule;
  requestChanges: PrActionRule;
  comment: PrActionRule;
  merge: PrActionRule;
  autoMerge: PrActionRule;
  close: PrActionRule;
  methods: MergeMethod[];
  method: MergeMethod;
  mergeState?: string | null;
  reviewDecision?: string | null;
  summary?: string | null;
}

/** Ações do botão dividido (Aprovar ▾). */
export type PrAction = 'approve' | 'request-changes' | 'comment' | 'merge' | 'auto-merge' | 'auto-merge-off' | 'close';

/** O mínimo de um PR para agir nele (a caixa, o feed e a conversa do Mako). */
export interface PrTarget {
  repository: string;
  number: number;
  prId?: number | null;
  title?: string | null;
  url?: string | null;
  source?: string | null;
  target?: string | null;
  autoMerge?: string | null;
  rules?: PrInboxRules | null;
}

export const PR_ACTION_LOOK: Record<PrAction, { label: string; icon: string; verb: string; done: string; tone: 'ok' | 'merge' | 'danger' | 'neutral' }> = {
  approve: { label: 'Aprovar', icon: 'check_circle', verb: 'Aprovar', done: 'PR aprovado.', tone: 'ok' },
  'request-changes': { label: 'Pedir mudanças', icon: 'rate_review', verb: 'Pedir mudanças', done: 'Mudanças pedidas no PR.', tone: 'danger' },
  comment: { label: 'Comentar', icon: 'chat_bubble_outline', verb: 'Comentar', done: 'Comentário publicado no PR.', tone: 'neutral' },
  merge: { label: 'Mesclar', icon: 'call_merge', verb: 'Mesclar', done: 'PR mesclado.', tone: 'merge' },
  'auto-merge': { label: 'Auto-merge', icon: 'bolt', verb: 'Ligar auto-merge', done: 'Auto-merge ligado: o GitHub mescla quando as regras forem cumpridas.', tone: 'merge' },
  'auto-merge-off': { label: 'Tirar auto-merge', icon: 'bolt', verb: 'Desligar auto-merge', done: 'Auto-merge desligado.', tone: 'neutral' },
  close: { label: 'Fechar PR', icon: 'block', verb: 'Fechar o PR', done: 'PR fechado.', tone: 'danger' }
};

export const MERGE_METHOD_LABEL: Record<MergeMethod, string> = { merge: 'Merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' };

/** A regra do GitHub para a ação (sem regras = libera e o GitHub decide na hora). */
export function ruleOf(pr: PrTarget, action: PrAction): PrActionRule {
  const r = pr.rules;
  if (!r) return { ok: true };
  switch (action) {
    case 'approve': return r.approve;
    case 'request-changes': return r.requestChanges;
    case 'comment': return r.comment;
    case 'merge': return r.merge;
    case 'auto-merge': case 'auto-merge-off': return r.autoMerge;
    case 'close': return r.close;
  }
}

/** Comentário obrigatório (o GitHub exige texto em pedir mudanças e comentar). */
export function needsComment(action: PrAction): boolean {
  return action === 'request-changes' || action === 'comment';
}

/** Ações do menu, na ordem; o auto-merge vira "Tirar auto-merge" quando está ligado. */
export function menuActions(pr: PrTarget): PrAction[] {
  return ['approve', 'merge', pr.autoMerge ? 'auto-merge-off' : 'auto-merge', 'request-changes', 'comment', 'close'];
}

/** Botão principal: Aprovar quando o GitHub deixa; senão a primeira ação liberada (Mesclar, auto-merge…); senão Comentar. */
export function primaryAction(pr: PrTarget): PrAction {
  return menuActions(pr).find((a) => a !== 'close' && a !== 'request-changes' && ruleOf(pr, a).ok) ?? 'comment';
}

/** 0133: um PR aberto na caixa (`GET api/v1/PrInbox`). */
export interface PrInboxItem {
  repository: string;
  number: number;
  title: string;
  url: string;
  author: string;
  authorName: string;
  authorUserId?: string | null;
  authorAvatar?: string | null;
  source: string;
  target: string;
  draft: boolean;
  createdAt: string;
  updatedAt: string;
  card?: string | null;
  prId?: number | null;
  autoMerge?: string | null;
  autoMergeBy?: string | null;
  requestedReviewers: string[];
  reviewRequested: boolean;
  mine: boolean;
  reviews?: PrReviewSummary | null;
  rules?: PrInboxRules | null;
}

export interface PrInbox {
  toReview: PrInboxItem[];
  mine: PrInboxItem[];
  repos: string[];
  errors: string[];
  viewer?: string | null;
  filters?: string | null;
  checkedAt: string;
}

/** Sem novidade pelo tempo real: confere de vez em quando (com ETag no servidor, é barato). */
const POLL_MS = 5 * 60_000;

/** Para revisar e ainda sem a sua aprovação (o número do ícone). */
export function pendingCount(box: PrInbox | null): number {
  return (box?.toReview ?? []).filter((p) => p.reviews?.mine !== 'APPROVED').length;
}

/** Ordem por chegada: os mais novos primeiro (ou os mais antigos, para a fila de quem revisa). */
export function sortByArrival(list: PrInboxItem[], oldestFirst: boolean): PrInboxItem[] {
  return [...list].sort((a, b) => (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * (oldestFirst ? 1 : -1));
}

/** Situação da revisão em uma linha (para o chip). */
export function reviewState(p: PrInboxItem): { tone: 'ok' | 'warn' | 'wait'; text: string } {
  const r = p.reviews;
  if (r?.changesRequestedBy?.length) return { tone: 'warn', text: `Mudanças pedidas por ${r.changesRequestedBy.join(', ')}` };
  if (r?.approvedBy?.length) return { tone: 'ok', text: `Aprovado por ${r.approvedBy.join(', ')}` };
  return { tone: 'wait', text: p.reviewRequested ? 'Sua revisão foi pedida' : 'Aguardando revisão' };
}

/**
 * 0133: caixa de PRs da barra do topo — os PRs abertos do time (inclusive os abertos direto no GitHub) com os filtros do Mako
 * (monitor "PRs para revisar"). Atualiza pelo tempo real do Mako (o vigia do relay vê PR novo em ~1 min) e a cada 5 min.
 */
@Injectable({ providedIn: 'root' })
export class PrInboxService {
  private http = inject(HttpClient);
  private ws = inject(WsService);
  private baseUrl = `${environment.apiUrl}PrInbox`;

  readonly box = signal<PrInbox | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly pending = computed(() => pendingCount(this.box()));

  private started = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private readonly onEvent = (payload: { what?: string } | null) => {
    if (payload?.what && payload.what !== 'feed' && payload.what !== 'prs') return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.refresh(), 800);
  };

  start(): () => void {
    this.started++;
    if (this.started === 1) {
      this.refresh();
      this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.refresh(); }, POLL_MS);
      this.ws.on(MAKO_EVENT, this.onEvent);
    }
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      if (--this.started > 0) return;
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.ws.off(MAKO_EVENT, this.onEvent);
    };
  }

  refresh(): Promise<PrInbox | null> {
    this.loading.set(true);
    return firstValueFrom(this.http.get<PrInbox>(this.baseUrl, { params: new HttpParams().set('reviews', true) }))
      .then((b) => { this.box.set(b); this.error.set(null); return b; })
      .catch((e) => { this.error.set(e?.error?.error ?? 'Não consegui ler os PRs no GitHub agora.'); return null; })
      .finally(() => this.loading.set(false));
  }

  /** Ação no PR com a integração pessoal do GitHub de quem clica (comentário em markdown; método do merge). */
  act(action: PrAction, pr: PrTarget, comment: string | null, method?: MergeMethod | null): Observable<{ ok: boolean; url?: string | null; sha?: string | null }> {
    const path = action === 'auto-merge-off' ? 'auto-merge' : action;
    const body = {
      repository: pr.repository, number: pr.number, prId: pr.prId ?? null, comment: comment?.trim() || null,
      method: method ?? null, enabled: action === 'auto-merge' ? true : action === 'auto-merge-off' ? false : null
    };
    return this.http.post<{ ok: boolean; url?: string | null; sha?: string | null }>(`${this.baseUrl}/${path}`, body);
  }

  teamRepos(): Observable<string[]> {
    return this.http.get<string[]>(`${this.baseUrl}/repos`);
  }
}
