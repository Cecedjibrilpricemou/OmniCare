// shared/utils/rendez-vous-en-direct — suivre les rendez-vous en direct.
//
// Lot T3 (2026-12-12) : chaque changement d'un rendez-vous (entree dans la
// salle, presence confirmee ou corrigee, appel du medecin) arrive par le temps
// reel. Si la connexion temps reel est perdue, l'ecran se recharge de
// lui-meme toutes les 30 secondes, en secours.
import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';

import { SocketService } from '../../core/services/socket.service';

/** L'evenement emis par l'API a chaque changement d'un rendez-vous. */
export const EVENEMENT_RENDEZ_VOUS = 'rendez-vous:maj';

/** Le rechargement de secours, quand le temps reel est coupe. */
export const SECOURS_MS = 30_000;

export function suivreRendezVousEnDirect(socket: SocketService, destroyRef: DestroyRef, recharger: () => void): void {
  socket
    .on(EVENEMENT_RENDEZ_VOUS)
    .pipe(debounceTime(300), takeUntilDestroyed(destroyRef))
    .subscribe(() => recharger());
  const minuterie = setInterval(() => {
    if (!socket.connecte) recharger();
  }, SECOURS_MS);
  destroyRef.onDestroy(() => clearInterval(minuterie));
}
