import { Routes } from '@angular/router';
import { AuthGuard } from './auth/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then(m => m.Login)
  },
  {
    path: 'auth',
    loadChildren: () => import('./pages/authenticated/authenticated.routes').then(m => m.AUTHENTICATED_ROUTES)
  },
  {
    // Link público (somente leitura) da passagem de conhecimento, acessível sem login.
    // Tela cheia, sem menus/topbar. A URL termina com o número do card.
    path: 'handover/:cardNumber',
    loadComponent: () => import('./pages/public/handover-view/handover-view.component').then(m => m.HandoverViewComponent)
  },
  {
    // 0131: o Claude Code desta máquina pede acesso ao PRMake (OAuth do MCP) — "Permitir". Exige login (volta para cá
    // com o pedido depois de entrar); tela cheia, fora do layout (sem guia, tour nem menus).
    path: 'oauth/consent',
    canActivate: [AuthGuard],
    loadComponent: () => import('./pages/public/oauth-consent/oauth-consent.component').then(m => m.OAuthConsentComponent)
  },
  {
    // 0132: a linha de instalação abre aqui com o código do terminal — "Conectar esta máquina ao seu PRMake?" (Permitir).
    // Exige login (volta para cá com o código depois de entrar); tela cheia, fora do layout.
    path: 'maquina/conectar',
    canActivate: [AuthGuard],
    loadComponent: () => import('./pages/public/machine-pair/machine-pair.component').then(m => m.MachinePairComponent)
  },
  {
    // Primeiro acesso / redefinição de senha (link enviado por e-mail). Sem login.
    path: 'first-access',
    loadComponent: () => import('./pages/public/first-access/first-access.component').then(m => m.FirstAccessComponent)
  },
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full'
  },
  {
    path: '**',
    redirectTo: 'auth/dashboard',
    pathMatch: 'full'
  }
];
