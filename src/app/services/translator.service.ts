import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { AUTO, TranslateResult } from '../components/translator/translator.logic';
import { TranslationUsage } from '../components/translator/translator-usage.logic';

const CACHE_SIZE = 50;

/** 0119: tradutor da barra do topo (Google Cloud Translation pela API). Tradução repetida não sai da tela. */
@Injectable({ providedIn: 'root' })
export class TranslatorService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}Translation`;
  private readonly cache = new Map<string, TranslateResult>();

  /** Tradução já feita nesta sessão (sai na hora, sem esperar a pausa da digitação). */
  cached(text: string, source: string, target: string): TranslateResult | undefined {
    return this.cache.get(`${source}|${target}|${text}`);
  }

  /** Origem/destino {@link AUTO}: detectar / automático (português; texto em português → inglês). */
  translate(text: string, source: string, target: string): Observable<TranslateResult> {
    const key = `${source}|${target}|${text}`;
    const hit = this.cache.get(key);
    if (hit) return of(hit);
    return this.http.post<TranslateResult>(this.url, {
      text,
      source: source === AUTO ? null : source,
      target: target === AUTO ? null : target,
    }).pipe(tap((r) => {
      if (this.cache.size >= CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, r);
    }));
  }

  /** 0120: gasto do mês e limite (Configurações → Tradutor; só administrador). */
  usage(): Observable<TranslationUsage> {
    return this.http.get<TranslationUsage>(`${this.url}/usage`);
  }
}
