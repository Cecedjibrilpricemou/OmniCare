// src/services/salle-teleconsultation.service.ts
//
// Lot T3 (2026-12-12) : la salle d'attente de la consultation en ligne, cote
// patient.
//
// Le patient entre dans la salle de 5 minutes avant a 15 minutes apres
// l'heure, **si la seance est payee** (paiement en ligne obligatoire avant la
// seance). Non payee, la salle reste fermee ; il peut encore payer pendant la
// fenetre, puis entrer. Il peut sortir et revenir : on garde l'heure de sa
// premiere entree, et l'on montre s'il est dans la salle en ce moment.
//
// **Son clic note la presence** (regle du 6 decembre) : la seance passe a
// PRESENT et le patient entre aussitot dans la file du medecin, par ordre
// d'arrivee. L'accueil confirme ensuite, ou corrige (« pas arrive »).
//
// Rien n'est enregistre : ni image ni son. Le test de l'appareil reste sur
// l'appareil du patient.
import { fenetreSalle, type SeancePatientView } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { diffuserRendezVous } from '../realtime/rendez-vous.events';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/app-error';
import { formaterQuand } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';
import { CHAMPS_DECLARES_PATIENT, CHAMPS_SEANCE, SELECTION_FACTURE_SEANCE, argentSeance, vueSeancePatient } from './seance-teleconsultation';
import { exigerOuverte } from './teleconsultation.service';

const SELECTION = {
  ...CHAMPS_SEANCE,
  // Le patient revoit ce qu'il a declare ; ces reponses ne vont qu'a lui.
  ...CHAMPS_DECLARES_PATIENT,
  idEpisode: true,
  medecin: { select: { id: true, prenom: true, nom: true, role: true } },
  patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
  episode: { select: { idStructure: true, factureVisite: { select: SELECTION_FACTURE_SEANCE } } },
} as const;

/** Une seance ou le patient peut encore entrer, ou revenir. */
const STATUTS_SALLE = ['PLANIFIE', 'PRESENT', 'EN_CONSULTATION'];

async function seanceDuPatient(idUtilisateur: string, idRendezVous: string) {
  const rdv = await prisma.rendezVous.findFirst({
    where: { id: idRendezVous, mode: 'EN_LIGNE', patient: { idUtilisateur } },
    select: SELECTION,
  });
  if (!rdv || !rdv.medecin) throw new NotFoundError('Seance en ligne introuvable');
  return { ...rdv, medecin: rdv.medecin };
}

async function relire(idRendezVous: string): Promise<SeancePatientView> {
  const rdv = await prisma.rendezVous.findUniqueOrThrow({ where: { id: idRendezVous }, select: SELECTION });
  return vueSeancePatient({ ...rdv, medecin: rdv.medecin! }, rdv.episode?.factureVisite);
}

/** « Je suis dans la salle ». */
export async function entrerDansLaSalle(
  idUtilisateur: string,
  idRendezVous: string,
  maintenant = new Date(),
): Promise<SeancePatientView> {
  await exigerOuverte();
  const rdv = await seanceDuPatient(idUtilisateur, idRendezVous);
  if (!STATUTS_SALLE.includes(rdv.statut)) throw new ConflictError("Cette seance n'est plus ouverte");

  const { ouvre, ferme } = fenetreSalle(rdv.prevuLe);
  if (maintenant < ouvre) throw new ConflictError(`La salle ouvre a ${formaterQuand(ouvre)}`);
  if (maintenant > ferme) throw new ConflictError('La salle est fermee');
  if (argentSeance(rdv.episode?.factureVisite).resteGnf > 0) {
    throw new ForbiddenError("Payez la seance pour entrer dans la salle d'attente");
  }

  // La premiere entree note la presence : PRESENT, arrivee a cette heure. Un
  // retour ne change ni l'une ni l'autre.
  const premiere = await prisma.rendezVous.updateMany({
    where: { id: idRendezVous, statut: 'PLANIFIE', entreSalleLe: null },
    data: { statut: 'PRESENT', arriveeLe: maintenant, entreSalleLe: maintenant, dansLaSalle: true },
  });
  if (premiere.count === 0) {
    await prisma.rendezVous.update({ where: { id: idRendezVous }, data: { dansLaSalle: true } });
  } else {
    // Le medecin le voit dans sa file ; l'accueil doit confirmer.
    await notifierSansBloquer({
      idUtilisateur: rdv.medecin.id,
      type: 'RAPPEL_RENDEZ_VOUS',
      titre: 'Votre patient est dans la salle',
      contenu: `${rdv.patient.utilisateur.prenom} ${rdv.patient.utilisateur.nom} attend sa consultation en ligne.`,
      lienAction: '/medecin/agenda',
      metadonnees: { idRendezVous, idEpisode: rdv.idEpisode },
    });
  }
  if (premiere.count > 0 && rdv.episode?.idStructure) {
    const accueil = await prisma.utilisateur.findMany({
      where: { idStructure: rdv.episode.idStructure, role: 'AGENT_ACCUEIL', estActif: true },
      select: { id: true },
      take: 5,
    });
    for (const a of accueil) {
      await notifierSansBloquer({
        idUtilisateur: a.id,
        type: 'RAPPEL_RENDEZ_VOUS',
        titre: "Patient dans la salle d'attente en ligne",
        contenu: `${rdv.patient.utilisateur.prenom} ${rdv.patient.utilisateur.nom} est dans la salle d'attente. Confirmez sa presence.`,
        lienAction: '/hopital/teleconsultations',
        metadonnees: { idRendezVous },
      });
    }
  }

  await diffuserRendezVous(idRendezVous);
  return relire(idRendezVous);
}

/** Le patient sort de la salle ; il pourra revenir pendant la fenetre. */
export async function quitterLaSalle(idUtilisateur: string, idRendezVous: string): Promise<SeancePatientView> {
  await seanceDuPatient(idUtilisateur, idRendezVous);
  await prisma.rendezVous.update({ where: { id: idRendezVous }, data: { dansLaSalle: false } });
  await diffuserRendezVous(idRendezVous);
  return relire(idRendezVous);
}
