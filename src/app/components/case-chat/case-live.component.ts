import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { CaseLiveDraft } from '../../services/case-chat-store.service';
import { ExecutionRequest } from '../execution-plan/execution-queue.model';
import { PlanMarkdownPipe } from '../execution-plan/plan-markdown.pipe';
import { MakoAvatarComponent } from '../mako/mako-avatar.component';
import { liveSteps, liveWaiting, elapsedText } from './case-live.logic';

/**
 * 0124: o especialista/Mako "do outro lado" — enquanto responde, um balão com o avatar animado. Sem texto ainda: o que está
 * fazendo agora (a atividade do executor), os passos já feitos (✓) e há quanto tempo; na fila, o motivo da espera (sem
 * máquina ligada, por exemplo). Com o texto chegando (rascunho em tempo real): ele "digitando", com o cursor piscando. A
 * mensagem gravada no fim substitui o balão. As animações (`live-*`) ficam no styles.scss global.
 */
@Component({
  selector: 'app-case-live',
  standalone: true,
  imports: [MatIconModule, PlanMarkdownPipe, MakoAvatarComponent],
  template: `
    @let d = draft();
    <div class="cl" [class.cl--typing]="!!d?.text" [class.cl--queued]="waiting()" role="status" aria-live="polite">
      <span class="cl__av">
        @if (mako()) { <app-mako-avatar [size]="compact() ? 28 : 34" [mood]="d?.text ? 'happy' : 'thinking'" [followPointer]="false"></app-mako-avatar> }
        @else { <span class="cl__orb"><mat-icon>psychology</mat-icon></span> }
      </span>
      <div class="cl__bubble">
        <div class="cl__head">
          <b>{{ name() }}</b>
          <span class="cl__state">
            @if (d?.text) { está escrevendo }
            @else if (waiting()) { na fila }
            @else { {{ current() }} }
          </span>
          <span class="cl__dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="cl__time">{{ elapsed() }}</span>
        </div>
        @if (d?.text) {
          <div class="cl__text"><span [innerHTML]="d!.text | planMarkdown:'case'"></span><span class="cl__caret" aria-hidden="true"></span></div>
        } @else if (waiting()) {
          <div class="cl__wait">{{ waitText() }}</div>
        } @else if (steps().length) {
          <ol class="cl__steps">
            @for (s of steps(); track s.key) {
              <li [class.done]="s.done"><mat-icon>{{ s.done ? 'check_circle' : 'motion_photos_on' }}</mat-icon><span>{{ s.label }}</span></li>
            }
          </ol>
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .cl { display: flex; align-items: flex-start; gap: 8px; padding: 6px 0 2px; animation: live-in .28s ease both; }
    .cl__av { flex: none; padding-top: 2px; }
    .cl__orb { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; color: #fff;
      background: radial-gradient(circle at 35% 30%, #9a7bff, #5b3fd0); animation: live-orb 1.8s ease-in-out infinite; }
    .cl__orb mat-icon { font-size: 17px; width: 17px; height: 17px; }
    .cl__bubble { position: relative; min-width: 0; max-width: min(560px, 100%); padding: 8px 12px 9px; border-radius: 4px 14px 14px 14px;
      background: var(--surface-3, #212730); border: 1px solid color-mix(in srgb, #bc8cff 26%, transparent); overflow: hidden; }
    .cl__bubble::before { content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit;
      background: linear-gradient(100deg, transparent 20%, color-mix(in srgb, #bc8cff 12%, transparent) 50%, transparent 80%);
      background-size: 220% 100%; animation: live-shimmer 2.4s linear infinite; }
    .cl--typing .cl__bubble::before { animation-duration: 1.4s; }
    .cl__head { display: flex; align-items: center; gap: 6px; font-size: 12.5px; }
    .cl__head b { font-size: 12.5px; }
    .cl__state { opacity: .78; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .cl__time { margin-left: auto; font-size: 11px; opacity: .5; font-variant-numeric: tabular-nums; }
    .cl__dots { display: inline-flex; gap: 3px; }
    .cl__dots i { width: 5px; height: 5px; border-radius: 50%; background: #d2a8ff; animation: live-dot 1.2s ease-in-out infinite; }
    .cl__dots i:nth-child(2) { animation-delay: .15s; } .cl__dots i:nth-child(3) { animation-delay: .3s; }
    .cl__text { margin-top: 4px; font-size: 13.5px; line-height: 1.5; overflow-wrap: anywhere; }
    .cl__text :is(p, ul, ol) { margin: 0 0 6px; }
    .cl__text > span:first-child > :last-child { display: inline; }
    .cl__caret { display: inline-block; width: 7px; height: 1.05em; margin-left: 2px; vertical-align: -2px; border-radius: 2px;
      background: #d2a8ff; animation: live-caret 1s steps(2, start) infinite; }
    .cl__wait { margin-top: 4px; font-size: 12.5px; opacity: .8; }
    .cl__steps { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
    .cl__steps li { display: flex; align-items: center; gap: 6px; font-size: 12px; opacity: .9; animation: live-in .25s ease both; }
    .cl__steps li span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cl__steps li.done { opacity: .55; }
    .cl__steps mat-icon { flex: none; font-size: 15px; width: 15px; height: 15px; color: #d2a8ff; }
    .cl__steps li:not(.done) mat-icon { animation: live-spin 1.6s linear infinite; }
    .cl__steps li.done mat-icon { color: #56d364; }
    .cl--queued .cl__bubble { border-style: dashed; }
    .cl--queued .cl__dots i { background: #8b949e; }
    @media (prefers-reduced-motion: reduce) { .cl, .cl *, .cl__bubble::before { animation: none !important; } }
  `]
})
export class CaseLiveComponent {
  readonly run = input<ExecutionRequest | null>(null);
  readonly draft = input<CaseLiveDraft | null>(null);
  readonly name = input('Especialista');
  readonly mako = input(false);
  readonly compact = input(false);

  /** Relógio do "há 12 s" (só enquanto o balão está na tela). */
  private readonly now = signal(Date.now());

  readonly waiting = computed(() => liveWaiting(this.run()));
  readonly steps = computed(() => liveSteps(this.run(), this.compact() ? 3 : 5));
  readonly current = computed(() => {
    const r = this.run();
    return r?.currentActivity?.label ? lower(r.currentActivity.label) : 'pensando';
  });
  readonly waitText = computed(() => this.run()?.waitReason || 'Começa assim que a sua máquina pegar o pedido.');
  readonly elapsed = computed(() => {
    const r = this.run();
    const from = this.draft()?.at ?? Date.parse(r?.startedAt ?? r?.claimedAt ?? r?.createdAt ?? '');
    return elapsedText(from, this.now());
  });

  constructor() {
    const t = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }
}

function lower(label: string): string {
  return label.length > 1 && label[0] === label[0].toUpperCase() && label[1] === label[1].toLowerCase()
    ? label[0].toLowerCase() + label.slice(1)
    : label;
}
