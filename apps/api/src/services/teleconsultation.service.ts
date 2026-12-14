// src/services/teleconsultation.service.ts
//
// Lot T1 (2026-12-11) : la demande de teleconsultation, cote serveur.
//
// Le patient qui choisit « En ligne » repond a quatre questions, teste son
// appareil et accepte les conditions. Ce service :
//   - dit si la consultation en ligne est ouverte (reglage de
//     l'administration, et un texte de conditions publie) ;
//   - verifie, a l'envoi, que le patient a accepte la version en vigueur ;
//   - calcule le conseil « plutot au cabinet », qui ne bloque jamais ;
//   - fournit au test de l'appareil un bloc d'octets pour mesurer la
//     connexion (les serveurs du relais, ceux des appels du lot M7, sont
//     servis par la route avec `serveursAppel`).
//
// Les signes d'urgence ne passent jamais par ici : la demande s'arrete sur
// l'appareil du patient, et une demande arretee n'existe pas.
import { randomBytes } from 'crypto';
import { raisonsConseilCabinet } from '@baobaoheath/shared-types';
import type {
  PreparationTeleconsultationDto, PreparationTeleconsultationView, TeleconsultationInfoView,
} from '@baobaoheath/shared-types';
import { ConsentScope } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError } from '../utils/app-error';
import { LANGUE_DE_REPLI, texteEnVigueur, vueTexte } from './consentement.service';
import { getValeursParametres } from './parametres.service';
import { consultationsProposees } from './regles-teleconsultation.service';

/** La taille du bloc qui mesure la connexion : 256 Ko. */
export const OCTETS_TEST_DEBIT = 256 * 1024;

async function compte(userId: string): Promise<{ langue: string; aUnEmail: boolean }> {
  const u = await prisma.utilisateur.findUnique({ where: { id: userId }, select: { langue: true, email: true } });
  return { langue: u?.langue ?? LANGUE_DE_REPLI, aUnEmail: Boolean(u?.email) };
}

/**
 * 2026-12-12 : le numero d'urgence montre au patient qui signale un signe
 * d'urgence. D'abord celui de sa structure par defaut, proche de lui et qui
 * le connait ; sinon celui de la plateforme ; sinon aucun (le message dit
 * quand meme d'aller a l'hopital ou au centre de sante le plus proche).
 * Une structure fermee ou supprimee ne compte pas.
 */
async function urgenceDuPatient(
  userId: string,
  numeroPlateforme: string,
): Promise<{ numeroUrgence: string; structureUrgence: string | null }> {
  const p = await prisma.patientProfile.findUnique({
    where: { idUtilisateur: userId },
    select: { structurePreferee: { select: { nom: true, telephoneUrgence: true, estActive: true, supprimeeLe: true } } },
  });
  const s = p?.structurePreferee;
  const numero = s?.telephoneUrgence?.trim();
  if (s && numero && s.estActive && !s.supprimeeLe) return { numeroUrgence: numero, structureUrgence: s.nom };
  return { numeroUrgence: numeroPlateforme.trim(), structureUrgence: null };
}

async function langueDuCompte(userId: string): Promise<string> {
  return (await compte(userId)).langue;
}

/**
 * Ce que l'ecran du patient doit savoir avant de proposer « En ligne ».
 *
 * **Ouverte seulement si les deux sont la** : le reglage de l'administration
 * et un texte de conditions publie. On ne consent pas a un texte qui n'existe
 * pas.
 */
export async function infoTeleconsultation(userId: string): Promise<TeleconsultationInfoView> {
  const [{ teleconsultation }, { langue, aUnEmail }] = await Promise.all([getValeursParametres(), compte(userId)]);
  const trouve = await texteEnVigueur(ConsentScope.TELECONSULTATION, langue);
  const ouverte = teleconsultation.ouverte && trouve !== null;
  // Lot T2 : fermee pour le pays, elle l'est partout. Lot T7 : chaque
  // etablissement vient avec ses consultations en ligne et leur prix.
  const consultations = ouverte ? await consultationsProposees() : {};
  return {
    ouverte,
    ...(await urgenceDuPatient(userId, teleconsultation.numeroUrgence)),
    texteConsentement: trouve ? vueTexte(trouve.texte, trouve.langueDemandee) : null,
    etablissements: Object.keys(consultations),
    consultations,
    aUnEmail,
  };
}

/** Refuse tant que l'administration n'a pas ouvert la consultation en ligne. */
export async function exigerOuverte(): Promise<void> {
  const { teleconsultation } = await getValeursParametres();
  if (!teleconsultation.ouverte) throw new ForbiddenError("La consultation en ligne n'est pas encore ouverte");
}

/**
 * Les donnees de la preparation, verifiees, pretes a etre creees avec la
 * demande.
 *
 * **La version acceptee doit etre celle en vigueur** dans la langue du
 * patient : si l'administration publie un nouveau texte pendant qu'il remplit
 * sa demande, il relit avant d'envoyer.
 */
export async function preparationPourDemande(
  userId: string,
  preparation: PreparationTeleconsultationDto,
  idTexteConsentement: string,
): Promise<PreparationTeleconsultationDto & { conseilCabinet: boolean; idTexteConsentement: string }> {
  await exigerOuverte();
  const trouve = await texteEnVigueur(ConsentScope.TELECONSULTATION, await langueDuCompte(userId));
  if (!trouve) throw new ConflictError("La consultation en ligne n'a pas encore de conditions publiees");
  if (trouve.texte.id !== idTexteConsentement) {
    throw new ConflictError('Les conditions de la consultation en ligne ont change : relisez-les avant d envoyer');
  }
  return {
    appareil: preparation.appareil,
    connexion: preparation.connexion,
    endroitCalme: preparation.endroitCalme,
    peutMontrer: preparation.peutMontrer,
    testAppareil: preparation.testAppareil,
    conseilCabinet: raisonsConseilCabinet(preparation).length > 0,
    idTexteConsentement,
  };
}

type PreparationRow = PreparationTeleconsultationDto & {
  conseilCabinet: boolean;
  consentiLe: Date;
  texteConsentement: { version: number };
};

export function vuePreparation(p: PreparationRow): PreparationTeleconsultationView {
  const reponses: PreparationTeleconsultationDto = {
    appareil: p.appareil,
    connexion: p.connexion,
    endroitCalme: p.endroitCalme,
    peutMontrer: p.peutMontrer,
    testAppareil: p.testAppareil,
  };
  return {
    ...reponses,
    conseilCabinet: p.conseilCabinet,
    raisonsConseil: raisonsConseilCabinet(reponses),
    consentiLe: p.consentiLe.toISOString(),
    versionConsentement: p.texteConsentement.version,
  };
}

/**
 * Un bloc d'octets au hasard, pour mesurer la connexion. Au hasard pour que
 * rien ne le compresse en route : la mesure serait fausse.
 */
export async function blocTestDebit(): Promise<Buffer> {
  await exigerOuverte();
  return randomBytes(OCTETS_TEST_DEBIT);
}
