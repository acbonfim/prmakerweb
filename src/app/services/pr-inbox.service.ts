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

  teamRepos(): Observable<string[]> {
    return this.http.get<string[]>(`${this.baseUrl}/repos`);
  }
}
