import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MORPH_PANEL_CLASS, canMorphFrom, morphDialogFromOrigin } from '../../helpers/dialog-morph';
import { MakoTab } from '../../services/mako.logic';

/**
 * 0124: visão expandida do Mako — a tela com as abas num painel grande por cima do que está aberto (sem mudar a rota), crescendo
 * a partir do botão/popover. "Ir para a tela" (dentro dela) é quem leva à rota `auth/mako`.
 */
export async function openMakoExpanded(dialog: MatDialog, origin?: HTMLElement | null, tab: MakoTab = 'feed',
  closeTo?: () => HTMLElement | null | undefined): Promise<MatDialogRef<unknown>> {
  const open = dialog.openDialogs.find((d) => (d.componentInstance as { embedded?: boolean } | null)?.embedded === true && d.id.startsWith('mako-'));
  if (open) return open;
  const { MakoPageComponent } = await import('../../pages/authenticated/mako/mako-page.component');
  const narrow = window.innerWidth < 768;
  const morph = canMorphFrom(origin) ? origin : null;
  const ref = dialog.open(MakoPageComponent, {
    id: `mako-${Date.now()}`,
    data: { tab },
    width: narrow ? '100vw' : '1180px',
    maxWidth: narrow ? '100vw' : '96vw',
    height: narrow ? '100dvh' : '90vh',
    panelClass: ['plan-chat-panel', 'mako-expanded-panel', ...(narrow ? ['case-chat-panel--full'] : []), ...(morph ? [MORPH_PANEL_CLASS] : [])],
    backdropClass: 'plan-chat-backdrop',
    autoFocus: false,
    restoreFocus: true,
    ...(morph ? { enterAnimationDuration: 0, exitAnimationDuration: 0 } : {})
  });
  if (morph) morphDialogFromOrigin(ref, morph, { closeTo });
  return ref;
}
