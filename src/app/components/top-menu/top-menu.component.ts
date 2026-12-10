import {ChangeDetectorRef, Component, EventEmitter, HostListener, inject, Input, OnInit, Output, ViewChild} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {MatButtonModule} from '@angular/material/button';
import {MatMenuModule} from '@angular/material/menu';
import {MatDividerModule} from '@angular/material/divider';
import {MatTooltipModule} from '@angular/material/tooltip';
import {AutoCompleteModule} from 'primeng/autocomplete';
import {FormsModule} from '@angular/forms';
import {HttpClient} from '@angular/common/http';
import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {LoadingBarService} from '@ngx-loading-bar/core';
import {UserService} from '../../services/UserService.service';
import {ProfileDialogComponent} from '../../pages/authenticated/profile/profile-dialog.component';
import {UserAvatarComponent} from '../user-avatar/user-avatar.component';
import { InputGroupModule } from 'primeng/inputgroup';
import { InputGroupAddonModule } from 'primeng/inputgroupaddon';
import {ButtonModule} from 'primeng/button';
import {InputNumberModule} from 'primeng/inputnumber';
import {environment} from '../../../environments/environment';
import {MatFormFieldModule} from '@angular/material/form-field';
import {GlobalService} from '../../services/global.service';
import {StorageService} from '../../services/storage.service';
import {WsService} from '../../services/ws.service';
import {UsageTrackerService} from '../../services/usage/usage-tracker.service';
import {Router, RouterModule} from '@angular/router';
import {UserPendingService} from '../../services/user-pending.service';
import {RoleService} from '../../services/role.service';
import {parseEpicKey} from '../epics/epic.logic';
import {ExecutionUserAction, ExecutionUserPending} from '../execution-plan/execution-plan.model';
import {UserIntegrationService} from '../../services/user-integration.service';
import {MyIntegrationsDialogComponent} from '../my-integrations-dialog/my-integrations-dialog.component';
import {MyApiKeyDialogComponent} from '../my-api-key-dialog/my-api-key-dialog.component';
import {SkillsDialogComponent} from '../skills-dialog/skills-dialog.component';
import {ExecutorsDialogComponent} from '../executors-dialog/executors-dialog.component';
import {AccessesDialogComponent} from '../accesses-dialog/accesses-dialog.component';
import {AiUsageDialogComponent} from '../ai-usage-dialog/ai-usage-dialog.component';
import {BackNavigationService} from '../../services/back-navigation.service';
import {ThemeService} from '../../services/theme.service';
import {QuickActionsComponent} from '../quick-actions/quick-actions.component';
import {SetupGuideService} from '../setup-guide/setup-guide.service';
import {GitHubConnectService} from '../github-connect/github-connect.service';
import {GITHUB_PLUGIN} from '../github-connect/github-connect.logic';
import {CdkOverlayOrigin} from '@angular/cdk/overlay';
import {CcPopoverComponent} from '../popover/cc-popover.component';
import {TranslatorPanelComponent} from '../translator/translator-panel.component';
import {VpnLauncherComponent} from '../vpn/vpn-launcher.component';

interface AutoCompleteCompleteEvent {
  originalEvent: Event;
  query: string;
}


@Component({
  selector: 'app-top-menu',
  templateUrl: './top-menu.component.html',
  standalone: true,
  imports: [
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
    MatDividerModule,
    MatTooltipModule,
    AutoCompleteModule,
    FormsModule,
    InputGroupModule,
    InputGroupAddonModule,
    ButtonModule,
    InputNumberModule,
    MatFormFieldModule,
    MatDialogModule,
    UserAvatarComponent,
    RouterModule,
    CdkOverlayOrigin,
    CcPopoverComponent,
    TranslatorPanelComponent,
    VpnLauncherComponent,
    QuickActionsComponent
  ],
  styleUrls: ['./top-menu.component.css']
})
export class TopMenuComponent implements OnInit {
  @Output() toggleSidebar = new EventEmitter<void>();
  @Input() isCollapsed: boolean = false;
  @Output() selectedUserEmit = new EventEmitter<void>();
  readonly back = inject(BackNavigationService);
  /** 0127: tema claro/escuro. */
  readonly theme = inject(ThemeService);
  @ViewChild('translatorPopover') private translatorPopover?: CcPopoverComponent;
  @ViewChild('translator') private translatorPanel?: TranslatorPanelComponent;
  /** 0119: tradutor aberto (o botão fica marcado e sem dica). */
  translatorOpen = false;

  sidebarOpen = true;
  user: any = {};
  isOn = false;
  isProduction = false;
  title = '';
  isDesktop = false;
  profilePhoto: string | null = null;


  constructor(
    private _globalService: GlobalService,
    public _storageService: StorageService,
    private _wsService: WsService,
    public dialog: MatDialog,
    private cdr: ChangeDetectorRef,
  ) { }

  // Sincroniza o avatar/nome do topo quando o "access" muda em OUTRA aba
  // (ex.: troca de foto de perfil). O evento `storage` só dispara nas demais
  // abas; a aba que fez a alteração já atualiza via afterClosed do perfil.
  @HostListener('window:storage', ['$event'])
  onStorageChange(event: StorageEvent) {
    if (event.key === this._storageService.getAccessStorageKey()) {
      this.loadUser();
      this.cdr.detectChanges();
    }
  }

  /** 0119: abre/fecha o tradutor. Ao abrir (no clique — gesto da pessoa), procura um texto copiado para sugerir. */
  toggleTranslator(origin: CdkOverlayOrigin): void {
    const opening = !this.translatorOpen;
    this.translatorOpen = opening;
    this.translatorPopover?.toggle(origin);
    if (opening) void this.translatorPanel?.checkClipboard();
  }

  ngOnInit(): void {
    this.title = environment.title;
    this.isProduction = environment.production;
    this.loadUser();
    this.realTimeMethods();
    // Status das integrações pessoais: indicador no menu e bloqueio da tela de PR.
    this.integrations.loadStatus();
    // Pendências dos planos de execução (0037): sino, título da aba, selo nos recentes.
    this.pending.start();
    // 0108: voltou do "Conectar com GitHub" — conclui aqui (com a api-key de quem está logado) e mostra o resultado.
    void this.handleGitHubReturn();
    // 0083: primeiro acesso de quem ainda não está configurado abre o guia "Primeiros passos".
    void this.setup.maybeAutoOpen();
  }

  private async handleGitHubReturn() {
    const result = await this.githubConnect.handleOAuthReturn();
    if (!result) return;
    void this.integrations.loadStatus();
    this.dialog.open(MyIntegrationsDialogComponent, {
      width: '640px',
      maxWidth: '94vw',
      maxHeight: '90vh',
      panelClass: 'custom-dialog-container',
      data: { focus: GITHUB_PLUGIN, notice: { ok: result.ok, text: result.text } }
    });
  }

  // Relê o usuário do storage e recalcula firstName/lastName a partir do fullName.
  // O objeto salvo não persiste firstName/lastName, então precisam ser derivados
  // sempre que o usuário é recarregado (ex.: ao fechar o modal de "Meu perfil").
  private loadUser(): void {
    this.user = this._storageService.getAccess().user;
    this.profilePhoto = this.user?.imagemUrlUser || null;

    let nameSplit = (this.user?.fullName ?? '').trim().split(/\s+/).filter(Boolean);
    let names = nameSplit.length;

    this.user.firstName = nameSplit[0] ?? '';
    this.user.lastName = names > 1 ? nameSplit[names - 1] : '';
  }

  realTimeMethods() {
    this._wsService._wsOn.subscribe((data: boolean) => {
      console.log(data);
      this.isOn = data;
    });
  }

  toggle() {
    this.sidebarOpen = !this.sidebarOpen;
    this._globalService._sideNavToggle(null);
  }

  /** Pendências do usuário nos planos de execução (0037). */
  readonly pending = inject(UserPendingService);
  private router = inject(Router);

  private roles = inject(RoleService);

  openPending(item: ExecutionUserPending) {
    // 0099 (ajustes 2): pendência de épico (E<n>) abre na Mesa; management sem papel de dev não acessa a Bancada —
    // o card abre no painel da Mesa.
    const epic = parseEpicKey(`${item.cardNumber ?? ''}`);
    if (epic && this.roles.canUseDesk) {
      this.router.navigate(['/auth/desk'], { queryParams: { epic, tab: 'items' } });
    } else if (this.roles.canUseWorkbench) {
      this.router.navigate(['/auth/workbench'], { queryParams: { card: item.cardNumber } });
    } else {
      this.router.navigate(['/auth/desk'], { queryParams: { card: item.cardNumber } });
    }
  }

  pendingIcon(action: ExecutionUserAction): string {
    return action.type === 'question' ? 'help' : action.type === 'unblock' ? 'front_hand' : 'person';
  }

  pendingLabel(action: ExecutionUserAction): string {
    const plain = (t?: string | null) => (t ?? '').replace(/[`*_#>]/g, '').replace(/\s+/g, ' ').trim();
    if (action.type === 'question') return plain(action.text) || 'Pergunta';
    if (action.type === 'unblock') return `${action.title}: ${plain(action.text) || 'aguardando você'}`;
    return `Sua vez: ${action.title}`;
  }

  /** Integrações de uso pessoal (feature 0002): status para o indicador de pendência do menu. */
  readonly integrations = inject(UserIntegrationService);

  /** Guia de configuração inicial (0083): progresso no menu e reabrir. */
  readonly setup = inject(SetupGuideService);
  private readonly githubConnect = inject(GitHubConnectService);

  /** Progresso do guia no item do menu: lido ao abrir o menu (não pesa no carregamento da tela). */
  refreshSetup() {
    if (!this.setup.loading()) void this.setup.refresh();
  }

  openSetupGuide() {
    void this.setup.refresh();
    void this.setup.open();
  }

  openMyIntegrations() {
    this.dialog.open(MyIntegrationsDialogComponent, {
      width: '640px',
      maxWidth: '94vw',
      maxHeight: '90vh',
      panelClass: 'custom-dialog-container'
    });
  }

  /** 0109: senhas de banco e de ambiente desta máquina (só na máquina, pelo executor local). */
  openAccesses() {
    this.dialog.open(AccessesDialogComponent, {
      width: '760px',
      maxWidth: '96vw',
      maxHeight: '92vh',
      panelClass: 'custom-dialog-container',
      autoFocus: false
    });
  }

  /** Tokens e custo estimado das ações de IA, pagos com a chave do perfil (0042). */
  openAiUsage() {
    this.dialog.open(AiUsageDialogComponent, {
      width: '820px',
      maxWidth: '96vw',
      maxHeight: '92vh',
      panelClass: 'custom-dialog-container',
      autoFocus: false
    });
  }

  /** Chave pessoal (x-api-key) para integrações (feature 0008). */
  openMyApiKey() {
    this.dialog.open(MyApiKeyDialogComponent, {
      width: '600px',
      maxWidth: '94vw',
      maxHeight: '90vh',
      panelClass: 'custom-dialog-container'
    });
  }

  /** Skills do Claude Code instaladas/atualizadas pelo PRMake (feature 0024). */
  openSkills() {
    this.dialog.open(SkillsDialogComponent, {
      width: '680px',
      maxWidth: '94vw',
      maxHeight: '92vh',
      panelClass: 'custom-dialog-container',
      autoFocus: false
    });
  }

  /** Máquinas que rodam a análise do Claude pela tela, sem terminal (feature 0039). */
  openExecutors() {
    this.dialog.open(ExecutorsDialogComponent, {
      width: '760px',
      maxWidth: '96vw',
      maxHeight: '92vh',
      panelClass: 'custom-dialog-container',
      autoFocus: false
    });
  }

  openProfile() {
    const ref = this.dialog.open(ProfileDialogComponent, { width: '520px' });
    ref.afterClosed().subscribe(() => {
      // Reflete a foto atualizada no avatar do topo e recalcula firstName/lastName.
      this.loadUser();
    });
  }

  private readonly usage = inject(UsageTrackerService);

  logOut() {
    // 0079: registra o logout e manda o último lote antes de fechar a conexão.
    this.usage.endSession();
    this._wsService.endConnection();
    this._globalService.navigateTo("login");
  }

  @HostListener('window:resize')
  onResize() {
    this.isDesktop = this._globalService.isDesktop();
    this.autoToggleSidebar();
  }

  autoToggleSidebar() {
    if (this.isDesktop) {
      this.sidebarOpen = true;
    } else {
      this.sidebarOpen = false;
    }

    this._globalService._sideNavToggle(this.sidebarOpen);
  }








  onToggleSidebar() {
    this.toggleSidebar.emit();
  }

}
