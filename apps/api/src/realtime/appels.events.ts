// Lot M7 (2026-12-06) : les appels, cote socket. Chaque evenement est
// verifie comme une requete (qui, quel appel, quelle forme) avant d'aller au
// service ; une charge mal formee est ignoree. Rien ici ne fait tomber la
// socket.
import type { Socket } from 'socket.io';
import { EVENEMENTS_APPEL } from '@baobaoheath/shared-types';
import { logger } from '../config/logger';
import type { JwtPayload } from '../types/auth.types';
import * as appels from '../services/appels.service';
import { ROLES_MESSAGERIE } from '../services/messagerie.service';
import { lancerAppel } from '../services/seance-video.service';
import { estPraticien } from '../utils/praticien.util';
import { surConnexion } from './socket.server';

/** Un identifiant d'appel ou de conversation : court, sans surprise. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function idDe(charge: unknown, cle: 'idAppel' | 'idConversation' | 'idRendezVous'): string | null {
  const v = (charge as Record<string, unknown> | null)?.[cle];
  return typeof v === 'string' && ID.test(v) ? v : null;
}

type Accuse = (reponse: unknown) => void;
const accuse = (a: unknown): Accuse => (typeof a === 'function' ? (a as Accuse) : () => undefined);

export function brancherAppels(): void {
  surConnexion((socket: Socket, user: JwtPayload) => {
    const messagerie = (ROLES_MESSAGERIE as readonly string[]).includes(user.role);
    // Lot T4 : le patient et son medecin, pour l'appel d'une seance en ligne.
    const seance = user.role === 'PATIENT' || estPraticien(user.role);
    if (!messagerie && !seance) return;

    if (seance) {
      socket.on(EVENEMENTS_APPEL.lancerSeance, (charge: unknown, ack: unknown) => {
        const repondre = accuse(ack);
        const idRendezVous = idDe(charge, 'idRendezVous');
        const video = (charge as { video?: unknown } | null)?.video === true;
        if (!idRendezVous) { repondre({ ok: false, raison: 'interdit', message: 'Seance inconnue.' }); return; }
        lancerAppel(user, socket.id, idRendezVous, video)
          .then(repondre)
          .catch((e) => {
            logger.warn('[APPELS] seance', { erreur: (e as Error).message });
            repondre({ ok: false, raison: 'interdit', message: "L'appel n'a pas pu partir." });
          });
      });
    }

    if (messagerie) socket.on(EVENEMENTS_APPEL.lancer, (charge: unknown, ack: unknown) => {
      const repondre = accuse(ack);
      const idConversation = idDe(charge, 'idConversation');
      const video = (charge as { video?: unknown } | null)?.video === true;
      if (!idConversation) { repondre({ ok: false, raison: 'interdit', message: 'Conversation inconnue.' }); return; }
      appels.lancer(user, socket.id, idConversation, video)
        .then(repondre)
        .catch((e) => {
          logger.warn('[APPELS] lancer', { erreur: (e as Error).message });
          repondre({ ok: false, raison: 'interdit', message: "L'appel n'a pas pu partir." });
        });
    });

    socket.on(EVENEMENTS_APPEL.repondre, (charge: unknown, ack: unknown) => {
      const idAppel = idDe(charge, 'idAppel');
      accuse(ack)({ ok: !!idAppel && appels.repondre(user, socket.id, idAppel) });
    });

    socket.on(EVENEMENTS_APPEL.refuser, (charge: unknown) => {
      const idAppel = idDe(charge, 'idAppel');
      if (idAppel) appels.refuser(user, idAppel);
    });

    socket.on(EVENEMENTS_APPEL.raccrocher, (charge: unknown) => {
      const idAppel = idDe(charge, 'idAppel');
      if (idAppel) appels.raccrocher(user, socket.id, idAppel);
    });

    socket.on(EVENEMENTS_APPEL.signal, (charge: unknown) => {
      const idAppel = idDe(charge, 'idAppel');
      if (idAppel) appels.relayer(user, socket.id, idAppel, (charge as { donnees?: unknown }).donnees);
    });

    socket.on('disconnect', () => appels.deconnexion(socket.id));
  });
}
