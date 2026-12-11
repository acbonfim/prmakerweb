import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';

/** Nome do ícone SVG registrado (`<mat-icon svgIcon="claude">`). */
export const CLAUDE_SVG_ICON = 'claude';

/** Marca do Claude (estrela de raios, laranja do Claude) — 12 raios arredondados em volta do centro. */
export function claudeSvg(color = '#D97757'): string {
  const rays = Array.from({ length: 12 }, (_, i) => {
    const len = i % 2 === 0 ? 10.5 : 8.5;
    return `<rect x="11.1" y="${12 - len}" width="1.8" height="${len}" rx="0.9" transform="rotate(${i * 30} 12 12)"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${color}">${rays}<circle cx="12" cy="12" r="2.2"/></svg>`;
}

/** Registra o ícone do Claude no `MatIconRegistry` (idempotente). */
export function registerClaudeIcon(registry: MatIconRegistry, sanitizer: DomSanitizer): void {
  registry.addSvgIconLiteral(CLAUDE_SVG_ICON, sanitizer.bypassSecurityTrustHtml(claudeSvg()));
}
