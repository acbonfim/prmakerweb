import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { RoleService } from './role.service';

export interface UserIntegrationField {
  key: string;
  /** Valor do usuário (ou sugestão do admin, ver suggested). Sempre null para campo sensível. */
  value: string | null;
  hasValue: boolean;
  sensitive: boolean;
  suggested: boolean;
  /** false = fixo, definido pelo administrador (somente leitura). */
  editable: boolean;
  /** Nome amigável do campo (0011); null = exibir a chave. */
  label?: string | null;
  /** Campo do usuário que não é obrigatório (0011). */
  optional?: boolean;
  /** Sem valor do usuário, vale o valor global (em value, com suggested = true) (0011). */
  usesGlobalDefault?: boolean;
  /** Campo fixo que não aparece em "Minhas integrações" (0011). */
  hidden?: boolean;
  /** Lista de escolha (0032): valor global + sugestões do administrador. */
  suggestions?: string[];
  /** Ajuda do campo definida pelo administrador (0032). */
  help?: string | null;
  /** 0102: valores fechados do catálogo (ex.: Perguntas da Base Solvace) — lista de escolha com rótulos. */
  options?: UserIntegrationFieldOption[];
}

export interface UserIntegrationFieldOption {
  value: string;
  label: string;
}

export interface UserIntegration {
  pluginId: number;
  description: string;
  configured: boolean;
  /** Opcional (0007): sem configuração, só o recurso dele fica indisponível (não bloqueia a tela). */
  optional?: boolean;
  fields: UserIntegrationField[];
  updatedAt: string | null;
  /** 0108: como o segredo foi obtido (GitHub pela web, pelo gh desta máquina ou token colado); null = sem registro. */
  connection?: UserIntegrationConnection | null;
}

/** 0108: resumo não sensível da conexão (nada de token). */
export interface UserIntegrationConnection {
  method: 'oauth' | 'gh' | 'token' | string;
  account: string | null;
  status: 'ok' | 'reconnect' | string;
  expiresAt: string | null;
  renewable: boolean;
  access: 'ok' | 'restricted' | 'sso' | 'none' | 'unknown' | string | null;
  accessMessage: string | null;
  organization: string | null;
  checkedAt: string | null;
}

export interface UserIntegrationStatus {
  ready: boolean;
  pending: { pluginId: number; description: string }[];
}

/**
 * "Minhas integrações" (feature 0002): plugins de uso pessoal que cada usuário configura com os
 * próprios valores (ex.: token do GitHub/Azure DevOps). O status é compartilhado pela aplicação
 * (menu do usuário, bloqueio da tela de PR).
 */
@Injectable({ providedIn: 'root' })
export class UserIntegrationService {
  private http = inject(HttpClient);
  private baseUrl = `${environment.apiUrl}UserIntegration`;

  readonly integrations = signal<UserIntegration[]>([]);
  readonly status = signal<UserIntegrationStatus | null>(null);
  readonly loading = signal(false);

  private roles = inject(RoleService);

  /**
   * true enquanto houver plugin de uso pessoal sem configuração (ou status ainda desconhecido = false). 0099 (ajustes 2):
   * para o perfil Gestão (management sem papel de dev) só o Azure DevOps conta — GitHub, Teams etc. não são do perfil.
   */
  readonly hasPending = computed(() => {
    const pending = this.status()?.pending ?? [];
    const managementOnly = this.roles.isManagementOnly;
    return pending.some(p => !managementOnly || p.description === 'AzureDevOps Configurations');
  });

  async loadStatus(): Promise<UserIntegrationStatus | null> {
    try {
      const status = await firstValueFrom(this.http.get<UserIntegrationStatus>(`${this.baseUrl}/status`));
      this.status.set(status);
      return status;
    } catch (e) {
      console.error('Falha ao carregar o status das integrações pessoais', e);
      return this.status();
    }
  }

  async loadIntegrations(): Promise<UserIntegration[]> {
    this.loading.set(true);
    try {
      const list = await firstValueFrom(this.http.get<UserIntegration[]>(this.baseUrl));
      this.integrations.set(list ?? []);
      this.updateStatusFrom(list ?? []);
      return list ?? [];
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Salva os valores de um plugin. Segredo omitido (ou null) mantém o valor salvo; "" limpa.
   */
  async save(pluginId: number, values: Record<string, string | null>): Promise<UserIntegration> {
    const saved = await firstValueFrom(this.http.put<UserIntegration>(`${this.baseUrl}/${pluginId}`, { values }));
    const list = this.integrations().map(i => (i.pluginId === saved.pluginId ? saved : i));
    this.integrations.set(list);
    this.updateStatusFrom(list);
    return saved;
  }

  /**
   * Mesma regra do backend (`UserIntegration/status`): só as integrações obrigatórias contam. Opcional sem configuração
   * (ex.: a chave pessoal do Claude) só deixa o recurso dela indisponível — antes ela entrava aqui e, depois de abrir
   * "Minhas integrações", a tela de PR ficava bloqueada.
   */
  private updateStatusFrom(list: UserIntegration[]): void {
    const pending = list.filter(i => !i.configured && !i.optional).map(i => ({ pluginId: i.pluginId, description: i.description }));
    this.status.set({ ready: pending.length === 0, pending });
  }
}
