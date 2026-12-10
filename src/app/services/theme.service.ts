import { Injectable, signal } from '@angular/core';

/** 0127: tema escuro (padrão), claro ou o do sistema — data-theme no <html>, guardado por navegador. */
export type ThemeChoice = 'dark' | 'light' | 'system';

const KEY = 'prmake.theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly choice = signal<ThemeChoice>(this.read());
  readonly effective = signal<'dark' | 'light'>('dark');
  private readonly media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

  constructor() {
    this.apply(false);
    this.media?.addEventListener('change', () => { if (this.choice() === 'system') this.apply(true); });
  }

  set(choice: ThemeChoice): void {
    this.choice.set(choice);
    try { localStorage.setItem(KEY, choice); } catch { /* navegador sem armazenamento: vale só nesta aba */ }
    this.apply(true);
  }

  toggle(): void { this.set(this.effective() === 'dark' ? 'light' : 'dark'); }

  private apply(animate: boolean): void {
    const t = this.choice() === 'system' ? (this.media?.matches ? 'light' : 'dark') : this.choice();
    this.effective.set(t as 'dark' | 'light');
    const html = document.documentElement;
    if (animate) {
      html.classList.add('ds-theme-anim');
      setTimeout(() => html.classList.remove('ds-theme-anim'), 420);
    }
    html.setAttribute('data-theme', t);
    html.setAttribute('data-bs-theme', t);
    html.classList.toggle('ds-dark', t === 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#12161c' : '#d6dce5');
  }

  private read(): ThemeChoice {
    try {
      const v = localStorage.getItem(KEY);
      return v === 'light' || v === 'system' ? v : 'dark';
    } catch { return 'dark'; }
  }
}
