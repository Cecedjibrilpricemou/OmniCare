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
import { surConnexion } from './socket.server';

/** Un identifiant d'appel ou de conversation : court, sans surprise. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function idDe(charge: unknown, cle: 'idAppel' | 'idConversation'): string | null {
  const v = (charge as Record<string, unknown> | null)?.[cle];
  return typeof v === 'string' && ID.test(v) ? v : null;
}

type Accuse = (reponse: unknown) => void;
const accuse = (a: unknown): Accuse => (typeof a === 'function' ? (a as Accuse) : () => undefined);

export function brancherAppels(): void {
  surConnexion((socket: Socket, user: JwtPayload) => {
    if (!(ROLES_MESSAGERIE as readonly string[]).includes(user.role)) return;

    socket.on(EVENEMENTS_APPEL.lancer, (charge: unknown, ack: unknown) => {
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
