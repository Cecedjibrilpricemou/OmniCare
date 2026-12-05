// Lot O1 (2026-12-05) : prevenir un laboratoire qu'une demande d'analyses
// lui arrive.
//
// Jusqu'ici seul le patient etait prevenu : le laboratoire decouvrait la
// demande en ouvrant sa file. Desormais le responsable et l'accueil de la
// structure qui recoit sont prevenus, pour confier la demande a un
// laborantin. S'il n'y a ni l'un ni l'autre, ce sont les laborantins : une
// demande ne doit jamais arriver sans que personne le sache.
//
// A part de laboratoire.service et de hopital.service, qui l'appellent tous
// deux : l'un importe deja l'autre.
import type { Urgence } from '@baobaoheath/shared-types';
import { Role } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { aLaPermission } from './metiers.service';
import { notifierSansBloquer } from './notification.service';

export interface DemandeArrivee {
  id: string;
  numero: string;
  urgence: Urgence;
  patient: string;
  prescripteur: string;
  idEpisode: string;
}

/** « urgent », « urgence vitale », ou rien. */
export function mentionUrgence(urgence: Urgence): string {
  if (urgence === 'URGENCE_VITALE') return ' (urgence vitale)';
  if (urgence === 'URGENT') return ' (urgent)';
  return '';
}

/**
 * Le lien de la demande, selon l'espace de la personne. Le directeur d'un
 * laboratoire travaille dans l'espace du laboratoire ; celui d'un hopital et
 * l'accueil, dans l'espace de l'etablissement.
 */
export function lienDemande(role: string, typeStructure: string, idDemande: string): string {
  if (role === Role.TECHNICIEN_LABO) return `/laboratoire/demandes/${idDemande}`;
  if (role === Role.ADMIN_STRUCTURE && typeStructure === 'LABORATOIRE') return `/laboratoire/demandes/${idDemande}`;
  return `/hopital/laboratoire/demandes/${idDemande}`;
}

/**
 * Qui prevenir : le responsable et l'accueil (si son metier lui laisse les
 * demandes du laboratoire) ; a defaut, les laborantins.
 */
async function destinataires(idLaboratoire: string): Promise<{ id: string; role: Role }[]> {
  const comptes = await prisma.utilisateur.findMany({
    where: { idStructure: idLaboratoire, estActif: true, supprimeLe: null, role: { in: [Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL] } },
    select: { id: true, role: true },
  });
  const gardes: { id: string; role: Role }[] = [];
  for (const c of comptes) {
    if (c.role === Role.ADMIN_STRUCTURE || (await aLaPermission(c.id, c.role, 'ACCUEIL_LABO'))) gardes.push(c);
  }
  if (gardes.length > 0) return gardes;
  return prisma.utilisateur.findMany({
    where: { idStructure: idLaboratoire, estActif: true, supprimeLe: null, role: Role.TECHNICIEN_LABO },
    select: { id: true, role: true },
  });
}

/** Une demande arrive : nouvelle, ou renvoyee par un autre laboratoire. */
export async function notifierArriveeDemande(
  idLaboratoire: string,
  d: DemandeArrivee,
  redirigeePar?: string,
): Promise<void> {
  const structure = await prisma.structureSante.findUnique({ where: { id: idLaboratoire }, select: { type: true } });
  const type = structure?.type ?? '';
  const origine = redirigeePar ? ` Renvoyee par ${redirigeePar}.` : '';
  for (const p of await destinataires(idLaboratoire)) {
    const suite = p.role === Role.TECHNICIEN_LABO
      ? 'Personne ne peut la confier : prenez-la depuis la file.'
      : 'Confiez-la a un laborantin.';
    await notifierSansBloquer({
      idUtilisateur: p.id,
      type: 'DEMANDE_ANALYSE',
      titre: redirigeePar ? "Demande d'analyses renvoyee vers vous" : "Nouvelle demande d'analyses",
      contenu: `${d.numero} — ${d.patient}${mentionUrgence(d.urgence)}. Prescrite par ${d.prescripteur}.${origine} ${suite}`,
      lienAction: lienDemande(p.role, type, d.id),
      metadonnees: { idDemande: d.id, idEpisode: d.idEpisode },
    });
  }
}
