import { Component, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { StorageService } from '../../../services/storage.service';
import { RoleService } from '../../../services/role.service';
import { openPendingItem, pendingLabel } from '../../../components/top-menu/pending-nav';
import { ExecutionUserPending } from '../../../components/execution-plan/execution-plan.model';
import { HomeCardsComponent } from '../../../components/home-cards/home-cards.component';
import { MakoAvatarComponent } from '../../../components/mako/mako-avatar.component';
import { MakoFeedItemComponent } from '../../../components/mako/mako-feed-item.component';
import { openMakoExpanded } from '../../../components/mako/open-mako';
import { MakoService } from '../../../services/mako.service';
import { MakoFeedItem, MakoTab } from '../../../services/mako.logic';
import { discussText } from '../../../components/mako/mako-launcher.component';
import { CaseChatStore } from '../../../services/case-chat-store.service';
import { UserPendingService } from '../../../services/user-pending.service';

/**
 * Início (0127): o feed do Mako numa disposição pensada para a tela larga — saudação com o resumo do dia (aguardando você,
 * SLA em risco, novidades), os destaques em grade, o feed na coluna principal e os cards da Bancada ao lado. "Discutir" e
 * "Vamos lá!" levam o assunto para a conversa com o Mako.
 */
@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.css'],
  standalone: true,
  imports: [MatIconModule, MatMenuModule, HomeCardsComponent, MakoAvatarComponent, MakoFeedItemComponent],
})
export class HomeComponent implements OnInit {
  private storageService = inject(StorageService);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private store = inject(CaseChatStore);
  private host = inject(ElementRef<HTMLElement>);
  readonly mako = inject(MakoService);
  readonly pending = inject(UserPendingService);
  /** 0099 (ajustes 2): links para a Bancada só para quem a acessa. */
  private readonly roles = inject(RoleService);
  readonly canUseWorkbench = this.roles.canUseWorkbench;
  readonly pendingLabel = pendingLabel;

  currentUser: any = null;
  greeting = '';
  currentDate = '';

  workbenchVisible = signal(true);
  mineVisible = signal(true);

  readonly highlights = computed(() => this.mako.feed()?.highlights ?? []);
  readonly slaCount = computed(() => [...this.highlights(), ...(this.mako.feed()?.items ?? [])]
    .filter((i) => !i.resolvedAt && /sla/i.test(i.title)).length);
  readonly summary = computed(() => {
    const parts: string[] = [];
    const p = this.pending.total();
    if (p) parts.push(`${p} ${p === 1 ? 'pendência espera' : 'pendências esperam'} por você`);
    const s = this.slaCount();
    if (s) parts.push(`${s} ${s === 1 ? 'card com SLA' : 'cards com SLA'} em risco`);
    const u = this.mako.state()?.feedUnread ?? 0;
    if (u) parts.push(`${u} ${u === 1 ? 'novidade' : 'novidades'} no feed`);
    return parts.length ? parts.join(' · ') + '.' : 'Nada urgente agora — bom momento para avançar nos seus cards.';
  });

  ngOnInit() {
    this.currentUser = this.storageService.getAccess()?.user;
    this.buildGreeting();
    // Na Início o feed só é mostrado: não zera as novidades do botão (elas ficam até abrir o Mako ou marcar como lido).
    this.mako.loadFeed(false).catch(() => undefined);
  }

  discuss(item: MakoFeedItem): void {
    this.sendToMako(item.widget?.type === 'pr' && item.action ? item.action : discussText(item));
  }

  go(item: MakoFeedItem): void {
    if (!item.action) return;
    if (item.kind === 'suggestion' && item.status === 'open') this.mako.decide(item.id, true).subscribe({ error: () => undefined });
    this.sendToMako(item.action);
  }

  markAllRead(): void {
    this.mako.read().subscribe({ next: () => this.mako.loadFeed().catch(() => undefined) });
  }

  openMako(tab: MakoTab): void {
    void openMakoExpanded(this.dialog, null, tab);
  }

  /** Pendência escolhida na lista: abre o card na Bancada (ou o épico na Mesa), como o sino do topo. */
  openPending(item: ExecutionUserPending): void {
    openPendingItem(this.router, this.roles, item);
  }

  scrollTo(id: string): void {
    (this.host.nativeElement as HTMLElement).querySelector('#' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private sendToMako(text: string): void {
    const k = this.mako.state()?.key;
    void openMakoExpanded(this.dialog, null, 'conversa');
    if (k) this.store.send(k, text);
  }

  private buildGreeting() {
    const hour = new Date().getHours();
    this.greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    const d = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    this.currentDate = d.charAt(0).toUpperCase() + d.slice(1);
  }

  get firstName(): string {
    const full: string = this.currentUser?.fullName || '';
    return full.split(' ')[0] || 'usuário';
  }
}
