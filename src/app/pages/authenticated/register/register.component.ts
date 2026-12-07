import { UsageTrackerService } from '../../../services/usage/usage-tracker.service';
import { TeamsService } from '../../../services/teams.service';
import {ChangeDetectorRef, Component, DestroyRef, effect, ElementRef, inject, OnDestroy, OnInit, signal, untracked, ViewChild} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { MatInputModule } from '@angular/material/input';
import {MatTooltipModule} from '@angular/material/tooltip';
import {FormsModule} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {HttpClient} from '@angular/common/http';
import {ActivatedRoute, Router} from '@angular/router';
import {MatDialog} from '@angular/material/dialog';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {MatSnackBar, MatSnackBarModule} from '@angular/material/snack-bar';
import {LoadingBarModule, LoadingBarService} from '@ngx-loading-bar/core';
import {SelectButtonModule} from 'primeng/selectbutton';
import {InputGroupModule} from 'primeng/inputgroup';
import {InputGroupAddonModule} from 'primeng/inputgroupaddon';
import {ButtonModule} from 'primeng/button';
import {MenuModule} from 'primeng/menu';
import {InputNumberModule} from 'primeng/inputnumber';
import {LMarkdownEditorModule} from 'ngx-markdown-editor';
import {AutoCompleteModule} from 'primeng/autocomplete';
import {MatFormFieldModule} from '@angular/material/form-field';
import {UserService} from '../../../services/UserService.service';
import {environment} from '../../../../environments/environment';
import {DialogTemplateComponent} from '../../../components/dialog-template/dialog-template.component';
import {DialogPrompt, DialogPromptData} from '../../../components/dialog-prompt/dialog-prompt';
import {StorageService} from '../../../services/storage.service';
import {GlobalService} from '../../../services/global.service';
import {Subscription, firstValueFrom} from 'rxjs';
import {tap} from 'rxjs/internal/operators/tap';
import {GdsService} from '../../../services/gds.service';
import {WsService} from '../../../services/ws.service';
import {JsonPipe} from '@angular/common';
import {AuthService} from '../../../services/auth.service';
import {CardTimelineComponent} from '../../../components/card-timeline/card-timeline.component';
import { CaseCompactComponent } from '../../../components/case-chat/case-compact.component';
import { CaseChatStore } from '../../../services/case-chat-store.service';
import { GuidedTourService } from '../../../components/guided-tour/guided-tour.service';
import { PR_SCREEN_TOUR } from '../../../components/guided-tour/pr-screen.tour';
import { PR_DEPRECATION_TOUR } from '../../../components/guided-tour/pr-deprecation.tour';
import { TourHost } from '../../../components/guided-tour/tour.model';
import { TourHelpDialogComponent, TourHelpData, TourHelpResult } from '../../../components/guided-tour/tour-help-dialog.component';
import {ExecutionPlanComponent, PlanHeadline} from '../../../components/execution-plan/execution-plan.component';
import {InfoFact} from '../../../components/pr-info-card/pr-info-card.component';
import {CardAlertBarComponent} from '../../../components/card-alert-bar/card-alert-bar.component';
import { openDevOpsCardDialog } from '../../../components/devops/devops-card-dialog.component';
import {HandoverDialogComponent} from '../../../components/handover-dialog/handover-dialog.component';
import {CardFull} from '../../../components/card-details-dialog/card-full.model';
import {marked} from 'marked';
import {CardPanelComponent} from '../../../components/card-panel/card-panel.component';
import {PrInfoCardComponent} from '../../../components/pr-info-card/pr-info-card.component';
import {PanelPopoverButtonComponent} from '../../../components/panel-popover-button/panel-popover-button.component';
import {GithubPrListComponent} from '../../../components/github-pr-list/github-pr-list.component';
import {UserIntegrationService} from '../../../services/user-integration.service';
import {MyIntegrationsDialogComponent} from '../../../components/my-integrations-dialog/my-integrations-dialog.component';
import {OpenPrDialogComponent, OpenPrDialogData} from '../../../components/open-pr-dialog/open-pr-dialog.component';
import {GithubPullRequest, PullRequestService} from '../../../services/pull-request.service';
import {CardPrSnapshot, CardPrStateService} from '../../../services/card-pr-state.service';
import {TabsService} from '../../../services/tabs.service';
import {RepoOption} from '../../../interfaces/RepoOption';
import {DevOpsActionsMenuComponent} from '../../../components/devops-actions-menu/devops-actions-menu.component';
import {SmartActionsMenuComponent} from '../../../components/smart-actions-menu/smart-actions-menu.component';
import {GithubActionsMenuComponent} from '../../../components/github-actions-menu/github-actions-menu.component';
import {ActionToolbarComponent, ToolbarItemDirective} from '../../../components/action-toolbar/action-toolbar.component';
import {SummaryDialogComponent, SummaryDialogData} from '../../../components/summary-dialog/summary-dialog.component';
import {CardSituationService, shortDateTime, situationAgo, situationDate, situationMeta} from '../../../components/card-situation/card-situation.service';

/** Evento e grupo do tempo real da configuração de PR (em sincronia com o backend). */
const PULLREQUEST_CONFIG_GROUP = 'pullrequest-config';
const PULLREQUEST_CONFIG_EVENT = 'pullRequestConfigUpdated';

/**
 * Tempo real do card aberto (PullRequestRealTimeEvents no backend): registro salvo e PRs do
 * GitHub abertos/atualizados/com status novo — pela tela, por outro usuário ou pela skill gerar-prmake.
 */
const PULLREQUEST_CARD_EVENT = 'pullRequestCardUpdated';
/** Vigia dos PRs abertos (0025): consulta o GitHub por baixo dos panos e só redesenha se o status mudar. */
const PR_WATCH_INTERVAL_MS = 45_000;
const pullRequestCardGroup = (card: string) => `pullrequest:${card.trim()}`;

type MobileTab = 'prs' | 'plan' | 'timeline';
const MOBILE_TAB_KEY = 'prmake.pr-mobile-tab';

/** "Validar em QA" → "validar em QA" (só a 1ª letra; siglas ficam). */
function lowerFirst(text: string): string {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

function loadMobileTab(): MobileTab {
  try {
    const v = localStorage.getItem(MOBILE_TAB_KEY);
    if (v === 'prs' || v === 'plan' || v === 'timeline') return v;
  } catch { /* sem storage */ }
  return 'plan';
}

@Component({
  selector: 'app-register',
  templateUrl: './register.component.html',
  styleUrls: ['./register.component.css'],
  providers: [HttpClient],
  standalone: true,
  imports: [
    MatCardModule,
    MatButtonModule,
    MatInputModule,
    MatDividerModule,
    MatTooltipModule,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    LoadingBarModule,
    SelectButtonModule,
    InputGroupModule,
    InputGroupAddonModule,
    ButtonModule,
    MenuModule,
    InputNumberModule,
    JsonPipe,
    AutoCompleteModule,
    MatFormFieldModule,
    CardTimelineComponent,
    CaseCompactComponent,
    ExecutionPlanComponent,
    CardAlertBarComponent,
    CardPanelComponent,
    PrInfoCardComponent,
    PanelPopoverButtonComponent,
    GithubPrListComponent,
    DevOpsActionsMenuComponent,
    SmartActionsMenuComponent,
    GithubActionsMenuComponent,
    ActionToolbarComponent,
    ToolbarItemDirective
  ]
})
export class RegisterComponent implements OnInit, OnDestroy {

  @ViewChild(CardTimelineComponent) timeline?: CardTimelineComponent;
  /** Plano de execução da skill analisar-bug (feature 0023). */
  @ViewChild(ExecutionPlanComponent) executionPlan?: ExecutionPlanComponent;

  /** Descrição/root cause compartilhados com modal, popovers e IA (fonte da verdade dos editores). */
  readonly prState = inject(CardPrStateService);
  /** 0075/F4: situação do card (cache alimentado pelo cartão do plano + tempo real). */
  private readonly situationService = inject(CardSituationService);
  /** Integrações de uso pessoal (feature 0002): com pendência, a tela fica bloqueada. */
  readonly integrations = inject(UserIntegrationService);
  /** Pedido de aprovação no Teams (0007): o botão da lista de PRs depende deste status. */
  private teams = inject(TeamsService);
  private prService = inject(PullRequestService);

  cardFull: CardFull | null = null;
  isCardDetailsLoading = false;

  environmentName = 'development';
  template:any = null;
  pullRequest:any = {};
  urlBase = environment.apiUrl;
  isTemplateLoading = false;
  isPullRequestLoading = false;
  // Enquanto as configurações (branches p/ PR e repositórios) do plugin não chegam,
  // mostramos skeletons no mesmo estilo shimmer da linha do tempo.
  isConfigLoading = true;
  readonly dialog = inject(MatDialog);
  private configurationService = inject(GdsService);
  userSelected: any = null;
  cardNumber: null | string = null;
  fullDescription = null;
  isAzureLoading: boolean = false;

  // Defaults do modal "Abrir PR" (branch/repositório/destino não ficam mais na tela — spec 2).
  // Guardam a última escolha feita no modal.
  branchPrefix: string = 'hotfix/';
  branchName: string = '';

  // Metadados do PR encontrado (quem abriu, quando abriu, última atualização).
  // null quando não há registro salvo — nesse caso o card de infos não aparece.
  /**
   * Bloqueia a tela enquanto houver integração pessoal pendente (GitHub/Azure com o token do
   * usuário). Status desconhecido (falha ao consultar) não bloqueia: o backend também barra (403).
   */
  get integrationsBlocked(): boolean {
    return this.integrations.status()?.ready === false;
  }

  openMyIntegrations() {
    this.dialog.open(MyIntegrationsDialogComponent, {
      width: '640px',
      maxWidth: '94vw',
      maxHeight: '90vh',
      panelClass: 'custom-dialog-container'
    });
  }

  /** A busca do registro do card falhou (a barra aparece mesmo assim, com o aviso). */
  prLoadError = false;

  /** Grupo de tempo real do card em tela (null quando nenhum card foi buscado). */
  private currentCardGroup: string | null = null;
  private resyncSub?: Subscription;
  private prWatchTimer?: ReturnType<typeof setInterval>;
  private prWatchBusy = false;

  /** Resumo do plano de execução do card (vem da seção do plano) — 0026. */
  planHeadline: PlanHeadline | null = null;

  /**
   * Celular (0043): PRs, plano e linha do tempo viram abas, uma de cada vez, e a tela rola inteira (uma
   * área de rolagem só). As três continuam montadas — o tempo real do plano/linha do tempo não para.
   */
  readonly mobileTab = signal<MobileTab>(loadMobileTab());
  @ViewChild('contentRow') private contentRowRef?: ElementRef<HTMLElement>;

  selectMobileTab(tab: MobileTab): void {
    if (this.mobileTab() === tab) return;
    this.mobileTab.set(tab);
    try { localStorage.setItem(MOBILE_TAB_KEY, tab); } catch { /* sem storage: só não lembra */ }
    // Já rolou para baixo das abas: a aba nova começa do topo, logo abaixo delas.
    const row = this.contentRowRef?.nativeElement;
    const scroller = row?.closest<HTMLElement>('.content-area');
    if (!row || !scroller) return;
    const top = scroller.scrollTop + row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    // Linha do tempo: o mais recente fica embaixo (perto de onde se escreve).
    if (tab === 'timeline') setTimeout(() => scroller.scrollTo({ top: scroller.scrollHeight }));
    else if (scroller.scrollTop > top) scroller.scrollTop = top;
  }
  private queryCardSub?: Subscription;

  /** Último card em que a lista de PRs veio com algo — rebuscar o mesmo card não esconde o painel (0077). */
  private prsSeenCard: string | null = null;

  /**
   * Painel de Pull Requests só quando o card tem PR (0077): sem PRs ele some e o plano ocupa o espaço. Durante a
   * rebusca do mesmo card a lista zera por um instante — o painel fica, para o layout não pular.
   */
  showPrsPanel(): boolean {
    const card = this.prState.cardNumber();
    if (this.prState.githubPrs().length) {
      this.prsSeenCard = card;
      return true;
    }
    const loading = this.isPullRequestLoading || this.prState.githubPrsLoading();
    return loading && !!card && this.prsSeenCard === card;
  }

  /** Aba aberta no celular: sem o painel de PRs, a aba "PRs" some e vale o plano (0077). */
  visibleTab(): MobileTab {
    const tab = this.mobileTab();
    return tab === 'prs' && !this.showPrsPanel() ? 'plan' : tab;
  }

  /**
   * Resumo do card em etiquetas no cartão do topo (0026): o que antes ficava escondido nos modais —
   * estado/coluna no DevOps, ambiente do cliente, módulo, produção/release, prioridade/severidade,
   * responsável, horas restantes, PRs, plano e resumo não técnico.
   */
  infoFacts(): InfoFact[] {
    const facts: InfoFact[] = [];
    const f = this.cardFull?.fields ?? null;
    const text = (key: string): string => {
      const v = f?.[key];
      if (v === null || v === undefined) return '';
      if (typeof v === 'object') return `${v.displayName ?? v.name ?? ''}`.trim();
      const str = `${v}`.trim();
      return str === '-' ? '' : str;
    };

    if (f) {
      const state = text('System.State');
      if (state) {
        const column = text('System.BoardColumn');
        const lane = text('System.BoardLane');
        facts.push({
          icon: 'flag', label: 'Estado no DevOps', value: state, tone: /closed|done|resolved|removed/i.test(state) ? 'ok' : 'info',
          tooltip: [column && `Coluna: ${column}`, lane && `Raia: ${lane}`, text('System.Reason')].filter(Boolean).join('\n')
        });
      }
      const env = text('Custom.Environment');
      if (env) facts.push({ icon: 'dns', label: 'Ambiente do cliente', value: env });
      const module = text('Custom.Module');
      if (module) facts.push({ icon: 'widgets', label: 'Módulo', value: module, tooltip: text('Custom.Platform') && `Plataforma: ${text('Custom.Platform')}` });
      const area = text('System.AreaPath');
      const origin = text('Custom.BugReleaseorProduction') || (/Release Management/i.test(area) ? 'Release' : /Product Development/i.test(area) ? 'Production' : '');
      if (origin) facts.push({
        icon: 'rocket_launch', label: 'Produção ou release', value: /prod/i.test(origin) ? 'Produção' : /release|regress/i.test(origin) ? 'Release' : origin,
        tooltip: area ? `Área: ${area}` : undefined
      });
      const priority = text('Microsoft.VSTS.Common.Priority');
      const severity = text('Microsoft.VSTS.Common.Severity');
      if (priority || severity) facts.push({
        icon: 'priority_high', label: 'Prioridade · severidade',
        value: [priority && `P${priority}`, severity].filter(Boolean).join(' · '),
        tone: priority === '1' || /^[12]\b/.test(severity) ? 'warn' : undefined
      });
      const assigned = text('System.AssignedTo');
      if (assigned) facts.push({ icon: 'person', label: 'Responsável no DevOps', value: assigned.replace(/\s*<.*>$/, '') });
      const remaining = Number(text('Microsoft.VSTS.Scheduling.RemainingWork'));
      if (Number.isFinite(remaining) && remaining > 0) facts.push({
        icon: 'timer', label: 'Horas restantes', value: `${remaining}h restantes`,
        tooltip: text('Microsoft.VSTS.Scheduling.OriginalEstimate') && `Estimativa original: ${text('Microsoft.VSTS.Scheduling.OriginalEstimate')}h`
      });
    }

    const prs = this.prState.githubPrs().filter((p) => p.status !== 'LEGACY');
    if (prs.length) {
      const merged = prs.filter((p) => p.status === 'MERGED').length;
      const open = prs.filter((p) => p.status === 'OPEN').length;
      facts.push({
        icon: 'merge', label: 'Pull requests', value: `${merged}/${prs.length} mesclados`,
        tone: merged === prs.length ? 'ok' : open ? 'warn' : undefined,
        tooltip: prs.map((p) => `#${p.number ?? '?'} ${p.repositoryId} → ${p.targetBranch}: ${p.status === 'MERGED' ? 'mesclado' : p.status === 'OPEN' ? 'aberto' : 'fechado'}`).join('\n')
      });
    } else if (this.prInfo && !this.prLoadError && !this.isPullRequestLoading && !this.prState.githubPrsLoading()
               && !this.prState.githubPrs().length) {
      // 0077: sem PRs o painel some — a etiqueta avisa.
      facts.push({
        icon: 'merge', label: 'Pull requests', value: 'Sem pull requests', tone: 'muted',
        tooltip: 'Nenhum pull request aberto para este card. Use Ações GitHub › Abrir PR — a seção de Pull Requests aparece quando houver um.'
      });
    }

    const plan = this.planHeadline;
    if (plan) {
      const phase = plan.phase === 'correction' ? (this.cardType === 'us' ? 'Implementação' : 'Correção') : 'Análise';
      const yours = plan.userPending ?? 0;
      const extra = yours ? ` · aguardando você (${yours})` : plan.openQuestions ? ` · ${plan.openQuestions} pergunta(s)` : plan.waiting ? ' · aguardando' : '';
      const labels: Record<string, string> = { pending: 'pendente', running: 'em andamento', paused: 'pausado', completed: 'concluído', failed: 'falhou', cancelled: 'cancelado' };
      facts.push({
        icon: 'account_tree', label: `Plano de ${phase.toLowerCase()} · ${labels[plan.status] ?? plan.status}`,
        value: plan.status === 'completed' ? `${phase} concluída` : `${phase} ${plan.done}/${plan.total}${extra}`,
        tone: plan.status === 'completed' ? 'ok' : yours || plan.openQuestions || plan.status === 'paused' ? 'warn' : plan.status === 'running' ? 'info' : 'muted',
        tooltip: yours ? 'O plano está esperando você — veja o aviso "Aguardando você" no plano de execução' : undefined
      });
    }

    // 0075/F4: "Situação: aguardando aprovação e merge · há 2 d" (mesma fonte do cartão do plano; 0076: ícone do tipo, sem emoji).
    const card = `${this.cardNumber ?? ''}`.trim();
    const situation = card ? this.situationService.situationOf(card)() : null;
    const meta = situationMeta(situation?.kind);
    if (situation && meta) {
      const scheduled = situation.kind === 'scheduled';
      const ago = scheduled ? (situation.scheduledAt ? `para ${shortDateTime(situation.scheduledAt)}` : '') : situationAgo(situation.since);
      facts.push({
        icon: meta.icon, label: 'Situação atual',
        value: `${lowerFirst(situation.title || meta.short)}${ago ? ` · ${ago}` : ''}`,
        tone: scheduled ? 'scheduled' : meta.tone === 'pending' ? 'warn' : 'info',
        tooltip: [situation.stepTitle && `${scheduled ? 'Agendado' : 'Etapa'}: ${situation.stepTitle}`, !scheduled && situation.since && `Desde ${situationDate(situation.since)}`,
          'Detalhes no cartão "Situação atual" do plano de execução'].filter(Boolean).join('\n')
      });
    }

    if (this.cardType !== 'us' && this.prInfo) {
      const publishedAt = this.pullRequest?.summaryPublishedAt as string | null | undefined;
      facts.push(publishedAt
        ? { icon: 'translate', label: 'Resumo não técnico', value: 'Resumo publicado', tone: 'ok', tooltip: `Publicado na discussion em ${new Date(publishedAt).toLocaleString('pt-BR')}` }
        : { icon: 'translate', label: 'Resumo não técnico', value: this.pullRequest?.summary ? 'Resumo não publicado' : 'Sem resumo', tone: 'muted', tooltip: 'Ações DevOps → Resumo não técnico' });
    }
    return facts;
  }

  /** Rótulo do autor na barra do card conforme o estado da busca. */
  get infoAuthorLabel(): string {
    if (this.prLoadError) return 'Não foi possível carregar o card salvo';
    if (this.prInfo && !this.prInfo.openedAt) return 'Card ainda não salvo';
    return 'Aberto por';
  }

  prInfo: {
    openedAt: string | null;
    updatedAt: string | null;
    userName: string;
    userPhoto: string | null;
  } | null = null;

  repositoryOptions: RepoOption[] = [];
  // Objeto selecionado, ou o texto digitado enquanto nenhuma opção foi escolhida.
  selectedRepositoryObj: RepoOption | string | null = null;

  justifyOptions = [
    {
      label: 'DEV',
      value: 'dev'
    }
  ]

  cardTypeOptions = [
    {
      label: 'Bug',
      value: 'bug'
    },
    {
      label: 'User Story',
      value: 'us'
    }
  ]
  configurations: any = {};




  /**
   * Habilita o botão "Limpar" assim que o usuário preencher/carregar qualquer coisa:
   * número do card, branch, descrição, root cause, descrição montada, detalhes do card
   * (DevOps) ou linha do tempo.
   */
  get hasAnythingToClear(): boolean {
    const hasText = (v: any) => typeof v === 'string' && v.trim().length > 0;
    return !!(
      this.cardNumber ||
      hasText(this.branchName) ||
      hasText(this.pullRequest?.description) ||
      hasText(this.pullRequest?.rootCause) ||
      this.fullDescription ||
      this.cardFull
    );
  }

  /**
   * Há alguma não conformidade no card carregado do DevOps? (qualquer alerta de
   * preenchimento pendente). Usado para piscar o cabeçalho e chamar a atenção.
   */
  get hasCardNonConformity(): boolean {
    const a = this.cardFull?.alerts;
    if (!a) return false;
    return !!(
      a.missingRootCause ||
      a.missingResolutionType ||
      a.missingGeneralClassification ||
      a.missingClassification ||
      a.missingBugType ||
      a.remainingNotZero
    );
  }

  private _snackBar = inject(MatSnackBar);
  private _globalService = inject(GlobalService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private tabs = inject(TabsService);
  private usage = inject(UsageTrackerService);

  /**
   * Abas internas (0065): o estado do card é um singleton, então só a aba ativa pode lê-lo/escrevê-lo. A aba que
   * sai guarda uma foto e deixa de reagir; ao voltar, devolve a foto. Sem isto, outra aba de PR sobrescreveria
   * descrição/root cause desta (e um "Salvar" gravaria o texto do outro card).
   */
  private tabIdCache = '';
  /** Id da aba desta tela (pode não existir ainda no F5, quando a tela nasce antes das abas serem restauradas). */
  private get tabId(): string {
    return this.tabIdCache ||= this.tabs.activeId();
  }
  private readonly tabActive = signal(true);
  private tabSnapshot?: CardPrSnapshot;

  constructor(
    private http: HttpClient,
    private loadingBar: LoadingBarService,
    private storageService: StorageService,
    private cdr: ChangeDetectorRef,
    private ws: WsService,
    private authService: AuthService,
  ) {
    // O estado do card é global (root): sem isto, ao sair e voltar para a tela, descrição, root
    // cause e PRs do último card reapareciam sem nenhum card buscado (feature 0022). Um card na URL
    // (?card=) é buscado de novo pelo autoSearchFromQueryParams.
    this.prState.reset();

    // Edições feitas nos painéis (aqui, no modal ou nos popovers) chegam pelo estado
    // compartilhado; espelha no modelo local usado por salvar/copiar/abrir PR.
    effect(() => {
      if (!this.tabActive()) return;
      const description = this.prState.description();
      const rootCause = this.prState.rootCause();
      untracked(() => this.onSharedContentChange(description, rootCause));
    });

    // Edição não salva: a aba não congela e pede confirmação ao fechar.
    effect(() => {
      if (!this.tabActive()) return;
      const saved = this.prState.register();
      const dirty =
        (this.prState.description() ?? '') !== (saved?.description ?? '') ||
        (this.prState.rootCause() ?? '') !== (saved?.rootCause ?? '');
      untracked(() => this.tabs.setDirty(this.tabId, dirty));
    });

    const leaving = this.tabs.leaving$.subscribe((id) => {
      // Tela ativa que ainda não sabia a aba: a que está saindo é a dela.
      if (!this.tabIdCache && this.tabActive()) this.tabIdCache = id;
      if (id !== this.tabId) return;
      this.tabSnapshot = this.prState.snapshot();
      this.tabActive.set(false);
    });
    const entered = this.tabs.entered$.subscribe((id) => {
      if (id !== this.tabId) return;
      if (this.tabSnapshot) this.prState.restore(this.tabSnapshot);
      this.tabSnapshot = undefined;
      this.tabActive.set(true);
      this.cdr.detectChanges();
    });
    inject(DestroyRef).onDestroy(() => {
      leaving.unsubscribe();
      entered.unsubscribe();
      this.tabs.setDirty(this.tabId, false);
    });
  }

  private onSharedContentChange(description: string | null, rootCause: string | null) {
    const current = this.pullRequest ?? {};
    if ((current.description ?? null) === description && (current.rootCause ?? null) === rootCause) return;

    this.pullRequest.description = description ?? undefined;
    this.pullRequest.rootCause = rootCause ?? undefined;
    this.generateFullDescriptionHandler();
    this.cdr.detectChanges();
  }

  async ngOnInit() {
    // Vigia dos PRs abertos (0025): independe das configurações da tela.
    this.prWatchTimer = setInterval(() => this.watchOpenPrs(), PR_WATCH_INTERVAL_MS);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    try {
      await Promise.all([
        firstValueFrom(this.getPullRequestConfigurations()),
      ]);

      // Agora que as configs chegaram, prossegue
      //this.getTemplateByEnvironment();

      this.userSelected = this.storageService.getAccess().user;
      console.log(this.userSelected);
      this.initAiGeneratedListener();
      this.initializeBranchConfigurations();
      this.initRealtimeConfig();

      // Status das integrações pessoais antes de buscar: com pendência a tela fica bloqueada
      // e não adianta disparar a busca (as chamadas ao GitHub/Azure dariam 403).
      if (!this.integrations.status()) await this.integrations.loadStatus();
      // Teams é opcional (0007): não bloqueia a tela, só habilita o "Pedir aprovação".
      void this.teams.loadStatus();

      // Card vindo por querystring (ex.: atalho "últimos cards" da home): já preenche
      // o número e dispara a busca, o mesmo comportamento do botão "Buscar".
      if (!this.integrationsBlocked) this.autoSearchFromQueryParams();

    } catch (error) {
      console.error('Falha ao inicializar configurações', error);
    } finally {
      // App é zoneless: sem detectChanges o skeleton ficaria preso mesmo com os dados prontos.
      this.isConfigLoading = false;
      this.cdr.detectChanges();
      // 0037: a URL muda com a tela já aberta (ex.: clique numa pendência do sino) → busca o card novo.
      this.queryCardSub ??= this.route.queryParamMap.subscribe((params) => {
        const card = params.get('card');
        if (!card || this.integrationsBlocked || card === `${this.cardNumber ?? ''}`.trim()) return;
        this.autoSearchFromQueryParams();
      });
      // 0087: a tela será desligada — o tour do aviso tem prioridade ao abrir (o tour antigo da tela não abre mais sozinho).
      setTimeout(() => { if (this.tabActive()) this.tours.autoStart(PR_DEPRECATION_TOUR, this.deprecationTourHost); }, 500);
    }


  }

  ngOnDestroy(): void {
    clearInterval(this.prWatchTimer);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.ws.removeFromGroup(PULLREQUEST_CONFIG_GROUP);
    this.ws.off(PULLREQUEST_CONFIG_EVENT, this.onPullRequestConfigUpdated);
    this.switchCardGroup(null);
    this.ws.off(PULLREQUEST_CARD_EVENT, this.onCardUpdated);
    this.resyncSub?.unsubscribe();
    this.queryCardSub?.unsubscribe();
    clearTimeout(this.focusTimer);
  }

  /**
   * Leva o card buscado para a URL (?card=), para o F5 voltar ao mesmo card (feature 0022).
   * replaceUrl: não empilha histórico a cada busca — a tela não reage a mudanças da query, então
   * voltar/avançar entre cards deixaria URL e tela diferentes.
   */
  private syncCardInUrl(card: string | null): void {
    if (!this.tabActive()) return;
    const current = this.route.snapshot.queryParamMap.get('card');
    if ((card || null) === current && !this.route.snapshot.queryParamMap.has('repositoryId')) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: card ? { card } : {},
      replaceUrl: true,
    });
  }

  /** Troca a inscrição de tempo real para o card em tela. */
  private switchCardGroup(card: string | null): void {
    const group = card ? pullRequestCardGroup(card) : null;
    if (group === this.currentCardGroup) return;
    if (this.currentCardGroup) this.ws.removeFromGroup(this.currentCardGroup);
    if (group) this.ws.addToGroup(group);
    this.currentCardGroup = group;
  }

  /**
   * Evento de tempo real do card em tela. Registro salvo → recarrega descrição/RC/autor
   * (ou avisa, se houver edição local não salva); PRs → recarrega a lista (sem ir ao GitHub).
   */
  private onCardUpdated = (payload: any): void => {
    const card = this.cardNumber?.toString();
    if (!card || payload?.cardNumber !== card.trim()) return;

    if (payload.action === 'register-saved') {
      this.reloadRegisterFromServer();
    } else if (payload.action === 'summary-saved') {
      this.applyServerSummary();
    } else if (payload.action === 'handover-saved') {
      // Só o modal de handover (se aberto) muda — ele escuta o mesmo evento (0021).
    } else {
      // Abrir PR num card ainda não salvo cria o registro no backend (ex.: skill gerar-prmake):
      // carrega o registro também, para sair do "Card ainda não salvo" (0021).
      if (payload.action === 'github-pr-opened' && !this.prState.register()?.id) this.reloadRegisterFromServer();
      this.reloadGithubPrs();
    }
  };

  /** Recarrega os PRs do card do banco (o status já foi atualizado por quem emitiu o evento). */
  private reloadGithubPrs(): void {
    const card = this.cardNumber?.toString();
    if (!card) return;
    this.prService.listGithubPrs(card, false).subscribe({
      next: (prs) => {
        if (this.prState.cardNumber() === card) this.prState.setGithubPrs(prs ?? []);
      },
      error: (e) => console.error('Falha ao recarregar os PRs do card', e),
    });
  }

  /**
   * O registro do card foi salvo em outro lugar (outro usuário, skill gerar-prmake…). Sem edição
   * local pendente, recarrega em silêncio; com edição pendente, pergunta antes de descartar.
   */
  private reloadRegisterFromServer(): void {
    // Durante a busca/salvamento desta própria tela o eco do evento é ignorado.
    if (this.isPullRequestLoading || !this.cardNumber) return;

    const saved = this.prState.register();
    const dirty =
      (this.prState.description() ?? '') !== (saved?.description ?? '') ||
      (this.prState.rootCause() ?? '') !== (saved?.rootCause ?? '');

    if (!dirty) {
      this.applyServerRegister();
      return;
    }

    const ref = this._snackBar.open('Este card foi atualizado em outro lugar. Suas alterações não salvas serão perdidas se recarregar.',
      'Recarregar', {direction : "ltr", horizontalPosition: "right", verticalPosition: "top", duration: 15000});
    ref.onAction().subscribe(() => this.applyServerRegister());
  }

  /** Resumo não técnico salvo (0011): atualiza só o resumo, sem mexer em descrição/RC em edição. */
  private applyServerSummary(): void {
    const card = this.cardNumber?.toString();
    if (!card) return;
    this.prService.getByCardNumber(card).subscribe({
      next: (response: any) => {
        if (!response || this.cardNumber?.toString() !== card) return;
        this.applySummary(response);
      },
      error: (e) => console.error('Falha ao recarregar o resumo do card', e),
    });
  }

  private applySummary(register: any): void {
    this.pullRequest.id = register.id ?? this.pullRequest.id;
    this.pullRequest.summary = register.summary ?? null;
    this.pullRequest.summaryCommentId = register.summaryCommentId ?? null;
    this.pullRequest.summaryUpdatedAt = register.summaryUpdatedAt ?? null;
    this.pullRequest.summaryPublishedAt = register.summaryPublishedAt ?? null;
    this.cdr.detectChanges();
  }

  private applyServerRegister(): void {
    const card = this.cardNumber?.toString();
    if (!card) return;
    this.prService.getByCardNumber(card).subscribe({
      next: (response) => {
        if (!response || this.cardNumber?.toString() !== card) return;
        this.pullRequest = response;
        this.prLoadError = false;
        this.loadPrAuthorInfo(response);
        this.prState.loadRegister(card, response);
        this.generateFullDescriptionHandler();
        this.cdr.detectChanges();
      },
      error: (e) => console.error('Falha ao recarregar o card', e),
    });
  }

  /**
   * Lê o card (e opcionalmente o repositório) da querystring e reproduz o clique em "Buscar":
   * preenche o número, seleciona o repositório correspondente quando informado e carrega
   * PR, detalhes do DevOps e linha do tempo daquele card.
   */
  private autoSearchFromQueryParams(): void {
    const params = this.route.snapshot.queryParamMap;
    const card = params.get('card');
    if (!card) return;

    const repositoryId = params.get('repositoryId');
    if (repositoryId) {
      const match = this.repositoryOptions.find(r => r.value === repositoryId);
      if (match) this.selectedRepositoryObj = match;
    }

    this.cardNumber = card;
    this.onCardNumberChange();
    this.cdr.detectChanges();

    // setTimeout garante que os @ViewChild (ex.: linha do tempo) já estejam resolvidos
    // antes de disparar a busca — o mesmo caminho do botão "Buscar".
    setTimeout(() => this.getPullRequestByCardNumber());

    // Atalho da home (0051): ?focus=plan|timeline|prs abre direto naquele painel. 0081: "timeline" abre a linha do
    // tempo em tela cheia (ela saiu da coluna da direita).
    const focus = params.get('focus');
    if (focus === 'timeline') setTimeout(() => this.openTimeline(document.querySelector<HTMLElement>('[data-tour="timeline"]')), 600);
    else if (focus === 'prs' || focus === 'plan') this.focusPanel(focus);
  }

  // ── 0081: tour guiado e "Como usar esta tela" ─────────────────────────────────────────────────

  private readonly tours = inject(GuidedTourService);
  readonly tourHost: TourHost = {
    hasCard: () => !!this.prState.cardNumber() && !!document.querySelector('[data-tour="case-compact"]'),
    showMobileTab: (tab) => {
      this.selectMobileTab(tab);
      this.cdr.detectChanges();
    }
  };
  /** 0087: tour do desligamento da tela — sem fases (todos os passos de uma vez; o balão central não precisa de card). */
  private readonly deprecationTourHost: TourHost = {};

  /** 0087: leva para a Bancada com o card em tela (ou em branco, sem card). */
  openWorkbench(): void {
    const card = `${this.cardNumber ?? ''}`.trim();
    void this.router.navigate(['/auth/workbench'], { queryParams: /^\d+$/.test(card) ? { card } : {} });
  }

  showDeprecationTour(): void {
    this.tours.start(PR_DEPRECATION_TOUR, this.deprecationTourHost);
  }

  openHelp(): void {
    const data: TourHelpData = { tour: PR_SCREEN_TOUR, hasCard: !!this.tourHost.hasCard?.() };
    this.dialog.open<TourHelpDialogComponent, TourHelpData, TourHelpResult>(TourHelpDialogComponent, {
      data, width: '760px', maxWidth: '96vw', autoFocus: false
    }).afterClosed().subscribe((r) => {
      if (!r) return;
      // Depois de o diálogo sair da tela (o tour não abre com diálogo aberto).
      setTimeout(() => this.tours.start(PR_SCREEN_TOUR, this.tourHost, 'from' in r ? r.from : undefined), 250);
    });
  }

  /** 0081: a linha do tempo abre em tela cheia a partir do botão ao lado do Root Cause. */
  openTimeline(origin: HTMLElement | null): void {
    this.timeline?.openFrom(origin);
  }

  private readonly caseStore = inject(CaseChatStore);

  /** Mensagens novas do Especialista do caso (contador da aba no celular). */
  caseUnread(): number {
    const card = this.prState.cardNumber();
    return card ? this.caseStore.status(card)().unread : 0;
  }

  /** Painel destacado por um atalho (0051): no celular vira a aba aberta; no desktop rola até ele e pisca a borda. */
  readonly focusedPanel = signal<MobileTab | null>(null);
  private focusTimer?: ReturnType<typeof setTimeout>;

  private focusPanel(tab: MobileTab): void {
    this.selectMobileTab(tab);
    this.focusedPanel.set(tab);
    clearTimeout(this.focusTimer);
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(tab === 'prs' ? '.pr-fields' : tab === 'plan' ? '.pr-plan' : '.pr-timeline');
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }, 300);
    this.focusTimer = setTimeout(() => { this.focusedPanel.set(null); this.cdr.detectChanges(); }, 2200);
  }

  /** Atualização em tempo real: repositórios/branches mudam para todos na tela de PR. */
  private initRealtimeConfig(): void {
    this.ws.startConnection();
    this.ws.addToGroup(PULLREQUEST_CONFIG_GROUP);
    this.ws.on(PULLREQUEST_CONFIG_EVENT, this.onPullRequestConfigUpdated);
    this.ws.on(PULLREQUEST_CARD_EVENT, this.onCardUpdated);
    this.resyncSub = this.ws._resynced.subscribe(this.onRealtimeResynced);
  }

  /** Voltou para a aba: confere os PRs na hora (o merge pode ter acontecido enquanto estava fora). */
  private onVisibilityChange = (): void => {
    if (!document.hidden) this.watchOpenPrs();
  };

  /**
   * Vigia dos PRs abertos (0025): com a aba visível e algum PR ainda aberto, pergunta ao backend o status
   * no GitHub (cache de 1 min lá) sem skeleton nem spinner, e só troca a lista se algo mudou. Quando muda, o
   * backend também avisa as outras telas e o plano de execução do card pelo tempo real.
   */
  private watchOpenPrs(): void {
    const card = this.cardNumber?.toString();
    if (!card || !this.tabActive() || document.hidden || this.prWatchBusy || this.isPullRequestLoading || this.prState.githubPrsLoading()) return;
    const current = this.prState.githubPrs();
    if (!current.some((pr) => pr.status === 'OPEN')) return;

    this.prWatchBusy = true;
    this.prService.listGithubPrs(card, true, false).subscribe({
      next: (prs) => {
        this.prWatchBusy = false;
        if (this.prState.cardNumber() !== card || !prs) return;
        const signature = (list: GithubPullRequest[]) => list.map((p) => `${p.id}:${p.status}:${p.isDraft}`).sort().join('|');
        if (signature(prs) !== signature(this.prState.githubPrs())) this.prState.setGithubPrs(prs);
      },
      error: () => { this.prWatchBusy = false; }
    });
  }

  /**
   * A conexão de tempo real voltou depois de cair: os eventos da queda se perderam, então recarrega
   * o que eles atualizariam (configurações, registro — respeitando edição não salva — e PRs).
   */
  private onRealtimeResynced = (): void => {
    this.onPullRequestConfigUpdated();
    if (this.cardNumber) {
      this.reloadRegisterFromServer();
      this.reloadGithubPrs();
    }
  };

  private onPullRequestConfigUpdated = (): void => {
    firstValueFrom(this.getPullRequestConfigurations())
      .then(() => this.reapplyPullRequestConfigurations())
      .catch((e) => console.error('Falha ao atualizar configurações em tempo real', e));
  };

  /** Re-aplica repositórios/branches preservando a seleção atual do usuário quando possível. */
  private reapplyPullRequestConfigurations(): void {
    const prevRepoValue = typeof this.selectedRepositoryObj === 'string'
      ? this.selectedRepositoryObj
      : this.selectedRepositoryObj?.value ?? null;
    const prevEnv = this.environmentName;

    const activeBranchsStr = this.configurations.PullRequest?.ActiveBranchs;
    if (activeBranchsStr) {
      try {
        const rawBranches = eval(activeBranchsStr);
        this.justifyOptions = rawBranches.map((branch: any) => ({
          label: branch.label,
          value: branch.branchName
        }));
        if (prevEnv && this.justifyOptions.length > 0 &&
            !this.justifyOptions.some((o: any) => o.value === prevEnv)) {
          this.environmentName = this.justifyOptions[0].value;
        }
      } catch (error) {
        console.error('Erro ao processar ActiveBranchs:', error);
      }
    }

    const activeRepositoriesStr = this.configurations.PullRequest?.ActiveRepositories;
    if (activeRepositoriesStr) {
      try {
        this.repositoryOptions = JSON.parse(activeRepositoriesStr);
        const stillThere = prevRepoValue
          ? this.repositoryOptions.find(r => r.value === prevRepoValue)
          : undefined;
        this.selectedRepositoryObj =
          stillThere ?? (this.repositoryOptions.length > 0 ? this.repositoryOptions[0] : null);
      } catch (error) {
        console.error('Erro ao processar ActiveRepositories:', error);
      }
    }

    this.cdr.detectChanges();
  }

  initializeBranchConfigurations(){
    const activeBranchsStr = this.configurations.PullRequest.ActiveBranchs;
    if (activeBranchsStr) {
      try {
        const rawBranches = eval(activeBranchsStr);
        this.justifyOptions = rawBranches.map((branch: any) => ({
          label: branch.label,
          value: branch.branchName
        }));
        this.cdr.detectChanges();
      } catch (error) {
        console.error('Erro ao processar ActiveBranchs:', error);
      }
    }

    const activeRepositoriesStr = this.configurations.PullRequest.ActiveRepositories;
    if (activeRepositoriesStr) {
      try {
        this.repositoryOptions = JSON.parse(activeRepositoriesStr);
        if (this.repositoryOptions.length > 0) {
          this.selectedRepositoryObj = this.repositoryOptions[0];
        }
        this.cdr.detectChanges();
      } catch (error) {
        console.error('Erro ao processar ActiveRepositories:', error);
      }
    }
  }

  getPullRequestConfigurations(){
    return this.configurationService.getAllById(9).pipe(
      tap((response: any) => {
        this.configurations.PullRequest = response.configurations;
      })
    );
  }

  initAiGeneratedListener() {
    this._globalService.onAiGenerated.subscribe((data: any) => {
      if(data) {
        this.pullRequest.description = data.pullRequestDescriptionAiGenerated;
        this.pullRequest.rootCause = data.rootCauseAnalysisAiGenerated;
        this.prState.setContent(this.pullRequest.description ?? null, this.pullRequest.rootCause ?? null);
        this.generateFullDescriptionHandler();
        this.cdr.detectChanges();
      }
    })
  }

  clearAll() {
    this.environmentName = 'development';
    this.template = null;
    this.pullRequest = {};
    this.prState.reset();
    this.cardNumber = null;
    this.fullDescription = null;
    // Zera os detalhes do DevOps para também apagar as não conformidades (para o pisca do cabeçalho).
    this.cardFull = null;
    this.prInfo = null;
    this.prLoadError = false;
    this.switchCardGroup(null);
    this.syncCardInUrl(null);
    this.branchPrefix = 'hotfix/';
    this.branchName = '';
    this.selectedRepositoryObj = this.repositoryOptions.length > 0 ? this.repositoryOptions[0] : null;
    this.cardType = '';
  }

  /**
   * Salva o registro do card (spec 1.5): sem exigir descrição/root cause e sem branch/repositório,
   * que agora pertencem a cada PR do GitHub. null mantém o valor salvo; vazio limpa.
   */
  savePullRequest() {
    if (!this.cardNumber) return;
    this.isPullRequestLoading = true;
    this.loadingBar.start();

    this.prService.saveCard({
      cardNumber: this.cardNumber.toString(),
      userId: this.userSelected.externalId,
      formId: 1,
      description: this.prState.description(),
      rootCause: this.prState.rootCause(),
    }).subscribe({
      next: (saved) => {
        this._snackBar.open('Card salvo com sucesso!', 'Ok', {direction : "ltr", horizontalPosition: "right", verticalPosition: "top"});
        // Atualiza autor/datas da barra com o que acabou de ser gravado e marca o conteúdo
        // atual como "salvo" (base para detectar edição pendente nos eventos de tempo real).
        this.prLoadError = false;
        this.loadPrAuthorInfo(saved);
        this.prState.register.set({ ...saved, githubPullRequests: this.prState.githubPrs() });
        // Card recém-criado passa a ter id (libera o resumo não técnico sem buscar de novo — 0011).
        const s: any = saved;
        this.pullRequest = {
          ...this.pullRequest,
          id: s.id,
          summary: s.summary ?? this.pullRequest.summary ?? null,
          summaryCommentId: s.summaryCommentId ?? this.pullRequest.summaryCommentId ?? null,
          summaryUpdatedAt: s.summaryUpdatedAt ?? this.pullRequest.summaryUpdatedAt ?? null,
          summaryPublishedAt: s.summaryPublishedAt ?? this.pullRequest.summaryPublishedAt ?? null,
        };
        this.isPullRequestLoading = false;
        this.loadingBar.stop();
        this.cdr.detectChanges();
      },
      error: (error) => {
        this._snackBar.open(error?.error?.error ?? 'Erro ao tentar salvar o card', 'Ok', {direction : "ltr", horizontalPosition: "right", verticalPosition: "top"});
        this.isPullRequestLoading = false;
        this.loadingBar.stop();
        this.cdr.detectChanges();
      }
    });
  }

  /**
   * Atualiza a lista de PRs do card com o status atual no GitHub (uma chamada; o backend
   * só consulta os PRs abertos, em paralelo, e devolve o persistido para MERGED/CLOSED).
   */
  refreshGithubPrs(force = false) {
    const cardNumber = this.cardNumber?.toString();
    if (!cardNumber) return;

    this.prState.githubPrsLoading.set(true);
    // force (botão ⟳): ignora o cache de 60 s do status no backend.
    this.prService.listGithubPrs(cardNumber, true, force).subscribe({
      next: (prs) => {
        // Descarta a resposta se o usuário já trocou de card.
        if (this.prState.cardNumber() === cardNumber) this.prState.setGithubPrs(prs ?? []);
        this.prState.githubPrsLoading.set(false);
      },
      error: () => this.prState.githubPrsLoading.set(false),
    });
  }

  /** "Abrir PR" disponível depois que o card foi buscado. */
  get canOpenPr(): boolean {
    return !!this.cardNumber && !!this.prInfo && !this.isPullRequestLoading;
  }

  /** Há PR aberto/mesclado do card para copiar (menu "Ações GitHub", 0062). */
  get hasCopyablePrs(): boolean {
    return this.prState.githubPrs().some(pr => (pr.status === 'OPEN' || pr.status === 'MERGED') && !!pr.url);
  }

  /** Repositório padrão (último escolhido no modal / querystring / primeiro da configuração). */
  private get defaultRepositoryValue(): string | null {
    return typeof this.selectedRepositoryObj === 'string'
      ? this.selectedRepositoryObj
      : this.selectedRepositoryObj?.value ?? null;
  }

  /** PR do GitHub mais recente do card (a lista vem ordenada do mais novo para o mais antigo). */
  private get latestGithubPr(): GithubPullRequest | null {
    return this.prState.githubPrs()[0] ?? null;
  }

  /**
   * Abre o modal "Abrir PR" (spec 1.1). Com `pr`, abre em modo edição com os dados daquele PR (3.1).
   */
  openPrDialog(pr?: GithubPullRequest) {
    if (!this.cardNumber) return;

    // Registro LEGACY (sem PR no GitHub): abre em modo criação já com repositório/branch dele;
    // o backend promove o registro quando o PR é aberto.
    const legacy = pr?.status === 'LEGACY' ? pr : null;
    if (legacy) pr = undefined;

    const data: OpenPrDialogData = {
      cardNumber: this.cardNumber.toString(),
      cardType: this.cardType,
      userId: this.userSelected?.externalId,
      targetOptions: this.justifyOptions,
      defaultTarget: this.environmentName,
      defaultPrefix: legacy?.branchPrefix ?? this.branchPrefix,
      defaultBranchName: legacy?.branchName ?? (this.branchName || this.cardNumber.toString()),
      defaultRepository: legacy?.repositoryId ?? this.defaultRepositoryValue,
      repositoryFallback: this.repositoryOptions,
      pr: pr ?? null,
    };

    this.dialog.open(OpenPrDialogComponent, {
      data,
      width: '980px',
      maxWidth: '94vw',
      maxHeight: '92vh',
      panelClass: 'custom-dialog-container'
    }).afterClosed().subscribe((result?: GithubPullRequest) => {
      if (!result) return;
      // Lembra a última escolha como default do próximo PR.
      this.branchPrefix = result.branchPrefix;
      this.branchName = result.branchName;
      this.environmentName = result.targetBranch;
      this.selectedRepositoryObj =
        this.repositoryOptions.find(r => r.value === result.repositoryId) ?? { label: result.repositoryId, value: result.repositoryId };
      this.cdr.detectChanges();
    });
  }

  saveRootCauseToDevOps() {
    this.isAzureLoading = true;
    this.loadingBar.start();

    // O campo de Root Cause no DevOps é HTML. Como o usuário escreve em markdown,
    // convertemos para HTML antes de enviar para que o conteúdo fique formatado
    // (evita ter que alternar o campo para markdown manualmente no DevOps).
    const rootCauseMarkdown = this.pullRequest.rootCause ?? '';
    marked.setOptions({ gfm: true, breaks: true });
    const rootCauseHtml = rootCauseMarkdown
      ? (marked.parse(rootCauseMarkdown) as string)
      : '';

    let model = {
      rootCause: rootCauseHtml,
    };

    this.http.post(`${this.urlBase}Azure/card/${this.cardNumber}/rootcause`, model).subscribe(
      x => {
        if(x)
          this._snackBar.open('RCA salvo com sucesso!', 'Ok', {direction : "ltr", horizontalPosition: "right", verticalPosition: "top"})

        this.isAzureLoading = false
        this.loadingBar.stop();

        // Reexecuta a busca do card para atualizar as não conformidades (o RC salvo
        // no DevOps resolve a pendência de root cause).
        if (this.cardNumber) {
          this.getPullRequestByCardNumber();
        }
      }, error => {
        this._snackBar.open('Erro ao tentar salvar RCA no DevOps', 'Ok', {direction : "ltr", horizontalPosition: "right", verticalPosition: "top"})

        this.isAzureLoading = false
        this.loadingBar.stop();
      }
    )

  }

  getTemplateByEnvironment() {
    this.isTemplateLoading = true;
    this.loadingBar.start();
    this.http.get(`${this.urlBase}Form/GetByEnvironment?enrironmentName=${this.environmentName.toUpperCase()}`).subscribe(
      (template:any) => {
        this.template = template;
        this.isTemplateLoading = false;
        this.generateFullDescriptionHandler();
        this.loadingBar.stop();
      }
    );
  }

  generatePullRequestWithAi() {
    // Um step por repositório com PR aberto (branch do PR mais recente de cada repo — a lista
    // vem do mais novo para o mais antigo). Sem PR, sugere o repositório/branch padrão.
    const repositories: { repository: string; branch: string }[] = [];
    for (const pr of this.prState.githubPrs()) {
      if (!repositories.some(r => r.repository === pr.repositoryId)) {
        repositories.push({ repository: pr.repositoryId, branch: `${pr.branchPrefix}${pr.branchName}` });
      }
    }
    const defaultBranch = repositories[0]?.branch ?? `${this.branchPrefix}${this.branchName}`;
    if (repositories.length === 0 && this.defaultRepositoryValue) {
      repositories.push({ repository: this.defaultRepositoryValue, branch: defaultBranch });
    }

    const data: DialogPromptData = {
      cardNumber: this.cardNumber,
      isAiGenerate: true,
      cardType: this.cardType,
      repositories,
      defaultBranch,
      repositoryFallback: this.repositoryOptions,
    };

    const dialogRef = this.dialog.open(DialogPrompt, {
      data,
      width: '920px',
      height: '82vh',
      maxWidth: '94vw',
      maxHeight: '90vh',
      panelClass: ['custom-dialog-container', 'ai-dialog-panel']
    });

    dialogRef.afterClosed().subscribe((result) => {
      if (result) {
        this.cardType = result.toLowerCase();

        if(this.cardType == 'us') {
          this.branchPrefix = 'feature/';
        }
        this.cdr.detectChanges();
      }
    });
  }


    /** Uma ação do menu "Ações DevOps" alterou o card: recarrega os detalhes e as pendências (0011). */
    onDevOpsActionDone() {
      this.loadCardDetails();
    }

    /**
     * Resumo não técnico (0011): abre com o resumo salvo (ver/editar/salvar/publicar) ou no contexto
     * que vai para a IA (card, discussion, timeline, PRs, diffs), para gerar um novo.
     */
    openSummaryDialog(prompt: string) {
      if (!this.cardNumber || !this.cardFull) return;

      const data: SummaryDialogData = {
        cardNumber: this.cardNumber.toString(),
        card: this.cardFull,
        reproField: this.configurations?.Azure?.RetroStepsFieldName || 'Microsoft.VSTS.TCM.ReproSteps',
        description: this.prState.description() ?? this.pullRequest?.description ?? '',
        rootCause: this.prState.rootCause() ?? this.pullRequest?.rootCause ?? '',
        summary: this.pullRequest?.summary ?? null,
        summaryUpdatedAt: this.pullRequest?.summaryUpdatedAt ?? null,
        summaryPublishedAt: this.pullRequest?.summaryPublishedAt ?? null,
        published: !!this.pullRequest?.summaryCommentId,
        timeline: this.timeline?.entries() ?? [],
        githubPrs: this.prState.githubPrs(),
        prompt,
      };

      this.dialog.open(SummaryDialogComponent, {
        data,
        width: '1000px',
        height: '86vh',
        maxWidth: '94vw',
        maxHeight: '92vh',
        panelClass: 'custom-dialog-container'
      }).afterClosed().subscribe((saved: any) => {
        if (saved) this.applySummary(saved);
      });
    }

    loadCardDetails()
    {
      if (!this.cardNumber) {
        this.cardFull = null;
        return;
      }

      this.isCardDetailsLoading = true;
      this.cardFull = null;

      this.http.get<CardFull>(`${this.urlBase}Azure/card/${this.cardNumber}/full`).subscribe(
        (response: any) => {
          // O backend retorna 200 com { error } quando o card não existe no DevOps.
          // Nesse caso tratamos como "não encontrado" para desabilitar Detalhes/Handover.
          const found = !!response && !response.error && !!response.id;
          this.cardFull = found ? response : null;
          this.isCardDetailsLoading = false;
          this.cdr.detectChanges();
        },
        () => {
          this.cardFull = null;
          this.isCardDetailsLoading = false;
          this.cdr.detectChanges();
        });
    }

    openCardDetails()
    {
      if (!this.cardFull) return;

      // O mesmo modal do card da Mesa/Bancada.
      const card = this.cardNumber || `${this.cardFull.id}`;
      openDevOpsCardDialog(this.dialog, { cardId: card, context: 'workbench' });
    }

    openHandover() {
      const repositoryId = this.latestGithubPr?.repositoryId ?? this.defaultRepositoryValue;

      this.dialog.open(HandoverDialogComponent, {
        data: {
          cardNumber: this.cardNumber,
          cardFull: this.cardFull,
          pullRequest: this.pullRequest,
          timeline: this.timeline?.entries() ?? [],
          repositoryId,
        },
        width: '1000px',
        height: '85vh',
        maxWidth: '92vw',
        maxHeight: '90vh',
        panelClass: 'custom-dialog-container'
      });
    }

    /**
     * Monta o card de infos do PR (quem abriu, datas) e resolve nome + foto do autor
     * pelo UserId (externalId). CreatedBy não é confiável (não é preenchido no banco),
     * por isso o nome vem do serviço de usuários.
     */
    private loadPrAuthorInfo(response: any): void {
      const userId = response?.userId;
      this.prInfo = {
        openedAt: response?.createdAt ?? null,
        updatedAt: response?.updatedAt ?? null,
        userName: '',
        userPhoto: null,
      };

      if (!userId) {
        this.cdr.detectChanges();
        return;
      }

      this.authService.getPhotosByExternalIds([userId]).subscribe({
        next: (res: any) => {
          const list = res?.object ?? res?.Object ?? [];
          const u = list.find((x: any) =>
            (x.externalId || x.ExternalId || '').toLowerCase() === String(userId).toLowerCase()
          ) ?? list[0];
          if (u && this.prInfo) {
            this.prInfo.userName = u.fullName || u.FullName || '';
            this.prInfo.userPhoto = u.imageUrl || u.ImageUrl || null;
          }
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
    }

    getPullRequestByCardNumber()
    {
      this.usage.track('Buscar card', this.cardNumber?.toString() ?? null);
      this.isPullRequestLoading = true;
      this.loadingBar.start();
      // Zera o conteúdo do PR anterior: se o novo card não tiver registro salvo,
      // Descrição/Root Cause não podem manter os dados do card antigo.
      this.prInfo = null;
      this.prLoadError = false;
      this.pullRequest = {};
      this.prState.loadRegister(this.cardNumber?.toString() ?? null, null);
      this.fullDescription = null;

      // Tempo real do card: atualizações feitas em outro lugar (outro usuário, skill gerar-prmake).
      this.switchCardGroup(this.cardNumber?.toString() ?? null);
      this.syncCardInUrl(this.cardNumber?.toString() ?? null);

      // Carrega a linha do tempo, o plano de execução e os detalhes do card (DevOps) em paralelo à busca do PR.
      this.timeline?.load(this.cardNumber ?? undefined);
      this.executionPlan?.load(this.cardNumber ?? undefined);
      this.loadCardDetails();

      this.http.get(`${this.urlBase}PullRequest/GetByCardNumber?cardNumber=${this.cardNumber}`).subscribe(
        (response: any) => {

          this.isPullRequestLoading = false;
          this.loadingBar.stop();
          // Zoneless: garante que o skeleton dos painéis saia mesmo quando não há PR salvo.
          this.cdr.detectChanges();

          if(response) {
            this.pullRequest = response;
            // Defaults do modal "Abrir PR": vêm do PR do GitHub mais recente do card.
            this.branchName = response.branchName;
            this.branchPrefix = response.branchPrefix;
            if (response.repositoryId) {
              this.selectedRepositoryObj = this.repositoryOptions.find(r => r.value === response.repositoryId)
                ?? { label: response.repositoryId, value: response.repositoryId };
            }

            this.loadPrAuthorInfo(response);
            this.prState.loadRegister(this.cardNumber?.toString() ?? null, response);
            this.cdr.detectChanges();
            // A lista veio com o status persistido; atualiza no GitHub em segundo plano.
            if (response.githubPullRequests?.length) this.refreshGithubPrs();

            this.generateFullDescriptionHandler();
          } else {
            // Card ainda não salvo: mostra o card de infos vazio para liberar popovers e "Abrir PR".
            this.prInfo = { openedAt: null, updatedAt: null, userName: '', userPhoto: null };
            this.cdr.detectChanges();
          }

        },
        error => {
          this.isPullRequestLoading = false;
          this.loadingBar.stop();
          // A barra (com Descrição/Root Cause/Abrir PR) aparece mesmo assim; o aviso deixa claro
          // que o conteúdo salvo não foi carregado. Salvar envia null no que não foi editado,
          // o que mantém o valor salvo no backend.
          this.prLoadError = true;
          this.prInfo = { openedAt: null, updatedAt: null, userName: '', userPhoto: null };
          const detail = error?.error?.error ?? error?.status ?? '';
          this._snackBar.open(`Não foi possível carregar os dados salvos do card${detail ? ` (${detail})` : ''}`, 'Ok',
            {direction : "ltr", horizontalPosition: "right", verticalPosition: "top"});
          this.cdr.detectChanges();
        });
    }



  openDialogTemplate() {
    const dialogRef = this.dialog.open(DialogTemplateComponent, {
      data: this.template,
      width: '1200px',
      height: '80vh',
      maxWidth: '90vw',
      maxHeight: '90vh',
      panelClass: 'custom-dialog-container'
    });
  }

  openDialogPrompt(isAiGenerate: boolean = false) {
    const dialogRef = this.dialog.open(DialogPrompt, {
      data: {
        cardNumber: this.cardNumber,
        isAiGenerate: isAiGenerate,
      },
      width: '1200px',
      height: '80vh',
      maxWidth: '90vw',
      maxHeight: '90vh',
      panelClass: 'custom-dialog-container'
    });
  }


  generateFullDescriptionHandler() {
    if(this.pullRequest.description && this.pullRequest.description.length == 0) {
      this.pullRequest.description = null;
    }
    if(this.cardNumber == null) return;
    if(this.pullRequest.description == null) return;

    this.setFullDescription();
    this.cdr.detectChanges();
  }



  setFullDescription(){

    //this.fullDescription = this.template.description;

    //const prDescription = this.pullRequest.description;
    //let prTemplate = this.template.description;

    //const newDescription = prTemplate.replace(/\[ \]/g, '[x]');

    //this.fullDescription = newDescription.replace("Descreva as alterações feitas neste PR", `${prDescription.toString().trim()}\n\nAB#${this.cardNumber} ${this.environmentName.toUpperCase()}`);

    this.fullDescription = this.pullRequest.description;

    this.cdr.detectChanges();
  }

  onBranchChange() {
    this.template = null;
    this.getTemplateByEnvironment();
  }

  protected readonly Number = Number;
  cardType: any = 'bug';


  onCardNumberChange() {
    this.branchName = this.cardNumber!.toString();
    // Ao trocar o número do card, os detalhes do DevOps carregados anteriormente ficam
    // obsoletos: invalida para que o Handover só volte a ser liberado após um novo "Buscar"
    // que encontre o card no DevOps.
    this.cardFull = null;
  }
}

export default RegisterComponent
