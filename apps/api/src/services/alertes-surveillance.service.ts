// services/alertes-surveillance.service.ts — les alertes par e-mail (S7a,
// 2026-12-13).
//
// Toutes les 5 minutes (job.service.ts), on regarde :
//   - les connexions echouees des 15 dernieres minutes (la base les garde,
//     une ligne par echec : evenements_connexion) ;
//   - les refus d'acces (403) et les erreurs du serveur (5xx) des 15
//     dernieres minutes (surveillance-compteurs.service.ts) ;
//   - l'export massif : un compte qui exporte plus de N fois en une heure,
//     ou qui ouvre trop de dossiers (le detecteur d'anomalies EF-12-06) ;
//   - l'etat des sauvegardes, des copies distantes et des essais de
//     restauration, que le service sauvegarde partage en lecture seule.
//
// **Pas d'avalanche.** Une alerte part quand un probleme commence ; tant
// qu'il dure, un rappel au plus par heure (par jour pour les sauvegardes) ;
// un message « retour a la normale » quand il cesse. Chaque e-mail parti
// laisse une ligne dans alertes_surveillance.
//
// **Des chiffres seulement.** Ni nom, ni donnee medicale, ni mot de passe,
// ni adresse IP : un e-mail peut etre lu sur un telephone perdu. Pour un
// compte, on dit son role, jamais qui il est. Le detail se lit dans le
// journal, une fois connecte.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Role, TypeEvenementConnexion } from '../config/generated/client/client';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { ValidationError } from '../utils/app-error';
import { detecter } from './anomalie.service';
import { envoyerAlerteSurveillance } from './email.service';
import { exportsParCompte, totalDepuis } from './surveillance-compteurs.service';

export type TypeAlerte =
  | 'CONNEXIONS_ECHOUEES'
  | 'REFUS_ACCES'
  | 'ERREURS_SERVEUR'
  | 'EXPORT_MASSIF'
  | 'SAUVEGARDE'
  | 'COPIE_DISTANTE'
  | 'ESSAI_RESTAURATION';

type Etat = 'ALERTE' | 'RAPPEL' | 'RETOUR_NORMALE' | 'INFO' | 'ESSAI';

export interface Constat {
  type: TypeAlerte;
  actif: boolean;
  mesure?: number;
  seuil?: number;
  /** Des phrases avec des chiffres, jamais un nom. */
  lignes: string[];
}

const FENETRE_MINUTES = 15;
const HEURE_MS = 3_600_000;
/** Une sauvegarde de plus de 26 heures : celle de la nuit n'a pas eu lieu. */
const AGE_MAX_SAUVEGARDE_MS = 26 * HEURE_MS;
/** Un essai de restauration par mois ; au-dela de 35 jours, il manque. */
const AGE_MAX_ESSAI_MS = 35 * 24 * HEURE_MS;
/** Au demarrage, le service sauvegarde a le temps d'ecrire son premier etat. */
const DELAI_PREMIER_ETAT_S = 3 * 3600;

const LIBELLES: Record<TypeAlerte | 'ESSAI', string> = {
  CONNEXIONS_ECHOUEES: 'Connexions échouées',
  REFUS_ACCES: "Refus d'accès",
  ERREURS_SERVEUR: 'Erreurs du serveur',
  EXPORT_MASSIF: 'Export massif',
  SAUVEGARDE: 'Sauvegarde de la nuit',
  COPIE_DISTANTE: 'Copie des sauvegardes hors du serveur',
  ESSAI_RESTAURATION: 'Essai de restauration',
  ESSAI: "Alerte d'essai",
};

const SAUVEGARDES: readonly TypeAlerte[] = ['SAUVEGARDE', 'COPIE_DISTANTE', 'ESSAI_RESTAURATION'];

/** Entre deux e-mails sur un meme probleme qui dure. */
function delaiRappelMs(type: TypeAlerte): number {
  return SAUVEGARDES.includes(type) ? 24 * HEURE_MS : HEURE_MS;
}

const heure = (d: Date) => `${d.toISOString().slice(0, 16).replace('T', ' ')} (heure de Conakry)`;
const roles = (r: (string | null)[]) => [...new Set(r.map((x) => x ?? 'inconnu'))].sort().join(', ');

// ── Les compteurs ───────────────────────────────────────────────────────

async function constatsCompteurs(maintenant: Date): Promise<Constat[]> {
  const depuis = new Date(maintenant.getTime() - FENETRE_MINUTES * 60_000);
  const [echecs, refus, erreurs, exports, anomalies] = await Promise.all([
    prisma.evenementConnexion.count({
      where: { type: { in: [TypeEvenementConnexion.ECHEC_AUTHENTIFICATION, TypeEvenementConnexion.ECHEC_CODE] }, creeLe: { gte: depuis } },
    }),
    totalDepuis('REFUS', FENETRE_MINUTES, maintenant.getTime()),
    totalDepuis('ERREUR', FENETRE_MINUTES, maintenant.getTime()),
    exportsParCompte(60, maintenant.getTime()),
    detecter(undefined, maintenant).then((r) => r.anomalies.filter((a) => a.gravite === 'ALERTE')),
  ]);

  const sEchecs = env.ALERTE_SEUIL_CONNEXIONS_ECHOUEES;
  const sRefus = env.ALERTE_SEUIL_REFUS;
  const sErreurs = env.ALERTE_SEUIL_ERREURS;
  const sExports = env.ALERTE_SEUIL_EXPORTS;

  const refusRepetes = anomalies.filter((a) => a.type === 'REFUS_REPETES');
  const volumeDossiers = anomalies.filter((a) => a.type === 'VOLUME_DOSSIERS');
  const exporteurs = [...exports.entries()].filter(([, n]) => n > sExports);
  const rolesExporteurs = exporteurs.length
    ? (await prisma.utilisateur.findMany({ where: { id: { in: exporteurs.map(([id]) => id) } }, select: { role: true } })).map((u) => u.role as string)
    : [];

  const refusLignes = [`${refus} refus d'accès (403) en ${FENETRE_MINUTES} minutes (seuil : plus de ${sRefus}).`];
  if (refusRepetes.length) {
    refusLignes.push(`${refusRepetes.length} compte(s) avec des refus répétés en une heure (rôles : ${roles(refusRepetes.map((a) => a.role))}).`);
  }
  const exportLignes: string[] = [];
  if (exporteurs.length) {
    exportLignes.push(`${exporteurs.length} compte(s) avec plus de ${sExports} exports en une heure (rôles : ${roles(rolesExporteurs)}).`);
  }
  if (volumeDossiers.length) {
    exportLignes.push(`${volumeDossiers.length} compte(s) qui ont ouvert un très grand nombre de dossiers en une heure (rôles : ${roles(volumeDossiers.map((a) => a.role))}).`);
  }
  if (!exportLignes.length) exportLignes.push(`Aucun compte au-delà de ${sExports} exports en une heure.`);

  return [
    {
      type: 'CONNEXIONS_ECHOUEES', actif: echecs > sEchecs, mesure: echecs, seuil: sEchecs,
      lignes: [`${echecs} connexions échouées en ${FENETRE_MINUTES} minutes, sur toute la plateforme (seuil : plus de ${sEchecs}).`],
    },
    { type: 'REFUS_ACCES', actif: refus > sRefus || refusRepetes.length > 0, mesure: refus, seuil: sRefus, lignes: refusLignes },
    {
      type: 'ERREURS_SERVEUR', actif: erreurs > sErreurs, mesure: erreurs, seuil: sErreurs,
      lignes: [`${erreurs} erreurs du serveur (5xx) en ${FENETRE_MINUTES} minutes (seuil : plus de ${sErreurs}).`],
    },
    { type: 'EXPORT_MASSIF', actif: exporteurs.length > 0 || volumeDossiers.length > 0, mesure: exporteurs.length + volumeDossiers.length, seuil: sExports, lignes: exportLignes },
  ];
}

// ── Les sauvegardes ─────────────────────────────────────────────────────

export interface EtatFichier {
  statut: string;
  date: Date | null;
  reste: string;
}

/** « OK 20261213T020000Z omnicare_x.tar.enc locale » -> statut, date, reste. */
export function lireEtat(contenu: string): EtatFichier {
  const [statut = '', ts = '', ...reste] = contenu.trim().split(' ');
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(ts);
  const date = m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!)) : null;
  return { statut, date, reste: reste.join(' ') };
}

function lireFichier(dossier: string, nom: string): string | null {
  const chemin = join(dossier, nom);
  try {
    return existsSync(chemin) ? readFileSync(chemin, 'utf8') : null;
  } catch {
    return null;
  }
}

export function constatsSauvegardes(maintenant: Date, dossier = env.ETAT_SAUVEGARDE_DIR, enLigneDepuisS = process.uptime()): Constat[] {
  // Sans dossier partage (developpement, ou service sauvegarde absent) :
  // rien a verifier, rien a reprocher.
  if (!existsSync(dossier)) return [];
  const constats: Constat[] = [];

  const sauvegarde = lireFichier(dossier, 'DERNIERE_SAUVEGARDE');
  if (sauvegarde === null) {
    if (enLigneDepuisS > DELAI_PREMIER_ETAT_S) {
      constats.push({ type: 'SAUVEGARDE', actif: true, lignes: ["Aucun état de sauvegarde reçu du service « sauvegarde » : vérifiez qu'il tourne dans Dokploy."] });
    }
  } else {
    const e = lireEtat(sauvegarde);
    const age = e.date ? maintenant.getTime() - e.date.getTime() : Infinity;
    if (e.statut === 'ECHEC') {
      constats.push({ type: 'SAUVEGARDE', actif: true, lignes: [`La sauvegarde du ${e.date ? heure(e.date) : '?'} a échoué, à l'étape : ${e.reste}.`] });
    } else if (age > AGE_MAX_SAUVEGARDE_MS) {
      constats.push({ type: 'SAUVEGARDE', actif: true, lignes: [`La dernière sauvegarde réussie date du ${e.date ? heure(e.date) : '?'} : plus de 26 heures.`] });
    } else {
      constats.push({ type: 'SAUVEGARDE', actif: false, lignes: [`Dernière sauvegarde réussie : ${heure(e.date!)}.`] });
    }
  }

  const copie = lireFichier(dossier, 'DERNIERE_COPIE_DISTANTE');
  if (copie !== null) {
    const e = lireEtat(copie);
    constats.push(e.statut === 'ECHEC'
      ? { type: 'COPIE_DISTANTE', actif: true, lignes: [`La copie chez Backblaze du ${e.date ? heure(e.date) : '?'} a échoué, à l'étape : ${e.reste}.`] }
      : { type: 'COPIE_DISTANTE', actif: false, lignes: [`Dernière copie hors du serveur : ${e.statut === 'OK' && e.date ? heure(e.date) : 'non configurée'}.`] });
  }

  const essai = lireFichier(dossier, 'DERNIER_ESSAI_RESTAURATION');
  if (essai !== null) {
    const e = lireEtat(essai);
    const age = e.date ? maintenant.getTime() - e.date.getTime() : Infinity;
    if (e.statut === 'ECHEC') {
      constats.push({ type: 'ESSAI_RESTAURATION', actif: true, lignes: [`L'essai de restauration du ${e.date ? heure(e.date) : '?'} a échoué, à l'étape : ${e.reste}.`] });
    } else if (age > AGE_MAX_ESSAI_MS) {
      constats.push({ type: 'ESSAI_RESTAURATION', actif: true, lignes: [`Le dernier essai de restauration date du ${e.date ? heure(e.date) : '?'} : plus de 35 jours.`] });
    } else {
      constats.push({ type: 'ESSAI_RESTAURATION', actif: false, lignes: [`Dernier essai de restauration réussi : ${heure(e.date!)}.`] });
    }
  }
  return constats;
}

/**
 * Le compte rendu d'un essai de restauration reussi, s'il n'est pas encore
 * parti : sa date sert de cle. Le compte rendu ne contient que des chiffres
 * (essayer-restauration.sh) ; on verifie qu'il est bien celui de cet essai.
 */
export function compteRenduEssai(dossier = env.ETAT_SAUVEGARDE_DIR): { cle: string; lignes: string[] } | null {
  const etat = lireFichier(dossier, 'DERNIER_ESSAI_RESTAURATION');
  if (!etat) return null;
  const e = lireEtat(etat);
  const ts = etat.trim().split(' ')[1] ?? '';
  if (e.statut !== 'OK' || !ts) return null;
  const rapport = lireFichier(dossier, 'DERNIER_ESSAI_COMPTE_RENDU.txt');
  if (!rapport || !rapport.includes(ts)) return null;
  const lignes = rapport.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).slice(0, 40);
  return { cle: ts, lignes };
}

// ── Les e-mails ─────────────────────────────────────────────────────────

/** Les super administrateurs actifs, et les adresses de ALERTES_EMAILS. */
async function destinataires(): Promise<string[]> {
  const admins = await prisma.utilisateur.findMany({
    where: { role: Role.SUPER_ADMIN, estActif: true, supprimeLe: null, email: { not: null } },
    select: { email: true },
  });
  const supplementaires = (env.ALERTES_EMAILS ?? '').split(',').map((a) => a.trim().toLowerCase()).filter((a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a));
  return [...new Set([...admins.map((a) => a.email!.toLowerCase()), ...supplementaires])];
}

const lienJournal = () => `${(env.ADMIN_URL || env.FRONTEND_URL).replace(/\/+$/, '')}/admin/journal`;

async function envoyer(
  type: TypeAlerte | 'ESSAI',
  etat: Etat,
  lignes: string[],
  maintenant: Date,
  extra: { mesure?: number; seuil?: number; cle?: string } = {},
): Promise<number> {
  const libelle = LIBELLES[type];
  const sujet = {
    ALERTE: `[Alerte] ${libelle}`,
    RAPPEL: `[Alerte, toujours en cours] ${libelle}`,
    RETOUR_NORMALE: `[Rétabli] ${libelle}`,
    INFO: `[Information] ${libelle} réussi`,
    ESSAI: `[Essai] ${libelle}`,
  }[etat];
  const titre = {
    ALERTE: `${libelle} : alerte`,
    RAPPEL: `${libelle} : le problème continue`,
    RETOUR_NORMALE: `${libelle} : retour à la normale`,
    INFO: `${libelle} réussi`,
    ESSAI: libelle,
  }[etat];
  const corps = [...lignes, `Constaté le ${heure(maintenant)}.`];
  const liste = await destinataires();

  await prisma.alerteSurveillance.create({
    data: { type, etat, mesure: extra.mesure ?? null, seuil: extra.seuil ?? null, cle: extra.cle ?? null, details: corps, nombreDestinataires: liste.length },
  });
  if (!liste.length) {
    logger.warn('[ALERTES] aucun destinataire : ni super administrateur actif avec une adresse, ni ALERTES_EMAILS', { type, etat });
    return 0;
  }
  const couleur = etat === 'RETOUR_NORMALE' ? 'retour' : etat === 'ALERTE' || etat === 'RAPPEL' ? 'alerte' : 'info';
  for (const destinataire of liste) {
    // L'envoi passe par le registre des envois, qui relance en cas d'echec.
    await envoyerAlerteSurveillance({ destinataire, sujet, titre, lignes: corps, lien: lienJournal(), couleur })
      .catch((e: Error) => logger.error('[ALERTES] envoi', { type, etat, erreur: e.message }));
  }
  logger.info('[ALERTES] envoyee', { type, etat, destinataires: liste.length });
  return liste.length;
}

/** Une alerte qui commence, un rappel, ou le retour a la normale. */
async function traiter(c: Constat, maintenant: Date): Promise<void> {
  const dernier = await prisma.alerteSurveillance.findFirst({
    where: { type: c.type, etat: { in: ['ALERTE', 'RAPPEL', 'RETOUR_NORMALE'] } },
    orderBy: { creeLe: 'desc' },
    select: { etat: true, creeLe: true },
  });
  const enCours = dernier !== null && dernier.etat !== 'RETOUR_NORMALE';
  const extra = { mesure: c.mesure, seuil: c.seuil };
  if (c.actif && !enCours) await envoyer(c.type, 'ALERTE', c.lignes, maintenant, extra);
  else if (c.actif && maintenant.getTime() - dernier!.creeLe.getTime() >= delaiRappelMs(c.type)) await envoyer(c.type, 'RAPPEL', c.lignes, maintenant, extra);
  else if (!c.actif && enCours) await envoyer(c.type, 'RETOUR_NORMALE', c.lignes, maintenant, extra);
}

/** Le passage des 5 minutes. */
export async function verifierSurveillance(maintenant = new Date()): Promise<void> {
  const constats = [...(await constatsCompteurs(maintenant)), ...constatsSauvegardes(maintenant)];
  for (const c of constats) {
    await traiter(c, maintenant).catch((e: Error) => logger.error('[ALERTES] verification', { type: c.type, erreur: e.message }));
  }

  // Le compte rendu mensuel d'un essai reussi, une seule fois.
  const rendu = compteRenduEssai();
  if (rendu && !(await prisma.alerteSurveillance.findFirst({ where: { type: 'ESSAI_RESTAURATION', etat: 'INFO', cle: rendu.cle }, select: { id: true } }))) {
    await envoyer('ESSAI_RESTAURATION', 'INFO', rendu.lignes, maintenant, { cle: rendu.cle });
  }
}

/** Le bouton « Envoyer une alerte d'essai » du super administrateur. */
export async function envoyerAlerteEssai(maintenant = new Date()): Promise<{ nombreDestinataires: number }> {
  const recente = await prisma.alerteSurveillance.findFirst({
    where: { type: 'ESSAI', creeLe: { gte: new Date(maintenant.getTime() - 60_000) } },
    select: { id: true },
  });
  if (recente) throw new ValidationError("Une alerte d'essai vient de partir : attendez une minute avant d'en demander une autre");
  const nombreDestinataires = await envoyer('ESSAI', 'ESSAI', [
    "Ceci est une alerte d'essai, demandée depuis la plateforme par un super administrateur.",
    'Si vous la recevez, les alertes de surveillance arrivent bien.',
  ], maintenant);
  return { nombreDestinataires };
}
