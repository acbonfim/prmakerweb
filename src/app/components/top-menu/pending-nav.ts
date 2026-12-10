import { Router } from '@angular/router';
import { parseEpicKey } from '../epics/epic.logic';
import { ExecutionUserAction, ExecutionUserPending } from '../execution-plan/execution-plan.model';
import { RoleService } from '../../services/role.service';

/**
 * Abre a pendência no lugar certo (sino do topo e "aguardando você" da Início): épico (E<n>) na Mesa; card na Bancada; quem
 * é só de gestão (sem Bancada) vê o card no painel da Mesa.
 */
export function openPendingItem(router: Router, roles: RoleService, item: ExecutionUserPending): void {
  const epic = parseEpicKey(`${item.cardNumber ?? ''}`);
  if (epic && roles.canUseDesk) void router.navigate(['/auth/desk'], { queryParams: { epic, tab: 'items' } });
  else if (roles.canUseWorkbench) void router.navigate(['/auth/workbench'], { queryParams: { card: item.cardNumber } });
  else void router.navigate(['/auth/desk'], { queryParams: { card: item.cardNumber } });
}

export function pendingIcon(action: ExecutionUserAction): string {
  return action.type === 'question' ? 'help' : action.type === 'unblock' ? 'front_hand' : 'person';
}

export function pendingLabel(action: ExecutionUserAction): string {
  const plain = (t?: string | null) => (t ?? '').replace(/[`*_#>]/g, '').replace(/\s+/g, ' ').trim();
  if (action.type === 'question') return plain(action.text) || 'Pergunta';
  if (action.type === 'unblock') return `${action.title}: ${plain(action.text) || 'aguardando você'}`;
  return `Sua vez: ${action.title}`;
}
