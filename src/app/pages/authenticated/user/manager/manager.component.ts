import { Component, ElementRef, OnDestroy, OnInit, computed, inject, signal, ViewChild } from '@angular/core';
import { PasskeyService } from '../../../../services/passkey/passkey.service';
import { RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { AuthService } from '../../../../services/auth.service';
import { GlobalService } from '../../../../services/global.service';
import { roleLabel } from '../../../../services/role.logic';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { FormsModule } from '@angular/forms';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDividerModule } from '@angular/material/divider';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { UserFormDialogComponent } from '../dialogs/user-form-dialog.component';
import { UserServicesDialogComponent } from '../dialogs/user-services-dialog.component';
import { UserAvatarComponent } from '../../../../components/user-avatar/user-avatar.component';
import { PresenceBadgeComponent } from '../../../../components/presence-badge/presence-badge.component';
import { PresenceService, UserPresence } from '../../../../services/usage/presence.service';
import { UsageApiService } from '../../../../services/usage/usage-api.service';
import { UsageLastSeen, asUtcIso, channelLabel, describeLastActivity, formatAgo } from '../../../../services/usage/usage.model';
import { UserSessionDialogComponent } from '../dialogs/user-session-dialog.component';

@Component({
  selector: 'app-manager',
  templateUrl: './manager.component.html',
  styleUrls: ['./manager.component.css'],
  imports: [
    MatCardModule,
    MatIconModule,
    FormsModule,
    MatProgressSpinnerModule,
    MatDividerModule,
    MatSlideToggleModule,
    MatTooltipModule,
    MatInputModule,
    MatButtonModule,
    UserAvatarComponent,
    PresenceBadgeComponent,
    RouterLink
  ]
})
export class ManagerComponent implements OnInit, OnDestroy {
  // 0079: quem está online agora (hub, ao vivo) e o "visto por último" dos demais (API, sob demanda).
  readonly presence = inject(PresenceService);
  private readonly usageApi = inject(UsageApiService);
  private readonly passkeys = inject(PasskeyService);
  private readonly unwatchPresence = this.presence.watch();
  readonly lastSeen = signal<Map<string, UsageLastSeen>>(new Map());
  readonly onlyOnline = signal(false);
  readonly visibleUsers = computed(() => {
    const list = this.users();
    if (!this.onlyOnline()) return list;
    // 0135: online = interagiu de fato na tela (aba aberta e parada não conta).
    return list.filter((u) => this.presence.isOnline(u.externalId));
  });
  /** Foto dos usuários já carregados, para a faixa "Online agora". */
  private readonly photos = computed(() => new Map(this.users().map((u) => [`${u.externalId}`.toLowerCase(), u])));

  users = signal<any[]>([]);
  stillFetchable = signal(false);
  total = signal(0);
  loadingList = signal(false);
  loadingMore = signal(false);
  togglingId = signal<number | null>(null);

  roles = signal<string[]>([]);
  searchOpen = signal(false);
  filterName = signal('');

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  readonly skeletons = Array.from({ length: 6 });
  private actualPage = 0;
  private search$ = new Subject<string>();
  // 0099 (ajustes 2): management = Gestão (Mesa de gestão; sem Bancada quando não tem papel de dev).
  private readonly fallbackRoles = ['admin', 'support', 'user', 'gestor', 'management'];
  readonly roleLabel = roleLabel;

  constructor(
    private _authService: AuthService,
    private _globalService: GlobalService,
    public dialog: MatDialog
  ) {
    // Busca inteligente: debounce evita uma requisição por tecla.
    this.search$
      .pipe(debounceTime(350), distinctUntilChanged())
      .subscribe(() => this.fetch(0));
  }

  ngOnInit() {
    this.loadRoles();
    this.fetch(0);
    this.usageApi.lastSeen().subscribe({
      next: (list) => this.lastSeen.set(new Map((list ?? []).map((x) => [`${x.userExternalId}`.toLowerCase(), x]))),
      error: () => undefined,
    });
  }

  ngOnDestroy() {
    this.unwatchPresence();
  }

  presenceOf(user: any): UserPresence | null {
    return this.presence.for(user?.externalId);
  }

  /** "Visto há": o sinal mais recente de qualquer fonte (aba, login, linha do tempo, plano, executor, IA). */
  lastSeenOf(user: any): string | null {
    const x = this.lastSeenEntry(user);
    const candidates = [x?.lastActivityAt, x?.lastSeenAt, x?.lastLoginAt, asUtcIso(user?.lastLoginAt)]
      .filter((v): v is string => !!v && !Number.isNaN(Date.parse(v)));
    if (!candidates.length) return null;
    return candidates.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
  }

  /**
   * De onde veio o "visto há", só quando é certo: a aba do app ("no app · Pull Request") ou a fonte informada pela API.
   * O DataUltimoLogin pode ter sido atualizado com outra atividade (script da 0079), então fica sem rótulo.
   */
  lastSeenWhatOf(user: any): string | null {
    const x = this.lastSeenEntry(user);
    const seen = this.lastSeenOf(user);
    if (!x || !seen) return null;
    if (x.lastActivityAt && Date.parse(x.lastActivityAt) >= Date.parse(seen)) return describeLastActivity(x);
    if (x.lastSeenAt && Date.parse(x.lastSeenAt) >= Date.parse(seen)) return describeLastActivity({ ...x, lastActivitySource: 'app', lastActivityDetail: x.lastScreen });
    return null;
  }

  /** 0135: uso por fora da tela (executor, MCP, skills, API) — informativo, não conta como acesso. */
  externalOf(user: any): string | null {
    const x = this.lastSeenEntry(user);
    if (!x?.lastExternalAt) return null;
    return `${channelLabel(x.lastExternalChannel)} ${formatAgo(x.lastExternalAt, this.presence.now())}`;
  }

  private lastSeenEntry(user: any): UsageLastSeen | undefined {
    return this.lastSeen().get(`${user?.externalId ?? ''}`.toLowerCase());
  }

  photoOf(p: UserPresence): any {
    return this.photos().get(p.userId) ?? null;
  }

  toggleOnlyOnline() {
    this.onlyOnline.update((v) => !v);
    // Só online: carrega a lista inteira (até 100) para não esconder quem está numa página não carregada.
    this.fetch(0);
  }

  openSession(user: any) {
    if (!user?.externalId) return;
    this.dialog.open(UserSessionDialogComponent, {
      width: '960px',
      maxWidth: '96vw',
      maxHeight: '92vh',
      autoFocus: false,
      data: { user, lastSeen: this.lastSeenOf(user), lastSeenWhat: this.lastSeenWhatOf(user), lastExternal: this.externalOf(user) }
    });
  }

  openSessionFromPresence(p: UserPresence) {
    const known = this.photoOf(p);
    this.openSession(known ?? { externalId: p.userId, fullName: p.name, userName: p.primary.userName });
  }

  getDisplayName(fullName: string): string {
    if (!fullName) return '';
    const parts = fullName.trim().split(' ');
    const first = parts[0];
    const last = parts[parts.length - 1];
    return first === last ? first : `${first} ${last}`;
  }

  toggleSearch() {
    this.searchOpen.update((v) => !v);
    if (this.searchOpen()) {
      setTimeout(() => this.searchInput?.nativeElement?.focus(), 0);
    } else if (this.filterName()) {
      this.filterName.set('');
      this.fetch(0);
    }
  }

  onSearchChange(value: string) {
    this.filterName.set(value ?? '');
    this.search$.next(this.filterName());
  }

  clearSearch() {
    this.filterName.set('');
    this.fetch(0);
  }

  private loadRoles() {
    this._authService.getAllRoles().subscribe({
      next: (res: any) => {
        const list = res?.object ?? res?.Object ?? [];
        const names = Array.isArray(list)
          ? list.map((r: any) => r?.name ?? r?.Name).filter((x: any) => !!x)
          : [];
        this.roles.set(names.length > 0 ? names : this.fallbackRoles);
      },
      error: () => this.roles.set(this.fallbackRoles)
    });
  }

  private fetch(page: number) {
    this.actualPage = page;
    if (page === 0) {
      this.loadingList.set(true);
    } else {
      this.loadingMore.set(true);
    }

    this._authService.getAllUsers(page, this.onlyOnline() ? 100 : 10, this.filterName()).subscribe({
      next: (res: any) => {
        const data = res?.object ?? res?.Object ?? {};
        const elements = data.elements ?? [];
        this.users.set(page === 0 ? elements : [...this.users(), ...elements]);
        this.stillFetchable.set(!!data.stillFetchable);
        this.total.set(data.total ?? this.users().length);
        this.loadingList.set(false);
        this.loadingMore.set(false);
      },
      error: () => {
        this.loadingList.set(false);
        this.loadingMore.set(false);
        this._globalService.sendAlertError('Erro ao carregar usuários', 'OK');
      }
    });
  }

  morePage() {
    this.fetch(this.actualPage + 1);
  }

  openCreate() {
    const ref = this.dialog.open(UserFormDialogComponent, {
      width: '520px',
      data: { mode: 'create', roles: this.roles() }
    });
    ref.afterClosed().subscribe((result) => {
      if (result) this.fetch(0);
    });
  }

  openEdit(user: any) {
    const ref = this.dialog.open(UserFormDialogComponent, {
      width: '520px',
      data: { mode: 'edit', user, roles: this.roles() }
    });
    ref.afterClosed().subscribe((result) => {
      if (result) this.fetch(0);
    });
  }

  openServices(user: any) {
    this.dialog.open(UserServicesDialogComponent, {
      width: '620px',
      data: { user }
    });
  }

  emailingId = signal<number | null>(null);

  resendWelcome(user: any) {
    this.emailingId.set(user.id);
    this._authService.sendWelcomeEmail(user.userName).subscribe({
      next: () => {
        this.emailingId.set(null);
        this._globalService.sendAlert(`E-mail de boas-vindas enviado para ${user.userName}`, 'OK');
      },
      error: (err) => {
        this.emailingId.set(null);
        const msg = err?.error?.message || err?.error?.Message || 'Erro ao enviar e-mail';
        this._globalService.sendAlertError(msg, 'OK');
      }
    });
  }

  resetPassword(user: any) {
    this.emailingId.set(user.id);
    this._authService.sendResetPasswordEmail(user.userName).subscribe({
      next: () => {
        this.emailingId.set(null);
        this._globalService.sendAlert(`E-mail de redefinição de senha enviado para ${user.userName}`, 'OK');
      },
      error: (err) => {
        this.emailingId.set(null);
        const msg = err?.error?.message || err?.error?.Message || 'Erro ao enviar e-mail';
        this._globalService.sendAlertError(msg, 'OK');
      }
    });
  }

  /** Remove todas as passkeys do usuário (aparelho perdido) — ele volta a entrar com a senha e pode ativar de novo. */
  async removePasskeys(user: any) {
    this.emailingId.set(user.id);
    try {
      const r = await this.passkeys.removeAllOfUser(user.externalId);
      this.users.update((list) => list.map((u) => (u.id === user.id ? { ...u, passkeys: 0 } : u)));
      this._globalService.sendAlert(r.removed ? `Biometria removida de ${user.userName}` : r.message, 'OK');
    } catch (err: any) {
      this._globalService.sendAlertError(err?.error?.message || 'Erro ao remover a biometria', 'OK');
    } finally {
      this.emailingId.set(null);
    }
  }

  activeToogle(user: any) {
    const isActive = !user.active;
    this.togglingId.set(user.id);

    this._authService.activeToggle(user.id, isActive).subscribe({
      next: (res: any) => {
        this.togglingId.set(null);
        const data = res?.object ?? res?.Object ?? {};
        this.users.update((list) =>
          list.map((u) => (u.id === user.id ? { ...u, active: data.active ?? isActive } : u))
        );
        this._globalService.sendAlert(isActive ? 'Usuário ativado' : 'Usuário desativado', 'OK');
      },
      error: () => {
        this.togglingId.set(null);
        this._globalService.sendAlertError('Erro ao alterar status do usuário', 'OK');
      }
    });
  }
}
