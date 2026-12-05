// La messagerie en direct (lot 5, 2026-12-05) : ce que la socket d'un membre
// du personnel fait pour la messagerie.
//
//   - A la connexion : ce qui l'attendait lui est parvenu (coches doubles
//     grises chez les auteurs), et ses correspondants le voient en ligne.
//   - A la derniere deconnexion : ils le voient hors ligne. Rien n'est garde
//     de l'heure : pas de « vu a ».
//   - « messagerie:ecrit » : il est en train d'ecrire. Une fois toutes les
//     deux secondes au plus ; l'identifiant de conversation est verifie comme
//     pour une requete.
//
// Rien ici ne fait tomber la socket : une erreur se note et s'oublie.
import type { Socket } from 'socket.io';
import { logger } from '../config/logger';
import type { JwtPayload } from '../types/auth.types';
import * as messagerie from '../services/messagerie.service';
import { estConnecte, surConnexion } from './socket.server';

/** Un signal « ecrit » par socket au plus toutes les deux secondes. */
const INTERVALLE_ECRITURE_MS = 2000;

function sansBruit(promesse: Promise<unknown>, quoi: string): void {
  promesse.catch((e) => logger.warn(`[MESSAGERIE] ${quoi}`, { erreur: (e as Error).message }));
}

export function brancherMessagerie(): void {
  surConnexion((socket: Socket, user: JwtPayload) => {
    if (!(messagerie.ROLES_MESSAGERIE as readonly string[]).includes(user.role)) return;

    sansBruit(messagerie.connexion(user), 'connexion');

    let dernierSignal = 0;
    socket.on(messagerie.EVENEMENTS.ecrit, (charge: unknown) => {
      const idConversation = (charge as { idConversation?: unknown } | null)?.idConversation;
      if (typeof idConversation !== 'string' || idConversation.length === 0 || idConversation.length > 64) return;
      const maintenant = Date.now();
      if (maintenant - dernierSignal < INTERVALLE_ECRITURE_MS) return;
      dernierSignal = maintenant;
      sansBruit(messagerie.signalerEcriture(user, idConversation), 'ecriture');
    });

    socket.on('disconnect', () => {
      sansBruit((async () => {
        if (!(await estConnecte(user.userId))) await messagerie.signalerPresence(user.userId, false);
      })(), 'deconnexion');
    });
  });
}
