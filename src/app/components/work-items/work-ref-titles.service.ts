import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { WorkItemsService } from '../../services/work-items.service';
import { WorkItem, WorkItemError } from './work-item.model';

const CARD_TTL_MS = 60_000;

/**
 * Títulos dos itens de trabalho e sub-tarefas citados por `#123` (o link da conversa e o destaque no compositor mostram
 * o título junto do número). Os itens do card vêm numa chamada só; número de fora do card é buscado um a um. Guardado
 * enquanto a tela estiver aberta (`null` = não existe).
 */
@Injectable({ providedIn: 'root' })
export class WorkRefTitlesService {
  private items = inject(WorkItemsService);
  private titles = signal<Record<number, string | null>>({});
  private cards = new Map<string, { at: number; done: Promise<void> }>();
  private fetching = new Set<number>();

  /** Muda a cada título que chega (para quem redesenha). */
  readonly changes = this.titles.asReadonly();

  /** Título conhecido (`undefined` = ainda não buscado, `null` = não existe). */
  title(n: number): string | null | undefined {
    return this.titles()[n];
  }

  /** Guarda o título que a tela já conhece (escolha da lista do `#`). */
  remember(n: number, title: string | null | undefined): void {
    if (!(n > 0) || !title || this.titles()[n] === title) return;
    this.titles.update((m) => ({ ...m, [n]: title }));
  }

  /** Busca os títulos que faltam: primeiro os itens do card (uma chamada), depois cada número que sobrou. */
  async request(numbers: readonly number[], card?: string | null): Promise<void> {
    const want = () => [...new Set(numbers)].filter((n) => n > 0 && this.titles()[n] === undefined && !this.fetching.has(n));
    if (!want().length) return;
    const key = `${card ?? ''}`.trim();
    if (key) await this.loadCard(key);
    for (const n of want()) void this.fetchOne(n);
  }

  private loadCard(card: string): Promise<void> {
    const cached = this.cards.get(card);
    if (cached && Date.now() - cached.at < CARD_TTL_MS) return cached.done;
    const done = firstValueFrom(this.items.list(card))
      .then((list) => this.titles.update((m) => ({ ...m, ...titlesOf(list) })))
      .catch(() => undefined);
    this.cards.set(card, { at: Date.now(), done });
    return done;
  }

  private async fetchOne(n: number): Promise<void> {
    this.fetching.add(n);
    try {
      const item = await firstValueFrom(this.items.get(n));
      const task = item.matchedTaskNumber ? (item.tasks ?? []).find((t) => t.number === item.matchedTaskNumber) : undefined;
      this.titles.update((m) => ({ ...m, ...titlesOf([item]), [n]: (task ?? item).title || null }));
    } catch (e) {
      // Erro de rede não marca como inexistente: tenta de novo no próximo pedido.
      if (e instanceof WorkItemError && e.code === 'notFound') this.titles.update((m) => ({ ...m, [n]: null }));
    } finally {
      this.fetching.delete(n);
    }
  }
}

function titlesOf(list: readonly WorkItem[]): Record<number, string | null> {
  const out: Record<number, string | null> = {};
  for (const i of list) {
    out[i.number] = i.title || null;
    for (const t of i.tasks ?? []) out[t.number] = t.title || null;
  }
  return out;
}
