import { Injectable, signal } from '@angular/core';

/**
 * 0131: os avisos de chave no topo das telas não se empilham — o da chave antiga (0130) tem prioridade sobre o
 * "Autorizar o Claude Code desta máquina".
 */
@Injectable({ providedIn: 'root' })
export class KeyBannersState {
  readonly legacyVisible = signal(false);
}
