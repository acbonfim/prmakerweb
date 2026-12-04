import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { environment } from '../../../environments/environment';
import { TranslatorUsageComponent } from './translator-usage.component';
import { maxMonthlyCostUsd, monthTitle, parseLimit, usagePercent } from './translator-usage.logic';

describe('translator usage (0120)', () => {
  it('parses the limit like the server', () => {
    expect(parseLimit('500000')).toBe(500000);
    expect(parseLimit(' 1.000.000 ')).toBe(1000000);
    expect(parseLimit('0')).toBe(0);
    expect(parseLimit('')).toBeNull();
    expect(parseLimit('-5')).toBeNull();
    expect(parseLimit(null)).toBeNull();
  });

  it('computes percent, cost and month', () => {
    expect(usagePercent(132480, 500000)).toBe(26);
    expect(usagePercent(10, 0)).toBe(100);
    expect(usagePercent(0, 0)).toBe(0);
    expect(maxMonthlyCostUsd(500000)).toBe(0);
    expect(maxMonthlyCostUsd(1500000)).toBe(20);
    expect(monthTitle('2026-12')).toBe('dezembro de 2026');
    expect(monthTitle('x')).toBe('este mês');
  });

  describe('TranslatorUsageComponent', () => {
    let http: HttpTestingController;
    const url = `${environment.apiUrl}Translation/usage`;
    const usage = { month: '2026-12', characters: 132480, requests: 412, limit: 500000, freeCharacters: 500000 };

    beforeEach(() => {
      TestBed.configureTestingModule({
        imports: [TranslatorUsageComponent],
        providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()],
      });
      http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => http.verify());

    const render = async (limit: number, body: object = usage) => {
      const f = TestBed.createComponent(TranslatorUsageComponent);
      f.componentRef.setInput('limit', limit);
      http.expectOne(url).flush(body);
      await f.whenStable();
      return f;
    };
    const text = (f: { nativeElement: HTMLElement }) => f.nativeElement.textContent!.replace(/\s+/g, ' ');

    it('shows the month usage inside the free tier', async () => {
      const f = await render(500000);
      expect(text(f)).toContain('Gasto de dezembro de 2026');
      expect(text(f)).toContain('132.480 de 500.000 caracteres (26%)');
      expect(text(f)).toContain('412 traduções');
      expect(text(f)).toContain('sem custo');
    });

    it('follows the limit typed in the field and warns about cost and the end of the limit', async () => {
      const f = await render(1500000);
      expect(text(f)).toContain('pode custar até US$ 20,00');
      f.componentRef.setInput('limit', 100000);
      await f.whenStable();
      expect(text(f)).toContain('O limite do mês acabou');
      f.componentRef.setInput('limit', 0);
      await f.whenStable();
      expect(text(f)).toContain('Tradutor desligado');
    });

    it('says when the usage cannot be read', async () => {
      const f = TestBed.createComponent(TranslatorUsageComponent);
      http.expectOne(url).flush({}, { status: 500, statusText: 'x' });
      await f.whenStable();
      expect(text(f)).toContain('Não consegui ler o gasto do mês agora.');
    });
  });
});
