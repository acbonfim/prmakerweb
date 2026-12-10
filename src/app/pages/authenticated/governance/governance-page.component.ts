import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { GOV_TABS, GovTab, GovernanceStore, PRMAKE_CHAT_TABS, SMART_VIEWS, STANDARDS_VIEWS, SmartView, StandardsView } from './governance.store';
import { MODE_HINT, MODE_LABEL } from '../../../services/governance/governance.model';
import { GovPeriod, PERIODS } from '../../../services/governance/governance.logic';
import { GovOverviewComponent } from './tabs/gov-overview.component';
import { GovUsersComponent } from './tabs/gov-users.component';
import { GovCardsComponent } from './tabs/gov-cards.component';
import { GovTasksComponent } from './tabs/gov-tasks.component';
import { GovAuditComponent } from './tabs/gov-audit.component';
import { GovRulesComponent } from './tabs/gov-rules.component';
import { GovHooksComponent } from './tabs/gov-hooks.component';
import { GovSettingsComponent } from './tabs/gov-settings.component';
import { GovMakoComponent } from './tabs/gov-mako.component';
import { GovStandardsComponent } from './tabs/gov-standards.component';
import { GovLessonsComponent } from './tabs/gov-lessons.component';
import { GovSkillsComponent } from './tabs/gov-skills.component';
import { GovSmartComponent } from './tabs/gov-smart.component';
import { CaseCompactComponent } from '../../../components/case-chat/case-compact.component';
import { PRMAKE_CHAT_KEY } from '../../../components/case-chat/case-chat.model';
import { CaseChatStore } from '../../../services/case-chat-store.service';

/** 0112: a conversa do Especialista do PRMake ao lado das abas Skills e Ações inteligentes (recolhida fica guardada). */
const PRMAKE_CHAT_HIDDEN_KEY = 'gov.prmake-chat.hidden';

function readFlag(key: string): boolean {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}

function writeFlag(key: string, on: boolean): void {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* sem storage */ }
}

/**
 * Governança do PRMake (0098, admin): casca com as abas internas (aba na query `?aba=`), o filtro de período
 * compartilhado e o selo do modo global (desligada / monitorando / aplicando). Cada aba carrega só quando aberta.
 */
@Component({
  selector: 'app-governance-page',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatIconModule, MatTooltipModule, GovOverviewComponent, GovUsersComponent, GovCardsComponent, GovTasksComponent,
    GovAuditComponent, GovRulesComponent, GovStandardsComponent, GovLessonsComponent, GovSkillsComponent, GovSmartComponent, GovHooksComponent,
    GovSettingsComponent, CaseCompactComponent, GovMakoComponent],
  providers: [GovernanceStore],
  templateUrl: './governance-page.component.html',
  styleUrls: ['./governance-shared.css', './governance-page.component.css'],
})
export class GovernancePageComponent {
  readonly store = inject(GovernanceStore);
  private readonly route = inject(ActivatedRoute);
  private readonly caseStore = inject(CaseChatStore);

  readonly tabs = GOV_TABS;
  readonly periods = PERIODS;
  readonly current = computed(() => GOV_TABS.find((t) => t.key === this.store.tab()) ?? GOV_TABS[0]);
  /** A aderência dos padrões (0101) usa o período; o resto da aba não. */
  readonly usesPeriod = computed(() => this.current().usesPeriod || (this.store.tab() === 'padroes' && this.store.standardsView() === 'aderencia'));
  readonly modeLabel = computed(() => {
    const m = this.store.mode();
    return m ? MODE_LABEL[m] : '…';
  });
  readonly modeHint = computed(() => {
    const m = this.store.mode();
    return m ? `Modo global: ${MODE_LABEL[m]}. ${MODE_HINT[m]} Clique para mudar.` : 'Lendo o modo global…';
  });

  // ── 0112: Especialista do PRMake ──────────────────────────────────────────────────────────────
  readonly prmakeKey = PRMAKE_CHAT_KEY;
  /** A aba atual mostra a conversa (Skills e Ações inteligentes). */
  readonly chatTab = computed(() => PRMAKE_CHAT_TABS.includes(this.store.tab()));
  readonly chatHidden = signal(readFlag(PRMAKE_CHAT_HIDDEN_KEY));
  readonly chatShown = computed(() => this.chatTab() && !this.chatHidden());
  readonly chatUnread = computed(() => (this.chatTab() ? this.caseStore.status(PRMAKE_CHAT_KEY)().unread : 0));

  setChatHidden(on: boolean): void {
    this.chatHidden.set(on);
    writeFlag(PRMAKE_CHAT_HIDDEN_KEY, on);
  }

  constructor() {
    const sub = this.route.queryParamMap.subscribe((q) => {
      const aba = q.get('aba') as GovTab | null;
      this.store.tab.set(GOV_TABS.some((t) => t.key === aba) ? aba! : 'visao-geral');
      const card = Number(q.get('card'));
      this.store.selectedCard.set(Number.isInteger(card) && card > 0 ? card : null);
      this.store.selectedUser.set(q.get('usuario') || null);
      const vista = q.get('vista') as StandardsView | null;
      this.store.standardsView.set(STANDARDS_VIEWS.some((v) => v.key === vista) ? vista! : 'catalogo');
      this.store.selectedStandard.set(q.get('padrao') || null);
      // 0112: Skills (skill/arquivo) e Ações inteligentes (vista/ação/ferramenta).
      this.store.selectedSkill.set(q.get('skill') || null);
      this.store.selectedSkillFile.set(q.get('arquivo') || null);
      const smart = q.get('vista') as SmartView | null;
      this.store.smartView.set(SMART_VIEWS.some((v) => v.key === smart) ? smart! : 'acoes');
      this.store.selectedAction.set(q.get('acao') || null);
      this.store.selectedTool.set(q.get('ferramenta') || null);
      this.store.selectedFlow.set(q.get('fluxo') || null);
    });
    // 0113: "Pedir ao Especialista do PRMake" (ex.: num fluxo) — mostra a conversa com o texto no campo.
    effect(() => {
      const ask = this.store.prmakeAsk();
      if (!ask) return;
      untracked(() => {
        this.caseStore.room(PRMAKE_CHAT_KEY).draft.text = ask.text;
        this.setChatHidden(false);
        setTimeout(() => {
          const box = document.querySelector<HTMLTextAreaElement>('aside.gov-chat textarea');
          if (!box) return;
          box.value = ask.text;
          box.focus();
          box.setSelectionRange(ask.text.length, ask.text.length);
        }, 60);
      });
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    this.store.loadSettings();
  }

  setTab(t: GovTab): void {
    if (t !== this.store.tab()) this.store.go(t);
  }

  setPeriod(p: GovPeriod): void {
    this.store.period.set(p);
  }
}
