import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  OnInit,
  computed,
  inject,
  input,
  signal
} from '@angular/core';

/** Estado do mascote: parado, com novidade (agitado), pensando (respondendo) ou feliz (acabou de responder). */
export type MakoMood = 'idle' | 'excited' | 'thinking' | 'happy';

let seq = 0;

/**
 * Mascote do Mako — tubarãozinho de pelúcia com capuz, em SVG com volume (gradientes e brilho). Os olhos seguem o cursor,
 * ele pisca sozinho e vira o rosto de um lado para o outro (deslocando olhos, bochechas e boca como num giro em 3D). Os
 * @keyframes ficam no styles.scss global (prefixo `mako-`): no build de produção o keyframe do componente ganha prefixo e
 * o `animation:` nem sempre.
 */
@Component({
  selector: 'app-mako-avatar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'mako-avatar',
    '[class.mako-avatar--excited]': "mood() === 'excited'",
    '[class.mako-avatar--thinking]': "mood() === 'thinking'",
    '[class.mako-avatar--happy]': "mood() === 'happy'",
    '[class.mako-avatar--still]': '!animated()',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.--mk-yaw]': 'yaw()',
    '[style.--mk-pitch]': 'pitch()',
    '[attr.aria-hidden]': 'true'
  },
  template: `
    <svg viewBox="0 0 200 200" class="mk" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient [attr.id]="id('hood')" cx="38%" cy="30%" r="75%">
          <stop offset="0" stop-color="#b9d3ea" />
          <stop offset="0.45" stop-color="#7fa6c9" />
          <stop offset="1" stop-color="#3f6488" />
        </radialGradient>
        <radialGradient [attr.id]="id('face')" cx="45%" cy="38%" r="70%">
          <stop offset="0" stop-color="#fffaf3" />
          <stop offset="0.7" stop-color="#f6e6d3" />
          <stop offset="1" stop-color="#e2c9ae" />
        </radialGradient>
        <radialGradient [attr.id]="id('fin')" cx="35%" cy="35%" r="80%">
          <stop offset="0" stop-color="#9dbfdd" />
          <stop offset="1" stop-color="#456b90" />
        </radialGradient>
        <radialGradient [attr.id]="id('gloss')" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#fff" stop-opacity=".75" />
          <stop offset="1" stop-color="#fff" stop-opacity="0" />
        </radialGradient>
        <radialGradient [attr.id]="id('cheek')" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#ff8fa3" stop-opacity=".85" />
          <stop offset="1" stop-color="#ff8fa3" stop-opacity="0" />
        </radialGradient>
      </defs>

      <ellipse class="mk__shadow" cx="100" cy="186" rx="52" ry="8" />

      <g class="mk__body">
        <!-- nadadeiras (bracinhos) -->
        <path class="mk__arm mk__arm--l" d="M40 140 C18 146 14 166 30 170 C42 172 52 160 56 150 Z" [attr.fill]="url('fin')" />
        <path class="mk__arm mk__arm--r" d="M160 140 C182 146 186 166 170 170 C158 172 148 160 144 150 Z" [attr.fill]="url('fin')" />

        <g class="mk__head">
          <!-- barbatana dorsal -->
          <path class="mk__fin" d="M92 44 C96 18 112 6 128 4 C120 18 118 34 122 50 Z" [attr.fill]="url('fin')" />
          <!-- capuz -->
          <path class="mk__hood"
                d="M100 36 C152 36 182 74 182 116 C182 156 150 180 100 180 C50 180 18 156 18 116 C18 74 48 36 100 36 Z"
                [attr.fill]="url('hood')" />
          <ellipse class="mk__gloss" cx="70" cy="64" rx="34" ry="20" [attr.fill]="url('gloss')" />

          <g class="mk__face">
            <ellipse class="mk__opening" cx="100" cy="120" rx="56" ry="48" [attr.fill]="url('face')" />
            <!-- dentinhos do capuz -->
            <g class="mk__teeth">
              <path d="M56 98 l6 9 l5 -12 Z" />
              <path d="M68 86 l5 11 l7 -11 Z" />
              <path d="M84 78 l4 12 l8 -11 Z" />
              <path d="M101 75 l3 12 l8 -10 Z" />
              <path d="M117 78 l2 12 l9 -9 Z" />
              <path d="M132 85 l1 12 l9 -7 Z" />
              <path d="M144 96 l-1 12 l8 -5 Z" />
            </g>
            <g class="mk__features">
              <ellipse class="mk__cheek" cx="68" cy="134" rx="13" ry="9" [attr.fill]="url('cheek')" />
              <ellipse class="mk__cheek" cx="132" cy="134" rx="13" ry="9" [attr.fill]="url('cheek')" />
              <g class="mk__eyes">
                <g class="mk__eye">
                  <ellipse class="mk__ball" cx="80" cy="118" rx="8" ry="10" />
                  <g class="mk__pupil"><circle cx="77.5" cy="114.5" r="2.8" fill="#fff" /><circle cx="82" cy="121" r="1.2" fill="#fff" opacity=".8" /></g>
                  <path class="mk__happy" d="M71 120 Q80 110 89 120" />
                </g>
                <g class="mk__eye">
                  <ellipse class="mk__ball" cx="120" cy="118" rx="8" ry="10" />
                  <g class="mk__pupil"><circle cx="117.5" cy="114.5" r="2.8" fill="#fff" /><circle cx="122" cy="121" r="1.2" fill="#fff" opacity=".8" /></g>
                  <path class="mk__happy" d="M111 120 Q120 110 129 120" />
                </g>
              </g>
              <path class="mk__mouth" d="M93 138 Q100 145 107 138" />
            </g>
          </g>
        </g>
      </g>

      <g class="mk__dots">
        <circle cx="150" cy="40" r="5" /><circle cx="166" cy="30" r="5" /><circle cx="182" cy="20" r="5" />
      </g>
    </svg>
  `,
  styles: [
    `
      :host { display: inline-block; position: relative; flex: none; line-height: 0; }
      .mk { width: 100%; height: 100%; overflow: visible; }
      .mk * { transform-box: fill-box; }
      .mk__shadow { fill: rgba(0, 0, 0, 0.22); transform-origin: center; }
      .mk__body { transform-origin: 50% 100%; }
      .mk__head {
        transform-origin: 50% 90%;
        transform: rotate(calc(var(--mk-yaw, 0) * 7deg)) translate(calc(var(--mk-yaw, 0) * 3px), calc(var(--mk-pitch, 0) * 2px));
        transition: transform 0.7s cubic-bezier(0.34, 1.4, 0.64, 1);
      }
      .mk__fin {
        transform-origin: 50% 100%;
        transform: translateX(calc(var(--mk-yaw, 0) * -6px)) skewX(calc(var(--mk-yaw, 0) * -8deg));
        transition: transform 0.7s cubic-bezier(0.34, 1.4, 0.64, 1);
      }
      .mk__gloss { transform: translateX(calc(var(--mk-yaw, 0) * -5px)); transition: transform 0.7s ease; }
      .mk__face {
        transform-origin: center;
        transform: translate(calc(var(--mk-yaw, 0) * 7px), calc(var(--mk-pitch, 0) * 4px))
          scaleX(calc(1 - (var(--mk-yaw, 0) * var(--mk-yaw, 0)) * 0.08));
        transition: transform 0.7s cubic-bezier(0.34, 1.4, 0.64, 1);
      }
      .mk__features {
        transform: translate(calc(var(--mk-yaw, 0) * 4px), calc(var(--mk-pitch, 0) * 3px));
        transition: transform 0.7s cubic-bezier(0.34, 1.4, 0.64, 1);
      }
      .mk__teeth path { fill: #fff; stroke: var(--lt-d9dde3, #d9dde3); stroke-width: 0.8; stroke-linejoin: round; }
      .mk__ball { fill: var(--lt-23262d, #23262d); }
      .mk__eye { transform-origin: center; }
      .mk__pupil {
        transform: translate(calc(var(--mk-yaw, 0) * 2.4px), calc(var(--mk-pitch, 0) * 2.4px));
        transition: transform 0.25s ease-out;
      }
      .mk__happy { fill: none; stroke: var(--lt-23262d, #23262d); stroke-width: 4; stroke-linecap: round; opacity: 0; }
      .mk__mouth { fill: none; stroke: var(--lt-6b4a3a, #6b4a3a); stroke-width: 3; stroke-linecap: round; }
      .mk__arm { transform-origin: 80% 20%; }
      .mk__arm--r { transform-origin: 20% 20%; }
      .mk__dots { opacity: 0; fill: var(--lt-9a8cff, #9a8cff); }

      :host(.mako-avatar--blink) .mk__eye { transform: scaleY(0.08); transition: transform 0.07s ease-in; }
      :host(.mako-avatar--happy) .mk__ball,
      :host(.mako-avatar--happy) .mk__pupil { opacity: 0; }
      :host(.mako-avatar--happy) .mk__happy { opacity: 1; }
      :host(.mako-avatar--thinking) .mk__dots { opacity: 1; }
      :host(.mako-avatar--still) .mk__head,
      :host(.mako-avatar--still) .mk__face,
      :host(.mako-avatar--still) .mk__features,
      :host(.mako-avatar--still) .mk__fin { transition: none; }
    `
  ]
})
export class MakoAvatarComponent implements OnInit {
  /** Tamanho em px (quadrado). */
  readonly size = input(56);
  readonly mood = input<MakoMood>('idle');
  /** Segue o cursor, pisca e olha em volta (desligado = desenho parado). */
  readonly animated = input(true);
  /** Segue o cursor pela página toda (falso = só olha em volta sozinho). */
  readonly followPointer = input(true);

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly uid = `mk${++seq}`;

  readonly yaw = signal(0);
  readonly pitch = signal(0);
  readonly id = (name: string) => `${this.uid}-${name}`;
  readonly url = (name: string) => `url(#${this.uid}-${name})`;
  readonly thinking = computed(() => this.mood() === 'thinking');

  private lastPointerAt = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];

  ngOnInit(): void {
    if (!this.animated() || prefersReducedMotion()) return;
    this.zone.runOutsideAngular(() => {
      this.scheduleBlink();
      this.scheduleLook();
      if (this.followPointer()) {
        let frame = 0;
        const onMove = (e: PointerEvent) => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            this.lookAtPoint(e.clientX, e.clientY);
          });
        };
        document.addEventListener('pointermove', onMove, { passive: true });
        this.destroyRef.onDestroy(() => {
          document.removeEventListener('pointermove', onMove);
          if (frame) cancelAnimationFrame(frame);
        });
      }
    });
    this.destroyRef.onDestroy(() => this.timers.forEach(clearTimeout));
  }

  /** Vira o rosto para um ponto da tela (coordenadas do viewport). */
  lookAtPoint(x: number, y: number): void {
    const r = (this.host.nativeElement as HTMLElement).getBoundingClientRect();
    if (!r.width) return;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    this.lastPointerAt = Date.now();
    this.zone.run(() => {
      this.yaw.set(clamp((x - cx) / 420, -1, 1));
      this.pitch.set(clamp((y - cy) / 360, -1, 1));
    });
  }

  private scheduleBlink(): void {
    const wait = 2200 + Math.random() * 3800;
    this.later(() => {
      this.blink();
      // às vezes pisca duas vezes
      if (Math.random() < 0.25) this.later(() => this.blink(), 260);
      this.scheduleBlink();
    }, wait);
  }

  private blink(): void {
    const el = this.host.nativeElement as HTMLElement;
    el.classList.add('mako-avatar--blink');
    this.later(() => el.classList.remove('mako-avatar--blink'), 130);
  }

  /** Sem o cursor por perto, olha em volta: vira o rosto para um lado, depois para o outro, e volta ao centro. */
  private scheduleLook(): void {
    const wait = 2600 + Math.random() * 3400;
    this.later(() => {
      if (Date.now() - this.lastPointerAt > 2500) {
        const thinking = this.mood() === 'thinking';
        const yaw = thinking ? 0.55 : Math.random() < 0.3 ? 0 : (Math.random() * 2 - 1) * 0.85;
        const pitch = thinking ? -0.7 : (Math.random() * 2 - 1) * 0.4;
        this.zone.run(() => {
          this.yaw.set(yaw);
          this.pitch.set(pitch);
        });
      }
      this.scheduleLook();
    }, wait);
  }

  private later(fn: () => void, ms: number): void {
    const t = setTimeout(() => {
      this.timers = this.timers.filter((x) => x !== t);
      fn();
    }, ms);
    this.timers.push(t);
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  } catch {
    return false;
  }
}
