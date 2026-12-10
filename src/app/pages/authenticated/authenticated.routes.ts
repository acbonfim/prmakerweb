import { Routes } from '@angular/router';
import {PageContainerComponent} from '../../components/page-container/page-container.component';
import {Component} from '@angular/core';
import {AuthGuard} from '../../auth/auth.guard';
import {AdminGuard} from '../../auth/admin.guard';
import {roleGuard} from '../../auth/role.guard';
import {pluginSettingsLeaveGuard} from './plugin-settings/plugin-settings.guard';

export const AUTHENTICATED_ROUTES: Routes = [
  {
    path: '',
    component: PageContainerComponent,
    children: [
      {
        path: 'dashboard',
        // 0099 (ajustes 2): management sem papel de dev começa na Mesa.
        data: { tab: { title: 'Início', icon: 'home' }, access: 'not-management-only', redirect: '/auth/desk' },
        canActivate: [AuthGuard, roleGuard],
        loadComponent: () => import('./home/home.component').then(m => m.HomeComponent)
      },
      {
        // 0085: Bancada do card — itens de trabalho, plano, especialista e timeline do card (a tela de PR não muda).
        // 0099 (ajustes 2): management sem papel de dev não acessa a Bancada → Mesa (com o card, se vier).
        path: 'workbench',
        data: { tab: { title: 'Bancada', icon: 'handyman', card: true }, access: 'workbench', redirect: '/auth/desk' },
        canActivate: [AuthGuard, roleGuard],
        loadComponent: () => import('./workbench/workbench.component').then(m => m.WorkbenchComponent)
      },
      {
        // 0099: Mesa de gestão — épicos (temas de trabalho), itens de gestão, cards e board do DevOps.
        // URL: ?epic=<n>&card=<id>&item=<n>&tab=board|items|cards|files|reported
        // 0099 (ajustes 2): só admin ou management; os demais voltam ao Início.
        path: 'desk',
        data: {
          tab: { title: 'Gestão', icon: 'space_dashboard', card: false },
          access: 'desk', redirect: '/auth/dashboard', message: 'A Mesa de gestão é só para admin ou o papel Gestão (management).'
        },
        canActivate: [AuthGuard, roleGuard],
        loadComponent: () => import('./desk/desk.component').then(m => m.DeskComponent)
      },
      // ── Tela de Pull Request (DESATIVADA): o tratamento do card é feito pela Bancada; o componente continua no código.
      // Link antigo (favorito, aba salva) → Bancada com o mesmo card; sem card → Início, onde fica o aviso do desligamento.
      // Para reativar: troque o redirecionamento pela rota comentada abaixo e descomente o item "Pull Requests" no side-menu.
      // {
      //   path: 'register',
      //   data: { tab: { title: 'Pull Request', icon: 'merge', card: true } },
      //   canActivate: [AuthGuard],
      //   loadComponent: () => import('./register/register.component').then(m => m.RegisterComponent)
      // },
      {
        path: 'register',
        redirectTo: ({ queryParams }) => {
          const card = `${queryParams['card'] ?? ''}`.trim();
          return /^\d+$/.test(card) ? `/auth/workbench?card=${card}` : '/auth/dashboard';
        }
      },
      {
        path: 'client-access',
        data: { tab: { title: 'Acesso de clientes', icon: 'vpn_key' } },
        canActivate: [AuthGuard],
        loadComponent: () => import('./client-access/client-access.component').then(m => m.ClientAccessComponent)
      },
      {
        path: 'user',
        data: { tab: { title: 'Usuários', icon: 'manage_accounts' } },
        loadChildren: () => import('./user/user.routes').then(m => m.USER_ROUTES)
      },
      {
        path: 'services',
        data: { tab: { title: 'Serviços', icon: 'lan' } },
        canActivate: [AuthGuard, AdminGuard],
        loadComponent: () => import('./services/services.component').then(m => m.ServicesComponent)
      },
      {
        // 0086: configurações por seção (a grade de plugins e o editor da 0032 ficam em "Plugins (avançado)").
        path: 'plugin-manager',
        data: { tab: { title: 'Configurações', icon: 'tune' } },
        canActivate: [AuthGuard, AdminGuard],
        canDeactivate: [pluginSettingsLeaveGuard],
        loadComponent: () => import('./plugin-settings/plugin-settings-page.component').then(m => m.PluginSettingsPageComponent)
      },
      {
        // 0098: governança do PRMake (admin) — trilha, métricas, regras/guardrails, hooks e configurações; aba em `?aba=`.
        path: 'governance',
        data: { tab: { title: 'Governança', icon: 'policy' } },
        canActivate: [AuthGuard, AdminGuard],
        loadComponent: () => import('./governance/governance-page.component').then(m => m.GovernancePageComponent)
      },
      {
        // 0097: leitura aberta a todo usuário autenticado (gerar/aprovar seguem os flags da API dentro da tela).
        path: 'reverse-engineering',
        data: { tab: { title: 'Engenharia reversa', icon: 'biotech' } },
        canActivate: [AuthGuard],
        loadComponent: () => import('./reverse-engineering/reverse-engineering.component').then(m => m.ReverseEngineeringComponent)
      },
      {
        // 0122: grupos do Teams (todos) — cadastro com a URL do Workflow, modelos de mensagem e histórico; aba em `?aba=`.
        // 0123: Mako, o assistente pessoal (todos os papéis; a conversa e os dados são só da pessoa).
        path: 'mako',
        data: { tab: { title: 'Mako', icon: 'smart_toy' } },
        canActivate: [AuthGuard],
        loadComponent: () => import('./mako/mako-page.component').then(m => m.MakoPageComponent)
      },
      {
        path: 'teams-groups',
        data: { tab: { title: 'Grupos do Teams', icon: 'forum' } },
        canActivate: [AuthGuard],
        loadComponent: () => import('./teams-groups/teams-groups-page.component').then(m => m.TeamsGroupsPageComponent)
      },
      {
        path: 'promotions',
        // Admin e support promovem (a API exige o mesmo).
        data: { tab: { title: 'Promoção de PRs', icon: 'rocket_launch' }, roles: ['admin', 'support'], message: 'A promoção de PRs é só para admin ou support.' },
        canActivate: [AuthGuard, roleGuard],
        loadComponent: () => import('./promotion/promotion.component').then(m => m.PromotionComponent)
      },
      {
        path: 'architecture',
        data: { tab: { title: 'Base Solvace', icon: 'account_tree' } },
        canActivate: [AuthGuard],
        loadComponent: () => import('./architecture/architecture.component').then(m => m.ArchitectureComponent)
      },
      // ── Férias (DESATIVADO): as telas e as rotas de férias estão escondidas — quem abrir a URL cai no redirecionamento padrão.
      // Para reativar: descomente as três rotas abaixo e os itens "Férias", "Meus Períodos" e "Aprovar Férias" no side-menu.
      // {
      //   path: 'vacations',
      //   data: { tab: { title: 'Férias', icon: 'beach_access' } },
      //   canActivate: [AuthGuard],
      //   loadComponent: () => import('./vacations/vacations.component').then(m => m.VacationsComponent)
      // },
      // {
      //   path: 'vacation-balances',
      //   data: { tab: { title: 'Meus períodos', icon: 'event_available' } },
      //   canActivate: [AuthGuard],
      //   loadComponent: () => import('./vacations/vacation-balances.component').then(m => m.VacationBalancesComponent)
      // },
      // {
      //   path: 'vacation-approvals',
      //   data: { tab: { title: 'Aprovar férias', icon: 'assignment_turned_in' } },
      //   canActivate: [AuthGuard],
      //   loadComponent: () => import('./vacations/vacation-approvals.component').then(m => m.VacationApprovalsComponent)
      // },
      {
        path: '',
        redirectTo: 'dashboard',
        pathMatch: 'full'
      }
    ],
  }

];
