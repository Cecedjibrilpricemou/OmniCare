// La suppression d'un compte ou d'une structure par le super administrateur
// (2026-11-29).
//
// **Rien n'est efface de la base.** Un compte est designe par ses
// consultations, ses ordonnances, ses ventes et le journal d'audit ; un
// dossier de soins se conserve. Le detruire, c'etait detruire l'histoire des
// soins de ses patients — et la base le refuse de toute facon.
//
// Supprimer, c'est donc :
//   - fermer le compte pour toujours (une contrainte SQL interdit de le
//     rouvrir, par quelque chemin que ce soit) ;
//   - **liberer son e-mail et son telephone** : l'e-mail est efface, le
//     telephone remplace par `supprime-<id>`. Les deux redeviennent libres pour
//     une nouvelle inscription — c'est ce que demandait l'administration ;
//   - couper ses sessions et ses connexions temps reel ;
//   - garder son nom, pour que l'historique dise toujours qui a soigne.
//
// Supprimer une structure, c'est la fermer pour toujours et supprimer chacun
// de ses comptes de la meme facon.
//
// Le motif est obligatoire, et la personne concernee est prevenue par e-mail,
// a son adresse, avant qu'elle soit liberee : l'administrateur de la
// structure, ou le titulaire du compte.
import { Role, RoleOfficine } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { deconnecterUtilisateur } from '../realtime/socket.server';
import { envoyerAvisSuppression } from './email.service';
import type { SuppressionCompteView, SuppressionStructureView } from '@baobaoheath/shared-types';

/** En deca, un motif n'explique rien. Le meme seuil que la suspension. */
export const MOTIF_MIN = 10;

type Auteur = { userId: string; role: Role };

/** Le telephone d'un compte supprime : unique, et qu'aucun numero reel ne peut prendre. */
export function telephoneLibere(id: string): string {
  return `supprime-${id}`;
}

function motifPropre(motif: string): string {
  const propre = (motif ?? '').trim();
  if (propre.length < MOTIF_MIN) {
    throw new ValidationError(
      `Le motif doit faire au moins ${MOTIF_MIN} caracteres : une suppression qu'on ne peut pas expliquer ne peut pas etre contestee`,
    );
  }
  return propre;
}

/**
 * Les raisons de refuser la suppression d'un compte.
 *
 * Fonction pure, exportee : ce sont les garde-fous, ils s'eprouvent sans base.
 */
export function refusSuppression(
  auteur: Auteur,
  cible: { id: string; role: Role; supprimeLe: Date | null },
  autresSuperAdminsActifs: number,
): string | null {
  if (auteur.userId === cible.id) return 'Vous ne pouvez pas supprimer votre propre compte';
  if (cible.supprimeLe) return 'Ce compte est deja supprime';
  // Supprimer le dernier super administrateur laisserait la plateforme sans
  // personne pour l'administrer, et rien ne permettrait de revenir en arriere.
  if (cible.role === 'SUPER_ADMIN' && autresSuperAdminsActifs === 0) {
    return "C'est le dernier super administrateur actif : le supprimer laisserait la plateforme sans administration";
  }
  return null;
}

/** Ce qu'on efface d'un compte supprime : les identifiants (Google compris) et la double authentification. */
function donneesSuppression(id: string, auteur: Auteur, motif: string, le: Date) {
  return {
    estActif: false,
    supprimeLe: le,
    motifSuppression: motif,
    idSupprimePar: auteur.userId,
    email: null,
    telephone: telephoneLibere(id),
    // Le compte Google redevient libre, comme l e-mail.
    googleSub: null,
    twoFaActive: false,
    twoFaSecret: null,
    twoFaActiveLe: null,
    twoFaDernierPas: null,
  };
}

/** Couper ce qui reste ouvert : les sessions, puis les connexions temps reel. */
async function couperAcces(ids: string[], motif: string): Promise<number> {
  const sessions = (await prisma.session.deleteMany({ where: { idUtilisateur: { in: ids } } })).count;
  // S1d : les codes de secours d'un compte supprime ne servent plus a rien.
  await prisma.codeSecours.deleteMany({ where: { idUtilisateur: { in: ids } } });
  for (const id of ids) {
    // Le compte est deja ferme, et chaque requete HTTP le verifie : un echec
    // ici n'annule rien.
    await deconnecterUtilisateur(id, motif).catch((error: unknown) => {
      logger.error('[SUPPRESSION] fermeture des sockets echouee', { id, error });
    });
  }
  return sessions;
}

type Destinataire = { email: string; prenom: string; nom: string };

/**
 * Les responsables d'une structure, a prevenir : son administrateur, ou pour
 * une pharmacie son titulaire (et son responsable designe).
 */
async function responsablesDe(idStructure: string, sauf: string[] = []): Promise<Destinataire[]> {
  const comptes = await prisma.utilisateur.findMany({
    where: {
      id: { notIn: sauf },
      supprimeLe: null,
      estActif: true,
      email: { not: null },
      OR: [
        { role: 'ADMIN_STRUCTURE', idStructure },
        {
          role: 'PHARMACIEN',
          pharmacienProfile: {
            idStructure,
            OR: [{ roleOfficine: RoleOfficine.TITULAIRE }, { estResponsable: true }],
          },
        },
      ],
    },
    select: { email: true, prenom: true, nom: true },
  });
  return comptes.filter((c): c is Destinataire => c.email !== null);
}

/** Prevenir sans bloquer : la suppression est faite, un e-mail perdu se relance par le registre. */
async function prevenir(avis: Parameters<typeof envoyerAvisSuppression>[0]): Promise<boolean> {
  try {
    await envoyerAvisSuppression(avis);
    return true;
  } catch (error) {
    logger.error('[SUPPRESSION] avis non envoye', { error });
    return false;
  }
}

// ── Un compte ─────────────────────────────────────────────────────

export async function supprimerCompte(auteur: Auteur, idCible: string, motif: string): Promise<SuppressionCompteView> {
  const propre = motifPropre(motif);

  const cible = await prisma.utilisateur.findUnique({
    where: { id: idCible },
    select: {
      id: true, role: true, prenom: true, nom: true, email: true, supprimeLe: true,
      idStructure: true, structure: { select: { nom: true } },
      pharmacienProfile: { select: { idStructure: true, structure: { select: { nom: true } } } },
    },
  });
  if (!cible) throw new NotFoundError('Compte introuvable');

  const autresSuperAdmins = cible.role === 'SUPER_ADMIN'
    ? await prisma.utilisateur.count({
        where: { role: 'SUPER_ADMIN', estActif: true, supprimeLe: null, id: { not: cible.id } },
      })
    : 1;
  const refus = refusSuppression(auteur, cible, autresSuperAdmins);
  if (refus) throw new ForbiddenError(refus);

  // Les responsables a prevenir se lisent avant : ensuite, le compte n'a plus
  // d'adresse, et sa structure se retrouve par le profil.
  const idStructure = cible.idStructure ?? cible.pharmacienProfile?.idStructure ?? null;
  const nomStructure = cible.structure?.nom ?? cible.pharmacienProfile?.structure?.nom ?? null;
  const responsables = idStructure ? await responsablesDe(idStructure, [cible.id]) : [];

  // Reclamation atomique : deux suppressions simultanees n'en font qu'une.
  const { count } = await prisma.utilisateur.updateMany({
    where: { id: cible.id, supprimeLe: null },
    data: donneesSuppression(cible.id, auteur, propre, new Date()),
  });
  if (count === 0) throw new ConflictError('Ce compte vient d etre supprime par quelqu un d autre');

  const sessionsFermees = await couperAcces([cible.id], propre);
  const nomComplet = `${cible.prenom} ${cible.nom}`;

  let avisEnvoyes = 0;
  if (cible.email) {
    if (await prevenir({ destinataire: cible.email, prenomNom: nomComplet, objet: 'COMPTE', motif: propre })) avisEnvoyes++;
  }
  for (const r of responsables) {
    if (await prevenir({
      destinataire: r.email, prenomNom: `${r.prenom} ${r.nom}`, objet: 'COMPTE_DE_LA_STRUCTURE',
      compte: nomComplet, nomStructure: nomStructure ?? undefined, motif: propre,
    })) avisEnvoyes++;
  }

  logger.info('[SUPPRESSION] compte supprime', { idCible: cible.id, parQui: auteur.userId, sessionsFermees, avisEnvoyes });
  return { id: cible.id, nomComplet, sessionsFermees, avisEnvoyes };
}

// ── Une structure ─────────────────────────────────────────────────

export async function supprimerStructure(auteur: Auteur, idStructure: string, motif: string): Promise<SuppressionStructureView> {
  const propre = motifPropre(motif);

  const structure = await prisma.structureSante.findUnique({
    where: { id: idStructure },
    select: {
      id: true, nom: true, supprimeeLe: true,
      structuresEnfants: { where: { supprimeeLe: null }, select: { nom: true } },
    },
  });
  if (!structure) throw new NotFoundError('Structure introuvable');
  if (structure.supprimeeLe) throw new ForbiddenError('Cette structure est deja supprimee');
  // Une pharmacie hospitaliere depend de son hopital : la laisser orpheline
  // laisserait des comptes ouverts sur une structure qui n'existe plus.
  if (structure.structuresEnfants.length > 0) {
    throw new ForbiddenError(
      `Supprimez d'abord ce qui depend de cette structure : ${structure.structuresEnfants.map((s) => s.nom).join(', ')}`,
    );
  }

  const comptes = await prisma.utilisateur.findMany({
    where: {
      supprimeLe: null,
      role: { not: 'PATIENT' },
      OR: [{ idStructure }, { pharmacienProfile: { idStructure } }],
    },
    select: { id: true, role: true, prenom: true, nom: true, email: true, supprimeLe: true },
  });
  for (const c of comptes) {
    const autres = c.role === 'SUPER_ADMIN'
      ? await prisma.utilisateur.count({
          where: { role: 'SUPER_ADMIN', estActif: true, supprimeLe: null, id: { notIn: comptes.map((x) => x.id) } },
        })
      : 1;
    const refus = refusSuppression(auteur, c, autres);
    if (refus) throw new ForbiddenError(`${c.prenom} ${c.nom} : ${refus}`);
  }

  const responsables = await responsablesDe(idStructure);
  const le = new Date();

  // Tout ou rien : une structure fermee dont un compte resterait ouvert
  // serait pire que pas de suppression du tout.
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.structureSante.updateMany({
      where: { id: idStructure, supprimeeLe: null },
      data: {
        estActive: false, estPartenaire: false, partenaireDepuis: null,
        supprimeeLe: le, motifSuppression: propre, idSupprimeePar: auteur.userId,
      },
    });
    if (count === 0) throw new ConflictError('Cette structure vient d etre supprimee par quelqu un d autre');
    for (const c of comptes) {
      await tx.utilisateur.update({ where: { id: c.id }, data: donneesSuppression(c.id, auteur, propre, le) });
    }
  });

  const sessionsFermees = await couperAcces(comptes.map((c) => c.id), propre);

  // Les responsables recoivent l'avis de la structure ; les autres membres,
  // celui de leur compte.
  let avisEnvoyes = 0;
  const adresses = new Set(responsables.map((r) => r.email));
  for (const r of responsables) {
    if (await prevenir({
      destinataire: r.email, prenomNom: `${r.prenom} ${r.nom}`, objet: 'STRUCTURE',
      nomStructure: structure.nom, motif: propre,
    })) avisEnvoyes++;
  }
  for (const c of comptes) {
    if (!c.email || adresses.has(c.email)) continue;
    if (await prevenir({
      destinataire: c.email, prenomNom: `${c.prenom} ${c.nom}`, objet: 'COMPTE',
      nomStructure: structure.nom, motif: propre,
    })) avisEnvoyes++;
  }

  logger.info('[SUPPRESSION] structure supprimee', {
    idStructure, parQui: auteur.userId, comptes: comptes.length, sessionsFermees, avisEnvoyes,
  });
  return { id: structure.id, nom: structure.nom, comptesSupprimes: comptes.length, sessionsFermees, avisEnvoyes };
}
