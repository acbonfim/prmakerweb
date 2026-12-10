import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, OnInit, computed, inject, input, signal } from '@angular/core';

/** 0127: quem é o especialista — o tom do robozinho muda (caso = roxo, gestão = azul-petróleo, PRMake = âmbar). */
export type SpecialistKind = 'case' | 'epic' | 'prmake';
export type SpecialistMood = 'idle' | 'thinking' | 'happy';

const TONES: Record<SpecialistKind, [string, string, string]> = {
  case: ['#c9a8ff', '#8957e5', '#4b2a9c'],
  epic: ['#8be3e9', '#2f9fb4', '#14566b'],
  prmake: ['#ffd38a', '#e08a2c', '#8a4a10'],
};

let seq = 0;

/**
 * 0127: o especialista com cara própria, no mesmo espírito do mascote do Mako — um robozinho em SVG com volume, que respira,
 * pisca, olha para o cursor, acende a antena quando está pensando e sorri (^ ^) quando acaba de responder. As animações
 * (`sp-*`) ficam no styles.scss global, pelo mesmo motivo das do Mako.
 */
@Component({
  selector: 'app-specialist-avatar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'sp-avatar',
    '[class.sp-avatar--thinking]': "mood() === 'thinking'",
    '[class.sp-avatar--happy]': "mood() === 'happy'",
    '[class.sp-avatar--still]': '!animated()',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.--sp-x]': 'lookX()',
    '[style.--sp-y]': 'lookY()',
    '[attr.aria-hidden]': 'true',
  },
  template: `
    <svg viewBox="0 0 120 120" class="spv" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient [attr.id]="id('shell')" cx="36%" cy="28%" r="80%">
          <stop offset="0" [attr.stop-color]="tone()[0]" />
          <stop offset=".55" [attr.stop-color]="tone()[1]" />
          <stop offset="1" [attr.stop-color]="tone()[2]" />
        </radialGradient>
        <linearGradient [attr.id]="id('visor')" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#1b1f2a" />
          <stop offset="1" stop-color="#0c0f16" />
        </linearGradient>
        <radialGradient [attr.id]="id('glow')" cx="50%" cy="50%" r="50%">
          <stop offset="0" [attr.stop-color]="tone()[0]" stop-opacity=".95" />
          <stop offset="1" [attr.stop-color]="tone()[0]" stop-opacity="0" />
        </radialGradient>
      </defs>
      <ellipse class="spv__shadow" cx="60" cy="113" rx="30" ry="4.5" />
      <g class="spv__body">
        <line class="spv__stem" x1="60" y1="22" x2="60" y2="10" [attr.stroke]="tone()[1]" />
        <circle class="spv__halo" cx="60" cy="8" r="9" [attr.fill]="url('glow')" />
        <circle class="spv__bulb" cx="60" cy="8" r="4.5" [attr.fill]="tone()[0]" />
        <rect class="spv__ear" x="8" y="52" width="10" height="22" rx="5" [attr.fill]="tone()[2]" />
        <rect class="spv__ear" x="102" y="52" width="10" height="22" rx="5" [attr.fill]="tone()[2]" />
        <rect x="14" y="20" width="92" height="84" rx="30" [attr.fill]="url('shell')" />
        <ellipse cx="44" cy="34" rx="22" ry="9" fill="#fff" opacity=".28" />
        <rect x="24" y="42" width="72" height="44" rx="18" [attr.fill]="url('visor')" />
        <g class="spv__face">
          <g class="spv__eyes">
            <rect class="spv__eye" x="41" y="55" width="11" height="15" rx="5.5" [attr.fill]="tone()[0]" />
            <rect class="spv__eye" x="68" y="55" width="11" height="15" rx="5.5" [attr.fill]="tone()[0]" />
          </g>
          <g class="spv__smile" [attr.stroke]="tone()[0]">
            <path d="M40 66 Q46.5 56 53 66" /><path d="M67 66 Q73.5 56 80 66" />
          </g>
          <path class="spv__mouth" d="M53 76 Q60 81 67 76" [attr.stroke]="tone()[0]" />
        </g>
      </g>
      <g class="spv__dots" [attr.fill]="tone()[0]"><circle cx="96" cy="16" r="4" /><circle cx="106" cy="8" r="4" /><circle cx="116" cy="0" r="4" /></g>
    </svg>
  `,
  styles: [`
    :host { display: inline-block; position: relative; flex: none; line-height: 0; }
    .spv { width: 100%; height: 100%; overflow: visible; }
    .spv__shadow { fill: rgba(0, 0, 0, .28); }
    .spv__stem { stroke-width: 4; stroke-linecap: round; }
    .spv__halo { opacity: .55; }
    .spv__face { transform: translate(calc(var(--sp-x, 0) * 5px), calc(var(--sp-y, 0) * 3px)); transition: transform .25s ease-out; }
    .spv__smile, .spv__mouth { fill: none; stroke-width: 4; stroke-linecap: round; }
    .spv__smile { opacity: 0; }
    .spv__dots { opacity: 0; }
    :host(.sp-avatar--happy) .spv__eyes { opacity: 0; }
    :host(.sp-avatar--happy) .spv__smile { opacity: 1; }
    :host(.sp-avatar--thinking) .spv__face { transform: translate(3px, -3px); }
    :host(.sp-avatar--thinking) .spv__dots { opacity: 1; }
  `],
})
export class SpecialistAvatarComponent implements OnInit {
  readonly size = input(32);
  readonly kind = input<SpecialistKind>('case');
  readonly mood = input<SpecialistMood>('idle');
  readonly animated = input(true);
  readonly followPointer = input(true);

  readonly tone = computed(() => TONES[this.kind()] ?? TONES.case);
  readonly lookX = signal(0);
  readonly lookY = signal(0);

  private readonly uid = `spv${++seq}`;
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);

  id(name: string): string { return `${this.uid}-${name}`; }
  url(name: string): string { return `url(#${this.id(name)})`; }

  ngOnInit(): void {
    if (!this.animated() || !this.followPointer() || typeof window === 'undefined') return;
    this.zone.runOutsideAngular(() => {
      let raf = 0;
      const onMove = (e: PointerEvent) => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          const r = this.host.nativeElement.getBoundingClientRect();
          const dx = (e.clientX - (r.left + r.width / 2)) / 260;
          const dy = (e.clientY - (r.top + r.height / 2)) / 260;
          this.lookX.set(Math.max(-1, Math.min(1, dx)));
          this.lookY.set(Math.max(-1, Math.min(1, dy)));
        });
      };
      window.addEventListener('pointermove', onMove, { passive: true });
      this.destroy.onDestroy(() => { window.removeEventListener('pointermove', onMove); cancelAnimationFrame(raf); });
    });
  }
}
