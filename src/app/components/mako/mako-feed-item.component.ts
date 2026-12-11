import { Component, DestroyRef, ElementRef, afterNextRender, afterRenderEffect, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { CodeRefHostDirective } from '../code-ref/code-ref-host.directive';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PlanMarkdownPipe } from '../execution-plan/plan-markdown.pipe';
import { GitDiffViewerComponent } from '../git-diff-viewer/git-diff-viewer';
import { ConfirmDialogComponent } from '../confirmDialog/confirmDialog.component';
import { MakoService, PrRef } from '../../services/mako.service';
import { MakoFeedItem, ageText, arrivalTip, countdown, dateBadge, iconOf, liveTitle, toneOf, whyText } from '../../services/mako.logic';
import { RoleService } from '../../services/role.service';

type PrWidget = { type: 'pr'; prId?: number | null; repository: string; number: number; url: string; title: string; source: string; target: string; card?: string | null; author?: string; autoMerge?: string | null };

/**
 * 0123: um item do feed do Mako, no jeito do Muse — ícone grande à esquerda, título, texto curto, o cartão (contagem
 * regressiva, card, PR, espera, execução) e a linha de ações (curtir, Discutir, Vamos lá!, idade, ⓘ por que está aqui). No PR,
 * as ações rápidas de quem revisa: Ver diff, Revisar com IA, Aprovar e Mesclar (as duas últimas, clique da pessoa e confirmação).
 */
@Component({
  selector: 'app-mako-feed-item',
  standalone: true,
  imports: [MatIconModule, MatTooltipModule, MatButtonModule, PlanMarkdownPipe, GitDiffViewerComponent, CodeRefHostDirective],
  template: `
    @let i = item();
    <article class="mfi" [class.mfi--compact]="compact()" [class.mfi--done]="!!i.resolvedAt" [class.mfi--new]="!i.readAt && !i.resolvedAt"
             [attr.data-tone]="tone()">
      <span class="mfi__icon" aria-hidden="true"><mat-icon>{{ icon() }}</mat-icon>
        @if (i.bumps > 0 && !i.resolvedAt) { <span class="mfi__back" matTooltip="Voltou para a frente: continua relevante"><mat-icon>replay</mat-icon></span> }
      </span>
      <div class="mfi__main" [appCodeRefHost]="i.card ?? ''">
        <!-- No compacto, o texto longo fica em 3 linhas: o botão "ver mais" abre e fecha (o texto continua selecionável);
             parado sobre o botão, o texto inteiro aparece na dica. -->
        <div class="mfi__read" [class.mfi__read--open]="expanded()">
          <h3 class="mfi__title">{{ title() }}</h3>
          @if (i.body) { <div class="mfi__body" #body [innerHTML]="i.body | planMarkdown:'case'"></div> }
          <!-- O Mako leu o card/PR inteiro e resumiu o que estão pedindo e o que você faz (no compacto, junto do "ver mais"). -->
          @if (i.digest) {
            <div class="mfi__digest">
              <span class="mfi__digest-head"><mat-icon>auto_awesome</mat-icon>Resumo do Mako</span>
              <div class="mfi__digest-text" #digest [innerHTML]="i.digest | planMarkdown:'case'"></div>
            </div>
          } @else if (i.digestPending && !i.resolvedAt) {
            <div class="mfi__digest mfi__digest--pending" role="status"><mat-icon>auto_awesome</mat-icon>O Mako está lendo e vai resumir aqui…</div>
          }
        </div>
        @if (compact() && long()) {
          <button type="button" class="mfi__more" (click)="toggleMore()" [attr.aria-expanded]="expanded()"
                  [matTooltip]="expanded() ? '' : plain()" matTooltipClass="plan-tooltip" matTooltipShowDelay="350">
            {{ expanded() ? 'ver menos' : 'ver mais' }}<mat-icon>{{ expanded() ? 'expand_less' : 'expand_more' }}</mat-icon>
          </button>
        }

        @if (widget(); as w) {
          @switch (w.type) {
            @case ('countdown') {
              @let b = badge(); @let c = left();
              <div class="mfw mfw--countdown" [class.mfw--soon]="c.soon">
                <div class="mfw__date"><span class="mfw__month">{{ b.month }}</span><b>{{ b.day }}</b><small>{{ b.weekday }}</small></div>
                <div class="mfw__text">
                  <b>{{ $any(w).title || i.title }}</b>
                  @if ($any(w).subtitle) { <span>{{ $any(w).subtitle }}</span> }
                  <span class="mfw__left">{{ c.lead }} @if (c.value) { <strong>{{ c.value }}</strong> } {{ c.tail }}</span>
                </div>
              </div>
            }
            @case ('card') {
              <button type="button" class="mfw mfw--card" (click)="openCard($any(w).card)">
                <mat-icon>view_kanban</mat-icon>
                <span><b>#{{ $any(w).card }}</b> {{ $any(w).state || '' }}
                  @if ($any(w).sla) { · <em [attr.data-level]="$any(w).sla.level">SLA {{ $any(w).sla.text }}</em> }</span>
                <mat-icon class="mfw__go">chevron_right</mat-icon>
              </button>
            }
            @case ('wait') {
              <button type="button" class="mfw mfw--card" #waitBtn (click)="openItem(waitBtn, $any(w).item)">
                <mat-icon>pending_actions</mat-icon>
                <span>Item <b>#{{ $any(w).item }}</b> · sub-tarefa #{{ $any(w).task }} · desde {{ since($any(w).since) }}</span>
                <mat-icon class="mfw__go">chevron_right</mat-icon>
              </button>
            }
            @case ('pr') {
              @let pr = $any(w);
              <div class="mfw mfw--pr">
                <div class="mfw__pr-head">
                  <mat-icon>merge_type</mat-icon>
                  <a [href]="pr.url" target="_blank" rel="noopener"><b>{{ repo(pr.repository) }} #{{ pr.number }}</b></a>
                  <span class="mfw__branch">{{ pr.source }} → {{ pr.target }}</span>
                  @if (pr.card) { <button type="button" class="mfw__cardlink" (click)="openCard(pr.card)">#{{ pr.card }}</button> }
                  @if (pr.author) { <span class="mfw__author"><mat-icon>person</mat-icon>{{ pr.author }}</span> }
                  @if (!pr.prId) { <span class="mfw__gh" matTooltip="Aberto direto no GitHub (fora do PRMake)">GitHub</span> }
                  @if (autoMerge() ?? pr.autoMerge) { <span class="mfw__auto" matTooltip="Mescla sozinho quando as regras da branch forem cumpridas"><mat-icon>bolt</mat-icon>auto-merge</span> }
                </div>
                <div class="mfw__pr-actions">
                  <button mat-stroked-button type="button" (click)="toggleDiff(pr)" [disabled]="busy()"><mat-icon>difference</mat-icon>{{ diffOpen() ? 'Fechar diff' : 'Ver diff' }}</button>
                  <button mat-stroked-button type="button" (click)="discuss.emit(i)" [disabled]="busy()"><mat-icon>auto_awesome</mat-icon>Revisar com IA</button>
                  @if (canReview()) {
                    <button mat-stroked-button type="button" class="mfw__approve" (click)="approve(pr)" [disabled]="busy()"><mat-icon>check_circle</mat-icon>Aprovar</button>
                    <button mat-flat-button type="button" class="mfw__merge" (click)="merge(pr)" [disabled]="busy()"><mat-icon>call_merge</mat-icon>Mesclar</button>
                    <button mat-stroked-button type="button" (click)="toggleAutoMerge(pr)" [disabled]="busy()"
                            [matTooltip]="(autoMerge() ?? pr.autoMerge) ? 'Desligar o auto-merge' : 'Mesclar sozinho quando aprovado e com os checks em dia (o botão do GitHub)'">
                      <mat-icon>bolt</mat-icon>{{ (autoMerge() ?? pr.autoMerge) ? 'Tirar auto-merge' : 'Auto-merge' }}</button>
                  }
                </div>
                @if (diffOpen()) {
                  <div class="mfw__diff">
                    @if (diff(); as d) { <app-git-diff-viewer [commitData]="d"></app-git-diff-viewer> }
                    @else if (diffError()) { <span class="mfw__err">{{ diffError() }}</span> }
                    @else { <span class="mfw__loading">Abrindo o diff…</span> }
                  </div>
                }
              </div>
            }
            @case ('run') {
              <div class="mfw mfw--run" [attr.data-status]="$any(w).status">
                <mat-icon>{{ $any(w).status === 'failed' ? 'error_outline' : 'task_alt' }}</mat-icon>
                <span>{{ $any(w).status === 'failed' ? 'Não deu certo' : 'Feito' }}@if ($any(w).model) { · {{ $any(w).model }} }</span>
              </div>
            }
            @case ('cards') {
              <ul class="mfw mfw--list">
                @for (c of $any(w).items; track c.card) { <li><button type="button" (click)="openCard(c.card)"><b>#{{ c.card }}</b> {{ c.title }}</button></li> }
              </ul>
            }
          }
        }

        <footer class="mfi__actions">
          <button type="button" class="mfi__act" [class.mfi__act--on]="i.liked" (click)="like()" [attr.aria-pressed]="i.liked"
                  [attr.aria-label]="i.liked ? 'Descurtir' : 'Curtir'"
                  [matTooltip]="i.liked ? 'Você curtiu — o Mako traz mais disso' : 'Curtir (o Mako aprende com isso)'">
            <mat-icon>{{ i.liked ? 'favorite' : 'favorite_border' }}</mat-icon>
          </button>
          <button type="button" class="mfi__act" (click)="discuss.emit(i)" matTooltip="Conversar com o Mako sobre isto" aria-label="Discutir com o Mako">
            <mat-icon>chat_bubble_outline</mat-icon><span>Discutir</span>
          </button>
          @if (i.action && widget()?.type !== 'pr' && (i.kind !== 'suggestion' || i.status === 'open')) {
            <button type="button" class="mfi__act mfi__act--go" (click)="go.emit(i)" matTooltip="O Mako faz isso agora" aria-label="Vamos lá: o Mako faz isso agora">
              <mat-icon>auto_fix_high</mat-icon><span>Vamos lá!</span>
            </button>
          }
          @if (i.kind === 'suggestion' && i.status === 'accepted') { <span class="mfi__status">Aceita</span> }
          @if (i.resolvedAt) { <span class="mfi__status">Resolvido</span> }
          <span class="mfi__spacer"></span>
          @if (!i.readAt && !i.resolvedAt) {
            <!-- 0127: marcar como lido (a bolinha roxa some) -->
            <button type="button" class="mfi__act mfi__act--read" (click)="markRead()" matTooltip="Marcar como lido" aria-label="Marcar como lido">
              <mat-icon>done_all</mat-icon>
            </button>
          }
          <!-- 0133: a hora em que chegou — idade com minutos, ao vivo; parado em cima, a data e a hora completas. -->
          <span class="mfi__age" tabindex="0" [matTooltip]="arrival()" matTooltipClass="plan-tooltip" [attr.aria-label]="arrival()">{{ age() }}</span>
          <button type="button" class="mfi__act mfi__act--info" [matTooltip]="why()" matTooltipClass="plan-tooltip" aria-label="Por que isto está aqui">
            <mat-icon>info_outline</mat-icon>
          </button>
          <button type="button" class="mfi__act mfi__act--x" (click)="dismiss()" matTooltip="Tirar do feed (não volta)" aria-label="Tirar do feed">
            <mat-icon>close</mat-icon>
          </button>
        </footer>
      </div>
    </article>
  `,
  styles: [`
    :host { display: block; }
    .mfi { display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 14px; padding: 18px 4px; border-bottom: 1px solid var(--cc-border, rgb(var(--ink-rgb) / .08)); }
    .mfi--compact { grid-template-columns: 40px minmax(0, 1fr); gap: 10px; padding: 12px 2px; }
    .mfi--done { opacity: .62; }
    .mfi__icon { position: relative; width: 56px; height: 56px; border-radius: 16px; display: grid; place-items: center;
      background: linear-gradient(145deg, color-mix(in srgb, var(--mfi-tone) 34%, var(--lt-2b3038, #2b3038)), color-mix(in srgb, var(--mfi-tone) 12%, var(--lt-1d2127, #1d2127)));
      box-shadow: inset 0 1px 0 rgb(var(--ink-rgb) / .14), 0 6px 14px rgb(var(--shade-rgb, 0 0 0) / calc(.35 * var(--shade-k, 1))); color: color-mix(in srgb, var(--mfi-tone) 80%, #fff); }
    .mfi--compact .mfi__icon { width: 40px; height: 40px; border-radius: 12px; }
    .mfi__icon mat-icon { font-size: 30px; width: 30px; height: 30px; }
    .mfi--compact .mfi__icon mat-icon { font-size: 22px; width: 22px; height: 22px; }
    .mfi[data-tone='urgent'] { --mfi-tone: var(--lt-ff6b6b, #ff6b6b); } .mfi[data-tone='high'] { --mfi-tone: var(--lt-ffb454, #ffb454); }
    .mfi[data-tone='idea'] { --mfi-tone: var(--lt-bc8cff, #bc8cff); } .mfi[data-tone='done'] { --mfi-tone: var(--lt-6e7681, #6e7681); } .mfi[data-tone='calm'] { --mfi-tone: var(--lt-58a6ff, #58a6ff); }
    .mfi__back { position: absolute; right: -6px; bottom: -6px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center;
      background: var(--lt-ffb454, #ffb454); color: var(--lt-1b1f24, #1b1f24); box-shadow: 0 0 0 2px var(--surface-1, var(--lt-262b33, #262b33)); }
    .mfi__back mat-icon { font-size: 13px !important; width: 13px !important; height: 13px !important; }
    .mfi__main { min-width: 0; }
    .mfi__title { margin: 0 0 4px; font-size: 16.5px; font-weight: 700; line-height: 1.3; color: var(--mat-sys-on-surface); }
    .mfi--compact .mfi__title { font-size: 14px; }
    .mfi--new .mfi__title::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 7px; border-radius: 50%; background: var(--lt-bc8cff, #bc8cff); vertical-align: 2px; }
    .mfi__body { font-size: 14.5px; line-height: 1.5; color: color-mix(in srgb, var(--mat-sys-on-surface) 86%, transparent); overflow-wrap: anywhere; }
    .mfi--compact .mfi__body { font-size: 13px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    /* 0127: ver mais / ver menos */
    .mfi--compact .mfi__read--open .mfi__body { display: block; -webkit-line-clamp: unset; overflow: visible; }
    .mfi__more { display: inline-flex; align-items: center; gap: 2px; margin-top: 4px; padding: 2px 6px 2px 0; border: 0; border-radius: 6px; background: none; cursor: pointer;
      font: inherit; font-size: 12.5px; font-weight: 600; color: var(--ds-accent); }
    .mfi__more:hover { text-decoration: underline; }
    .mfi__more:focus-visible { outline: 2px solid color-mix(in srgb, var(--ds-accent) 70%, transparent); outline-offset: 1px; }
    .mfi__more mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .mfi__body :is(p, ul) { margin: 0 0 6px; } .mfi__body a { color: var(--lt-58a6ff, #58a6ff); }
    .mfi__digest { margin-top: 8px; padding: 9px 12px 10px; border-radius: 12px; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere;
      background: color-mix(in srgb, var(--ds-accent, #bc8cff) 9%, transparent); border: 1px solid color-mix(in srgb, var(--ds-accent, #bc8cff) 22%, transparent);
      color: var(--mat-sys-on-surface); }
    .mfi__digest-head { display: flex; align-items: center; gap: 5px; margin-bottom: 3px; font-size: 11.5px; font-weight: 700; letter-spacing: .02em;
      text-transform: uppercase; color: var(--ds-accent, #bc8cff); }
    .mfi__digest mat-icon { font-size: 15px; width: 15px; height: 15px; flex: none; }
    /* O resumo chega por innerHTML (sem o atributo do componente): ::ng-deep só dentro do bloco. */
    .mfi__digest-text ::ng-deep :is(p, ul, ol) { margin: 0 0 6px; }
    .mfi__digest-text ::ng-deep > :last-child { margin-bottom: 0; }
    .mfi__digest-text ::ng-deep a { color: var(--lt-58a6ff, #58a6ff); }
    .mfi__digest--pending { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ds-text-2); border-style: dashed;
      background: linear-gradient(100deg, transparent 20%, color-mix(in srgb, var(--ds-accent, #bc8cff) 12%, transparent) 50%, transparent 80%);
      background-size: 220% 100%; animation: live-shimmer 2.4s linear infinite; }
    .mfi__digest--pending mat-icon { color: var(--ds-accent, #bc8cff); }
    .mfi--compact .mfi__digest { font-size: 13px; padding: 7px 10px 8px; }
    .mfi--compact .mfi__read:not(.mfi__read--open) .mfi__digest-text { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
    @media (prefers-reduced-motion: reduce) { .mfi__digest--pending { animation: none; } }

    .mfw { margin: 10px 0 4px; border-radius: 16px; border: 1px solid rgb(var(--ink-rgb) / .1); background: linear-gradient(160deg, var(--lt-2b3138, #2b3138), var(--lt-22272e, #22272e));
      position: relative; overflow: hidden; color: var(--mat-sys-on-surface); }
    .mfw::before { content: ''; position: absolute; inset: 0 0 auto 0; height: 4px; background: linear-gradient(90deg, var(--lt-58a6ff, #58a6ff), var(--lt-bc8cff, #bc8cff)); }
    .mfw--countdown { display: flex; gap: 16px; align-items: center; padding: 16px; }
    .mfw--countdown.mfw--soon::before { background: linear-gradient(90deg, var(--lt-ff8f6b, #ff8f6b), var(--lt-ff6b9a, #ff6b9a)); }
    .mfw__date { flex: none; width: 64px; border-radius: 12px; overflow: hidden; text-align: center; background: var(--lt-1b1f24, #1b1f24); box-shadow: 0 2px 6px rgb(var(--shade-rgb, 0 0 0) / calc(.4 * var(--shade-k, 1))); }
    .mfw__month { display: block; padding: 3px 0; font-size: 12px; font-weight: 700; text-transform: capitalize; color: #fff; background: var(--lt-e5484d, #e5484d); }
    .mfw__date b { display: block; font-size: 30px; line-height: 1.05; font-weight: 800; padding-top: 4px; }
    .mfw__date small { display: block; padding-bottom: 5px; font-size: 11px; opacity: .7; }
    .mfw__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .mfw__text > span { font-size: 13.5px; opacity: .82; }
    .mfw__left { margin-top: 4px; font-size: 20px !important; font-weight: 700; opacity: 1 !important; color: var(--lt-3fb9a4, #3fb9a4); }
    .mfw--soon .mfw__left { color: var(--lt-ff7a6b, #ff7a6b); }
    .mfw__left strong { font-size: 30px; }
    .mfw--card { display: flex; width: 100%; align-items: center; gap: 10px; padding: 12px 14px; font: inherit; font-size: 13.5px; text-align: left; cursor: pointer; }
    .mfw--card:hover { border-color: rgb(var(--ink-rgb) / .22); }
    .mfw--card em { font-style: normal; font-weight: 600; } .mfw--card em[data-level='grave'] { color: var(--lt-ff7a6b, #ff7a6b); } .mfw--card em[data-level='attention'] { color: var(--lt-ffb454, #ffb454); }
    .mfw__go { margin-left: auto; opacity: .5; }
    .mfw--pr { padding: 12px 14px; }
    .mfw__pr-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 13.5px; }
    .mfw__pr-head a { color: var(--lt-58a6ff, #58a6ff); text-decoration: none; }
    .mfw__branch { font-family: var(--cc-mono, monospace); font-size: 12px; opacity: .8; }
    .mfw__author { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; opacity: .85; }
    .mfw__author mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .mfw__gh, .mfw__auto { display: inline-flex; align-items: center; gap: 2px; font-size: 11.5px; padding: 1px 7px; border-radius: 999px;
      background: rgb(var(--ink-rgb) / .08); color: var(--ds-text-2); }
    .mfw__auto { color: var(--lt-3fb950, #3fb950); background: color-mix(in srgb, var(--lt-3fb950, #3fb950) 14%, transparent); }
    .mfw__auto mat-icon { font-size: 14px; width: 14px; height: 14px; }
    .mfw__cardlink { border: 0; background: rgba(88,166,255,.14); color: var(--lt-79c0ff, #79c0ff); border-radius: 999px; padding: 1px 8px; cursor: pointer; font: inherit; font-size: 12px; }
    .mfw__pr-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .mfw__pr-actions button { --mdc-outlined-button-container-height: 32px; --mdc-filled-button-container-height: 32px; font-size: 13px; }
    .mfw__approve { color: var(--lt-3fb950, #3fb950) !important; }
    .mfw__merge { background: var(--lt-8957e5, #8957e5) !important; color: #fff !important; }
    .mfw__diff { margin-top: 10px; max-height: 420px; overflow: auto; border-radius: 10px; background: var(--lt-161b22, #161b22); }
    .mfw__err, .mfw__loading { display: block; padding: 12px; font-size: 13px; opacity: .8; }
    .mfw--run { display: flex; align-items: center; gap: 8px; padding: 10px 14px; font-size: 13px; }
    .mfw--run[data-status='failed'] { color: var(--lt-ff7a6b, #ff7a6b); }
    .mfw--list { list-style: none; padding: 8px 10px; } .mfw--list li button { border: 0; background: none; color: inherit; font: inherit; font-size: 13px; cursor: pointer; padding: 3px 4px; text-align: left; }

    .mfi__actions { display: flex; align-items: center; gap: 4px; margin-top: 8px; }
    .mfi__act { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 8px; border: 0; border-radius: 10px; background: none;
      color: var(--mat-sys-on-surface); font: inherit; font-size: 14.5px; cursor: pointer; opacity: .9; }
    .mfi__act:hover { background: rgb(var(--ink-rgb) / .06); opacity: 1; }
    .mfi__act mat-icon { font-size: 22px; width: 22px; height: 22px; }
    .mfi__act--on { color: var(--lt-ff6b9a, #ff6b9a); }
    /* 0127: ações claras — rótulo numa linha, foco visível, "Vamos lá!" como botão de verdade */
    .mfi__act { white-space: nowrap; flex: none; color: var(--ds-text-2); opacity: 1; transition: background-color .15s ease, color .15s ease, transform .1s ease; }
    .mfi__act:hover { color: var(--ds-text-1); }
    .mfi__act:active { transform: scale(.95); }
    .mfi__act:focus-visible { outline: 2px solid color-mix(in srgb, var(--ds-accent) 70%, transparent); outline-offset: 1px; }
    .mfi__act--go { height: 32px; padding: 0 12px; margin-left: 4px; border-radius: 999px; font-weight: 650; color: var(--ds-text-1);
      background: var(--ds-grad-accent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ds-accent) 35%, transparent); }
    .mfi__act--go mat-icon { color: var(--ds-accent); }
    .mfi__act--info, .mfi__act--x { color: var(--ds-text-3); }
    .mfi__act--read { color: var(--ds-accent); }
    .mfi__age { white-space: nowrap; flex: none; }
    .mfi--compact .mfi__act { height: 32px; padding: 0 7px; font-size: 13px; gap: 5px; }
    .mfi--compact .mfi__act mat-icon { font-size: 19px; width: 19px; height: 19px; }
    .mfi--compact .mfi__act--go { padding: 0 11px; }
    .mfi--compact .mfi__actions { gap: 2px; flex-wrap: nowrap; }
    .mfi__act--go { font-weight: 600; }
    .mfi__act--go mat-icon { color: var(--lt-d2a8ff, #d2a8ff); }
    .mfi__act--x, .mfi__act--info { padding: 0 4px; opacity: .55; }
    .mfi__act--x mat-icon, .mfi__act--info mat-icon { font-size: 19px; width: 19px; height: 19px; }
    .mfi__spacer { flex: 1; }
    .mfi__age { font-size: 13px; opacity: .55; }
    .mfi__status { font-size: 12px; padding: 1px 8px; border-radius: 999px; background: rgb(var(--ink-rgb) / .08); opacity: .8; }
    @media (max-width: 576px) {
      .mfi { grid-template-columns: 44px minmax(0, 1fr); gap: 10px; }
      .mfi__icon { width: 44px; height: 44px; border-radius: 13px; } .mfi__icon mat-icon { font-size: 24px; width: 24px; height: 24px; }
      .mfi__act span { display: none; } .mfi__act--go span { display: inline; }
    }
  `]
})
export class MakoFeedItemComponent {
  readonly item = input.required<MakoFeedItem>();
  readonly compact = input(false);
  /** Discutir / Revisar com IA → a conversa com o Mako sobre o item. */
  readonly discuss = output<MakoFeedItem>();
  /** Vamos lá! → o Mako faz a ação do item. */
  readonly go = output<MakoFeedItem>();

  private mako = inject(MakoService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private snack = inject(MatSnackBar);
  private roles = inject(RoleService);
  private dialog = inject(MatDialog);

  readonly widget = computed(() => this.item().widget ?? null);
  readonly icon = computed(() => iconOf(this.item()));
  readonly tone = computed(() => toneOf(this.item()));
  readonly why = computed(() => whyText(this.item()));
  /** 0133: idade de quando chegou (com minutos), andando com o relógio da tela. */
  readonly age = computed(() => ageText(this.item().createdAt, this.mako.now()));
  readonly arrival = computed(() => arrivalTip(this.item()));
  readonly title = computed(() => liveTitle(this.item(), this.mako.now()));
  readonly badge = computed(() => dateBadge(String((this.widget() as { at?: string })?.at ?? '')));
  readonly left = computed(() => {
    const w = this.widget() as { at?: string; end?: string | null } | null;
    return countdown(String(w?.at ?? ''), this.mako.now(), w?.end);
  });
  /** Auto-merge ligado/desligado agora (antes de o feed reler). */
  readonly autoMerge = signal<string | null | undefined>(undefined);
  readonly canReview = computed(() => this.roles.has('admin') || this.roles.has('support'));

  private readonly refHost = viewChild(CodeRefHostDirective);
  readonly busy = signal(false);
  readonly diffOpen = signal(false);
  /** 0127: "ver mais" no compacto (o botão abre e fecha). */
  readonly expanded = signal(false);
  readonly plain = computed(() => [this.item().title, plainText(this.item().body ?? ''), plainText(this.item().digest ?? '')].filter(Boolean).join('\n\n'));
  /** Medido na tela: o texto passou das 3 linhas do compacto (ou já está aberto). */
  readonly long = signal(false);
  private readonly bodyEl = viewChild<ElementRef<HTMLElement>>('body');
  private readonly digestEl = viewChild<ElementRef<HTMLElement>>('digest');
  private readonly measure = afterRenderEffect(() => {
    this.item(); this.compact();
    if (!this.compact() || this.expanded()) return;
    const cut = (el?: HTMLElement) => !!el && el.scrollHeight > el.clientHeight + 2;
    this.long.set(cut(this.bodyEl()?.nativeElement) || cut(this.digestEl()?.nativeElement));
  });

  constructor() {
    // 0133: apareceu na tela (60% visível por ~1 s) = lido. Fica no lugar até a próxima abertura do feed.
    const host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof IntersectionObserver === 'undefined') return;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const io = new IntersectionObserver((entries) => {
        const visible = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.6) && document.visibilityState === 'visible';
        if (timer) { clearTimeout(timer); timer = null; }
        const i = this.item();
        if (!visible || i.readAt || i.resolvedAt) return;
        timer = setTimeout(() => this.mako.markSeen(this.item().id), 1000);
      }, { threshold: [0, 0.6, 1] });
      io.observe(host);
      destroy.onDestroy(() => { io.disconnect(); if (timer) clearTimeout(timer); });
    });
  }

  toggleMore(): void {
    this.expanded.update((v) => !v);
  }
  readonly diff = signal<unknown | null>(null);
  readonly diffError = signal<string | null>(null);

  like(): void {
    this.mako.like(this.item().id, !this.item().liked).subscribe({ error: () => this.snack.open('Não consegui curtir agora.', 'Ok', { duration: 3000 }) });
  }

  dismiss(): void {
    this.mako.remove(this.item().id).subscribe({ error: () => this.snack.open('Não consegui tirar do feed agora — o item voltou.', 'Ok', { duration: 3000 }) });
  }

  markRead(): void {
    this.mako.markRead(this.item().id).subscribe({ error: () => this.snack.open('Não consegui marcar como lido agora.', 'Ok', { duration: 3000 }) });
  }

  /** 0124: o card abre no modal do card (o mesmo da Bancada e da Mesa) — sem sair da tela. */
  async openCard(card: string): Promise<void> {
    if (!card) return;
    if (/^E\d+$/i.test(card)) { void this.router.navigate(['/auth/desk'], { queryParams: { epic: card.slice(1) } }); return; }
    const { openDevOpsCardDialog } = await import('../devops/devops-card-dialog.component');
    openDevOpsCardDialog(this.dialog, { cardId: card, context: 'workbench' });
  }

  /** 0124: o item de trabalho abre no popover do item (o mesmo da conversa). */
  openItem(anchor: HTMLElement, number: number): void {
    if (number) this.refHost()?.openWorkItemAt(anchor, number);
  }

  since(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  repo(full: string): string {
    return full.includes('/') ? full.slice(full.lastIndexOf('/') + 1) : full;
  }

  async toggleDiff(pr: PrWidget): Promise<void> {
    if (this.diffOpen()) { this.diffOpen.set(false); return; }
    this.diffOpen.set(true);
    if (this.diff()) return;
    this.diffError.set(null);
    try {
      const params = new HttpParams().set('base', pr.target).set('head', pr.source).set('repository', pr.repository);
      this.diff.set(await firstValueFrom(this.http.get(`${environment.apiUrl}GitHub/compare`, { params })));
    } catch (e: any) {
      this.diffError.set(e?.error?.error ?? 'Não consegui abrir o diff agora.');
    }
  }

  async approve(pr: PrWidget): Promise<void> {
    if (!await this.confirm('Aprovar o PR', `Aprovar o PR ${this.repo(pr.repository)} #${pr.number} no GitHub com a sua conta?`)) return;
    this.run(this.mako.approvePr(this.ref(pr)), 'PR aprovado.');
  }

  async merge(pr: PrWidget): Promise<void> {
    if (!await this.confirm('Mesclar o PR',
      `Mesclar o PR ${this.repo(pr.repository)} #${pr.number} (${pr.source} → ${pr.target}) com a sua conta? O GitHub confere a proteção da branch.`)) return;
    this.run(this.mako.mergePr(this.ref(pr)), 'PR mesclado.');
  }

  /** 0133: liga/desliga o auto-merge no GitHub (a integração de quem clica). */
  toggleAutoMerge(pr: PrWidget): void {
    const on = !(this.autoMerge() ?? pr.autoMerge);
    this.busy.set(true);
    this.mako.autoMergePr(this.ref(pr), on).subscribe({
      next: () => { this.busy.set(false); this.autoMerge.set(on ? 'merge' : null); this.snack.open(on ? 'Auto-merge ligado: o GitHub mescla quando estiver pronto.' : 'Auto-merge desligado.', 'Ok', { duration: 4000 }); },
      error: (e) => { this.busy.set(false); this.snack.open(e?.error?.error ?? 'O GitHub recusou o auto-merge.', 'Ok', { duration: 7000 }); }
    });
  }

  private ref(pr: PrWidget): PrRef {
    return { repository: pr.repository, number: pr.number, prId: pr.prId ?? null };
  }

  private confirm(title: string, message: string): Promise<boolean> {
    return firstValueFrom(this.dialog.open(ConfirmDialogComponent, { data: { title, description: message, labelCancel: 'Cancelar', labelConfirm: title }, width: '420px' }).afterClosed()).then((ok) => !!ok);
  }

  private run(obs: import('rxjs').Observable<unknown>, ok: string): void {
    this.busy.set(true);
    obs.subscribe({
      next: () => { this.busy.set(false); this.snack.open(ok, 'Ok', { duration: 4000 }); this.mako.loadFeed().catch(() => undefined); },
      error: (e) => { this.busy.set(false); this.snack.open(e?.error?.error ?? 'O GitHub recusou — confira o PR.', 'Ok', { duration: 6000 }); }
    });
  }
}

/** Texto do markdown sem marcação, para a dica. */
function plainText(md: string): string {
  return md.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`>#]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
}
