// src/services/ordonnance-papier.service.ts
//
// A1 (suite, decisions du 2026-12-16, spec validee le 2026-12-25) : le
// patient arrive au laboratoire autonome avec une ordonnance papier.
//
// Jusqu'ici un laboratoire ne travaillait que sur une demande envoyee par un
// medecin de la plateforme : le patient qui venait avec son papier repartait.
// Desormais le laboratoire saisit l'ordonnance lui-meme :
//   - seulement au laboratoire autonome : a l'hopital, ses medecins prescrivent ;
//   - par le laborantin ou le directeur (le laboratoire n'a pas d'accueil) ;
//   - le medecin externe et la date de l'ordonnance sont obligatoires, la
//     photo facultative et privee au laboratoire ;
//   - les examens se choisissent parmi ceux que le laboratoire realise, a ses
//     prix : la facture s'ouvre tout de suite a sa caisse ;
//   - ensuite, le circuit habituel (confier, prelever, saisir, valider).
//
// La validation (laboratoire.service) rend les resultats visibles au patient
// tout de suite, et une valeur critique alerte le directeur.
import { promises as fs } from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import type { CreerOrdonnancePapierDto, DemandeAnalyseView, Urgence } from '@baobaoheath/shared-types';
import { TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { DEMANDE_INCLUDE, composerConsignes, versDemandeView } from './hopital.service';
import { prochainNumero } from './numero.service';
import { annulerLignesDeDemande, facturerExamensInternes } from './facture-visite.service';
import { chiffrerFichier, dechiffrerFichier, fichiersActives, preparerImage, reconnaitreFichier } from './fichier-message.service';

/** Les photos et scans d'ordonnances : chiffres, jamais sous `uploads/`. */
const DOSSIER = path.join(process.cwd(), 'stockage-prive', 'ordonnances-labo');

/** Une photo de telephone, ou un scan en PDF. */
const TYPES_PHOTO = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** Au-dela, l'ecran previent sans bloquer : une ordonnance ancienne se discute. */
export const ORDONNANCE_ANCIENNE_JOURS = 90;

/** Le laboratoire autonome de la personne connectee, ou un refus. */
export async function laboratoireAutonome(user: JwtPayload): Promise<{ id: string; nom: string }> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: user.userId },
    select: { structure: { select: { id: true, nom: true, type: true } } },
  });
  const s = u?.structure;
  if (!s) throw new ForbiddenError('Aucun laboratoire rattache a votre compte');
  if (s.type !== TypeStructure.LABORATOIRE) {
    throw new ForbiddenError("L'ordonnance papier se saisit au laboratoire autonome. A l'hopital, ce sont ses medecins qui prescrivent.");
  }
  return { id: s.id, nom: s.nom };
}

/** Une date AAAA-MM-JJ, ni invalide ni dans le futur. */
function dateOrdonnance(v: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!d || Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m![3])) throw new ValidationError("Date de l'ordonnance invalide");
  const demain = new Date();
  demain.setUTCHours(24, 0, 0, 0);
  if (d.getTime() >= demain.getTime()) throw new ValidationError("La date de l'ordonnance ne peut pas etre dans le futur");
  return d;
}

/**
 * Saisir l'ordonnance papier : la demande est recue d'emblee (le patient est
 * la), sa visite et sa facture s'ouvrent au laboratoire.
 */
export async function creerOrdonnancePapier(user: JwtPayload, dto: CreerOrdonnancePapierDto): Promise<DemandeAnalyseView> {
  const labo = await laboratoireAutonome(user);
  const medecin = dto.medecin.replace(/\s+/g, ' ').trim();
  if (medecin.length < 2) throw new ValidationError('Indiquez le nom du medecin qui a prescrit');
  const lieu = dto.lieuExercice?.replace(/\s+/g, ' ').trim() || null;
  const date = dateOrdonnance(dto.dateOrdonnance);

  const patient = await prisma.patientProfile.findUnique({ where: { id: dto.idPatient }, select: { id: true } });
  if (!patient) throw new NotFoundError('Patient introuvable');

  const ids = [...new Set(dto.examens)];
  if (ids.length === 0) throw new ValidationError('Cochez au moins un examen');
  const examens = await prisma.examen.findMany({
    where: { id: { in: ids }, actif: true },
    select: { id: true, aJeun: true, consignes: true, specimen: true },
  });
  if (examens.length !== ids.length) throw new ValidationError('Un ou plusieurs examens sont inconnus');

  // Le plateau technique : tant que rien n'est declare, tout est realisable.
  const plateau = await prisma.plateauTechnique.findMany({ where: { idStructure: labo.id }, select: { idExamen: true, actif: true } });
  if (plateau.length > 0) {
    const realises = new Set(plateau.filter((p) => p.actif).map((p) => p.idExamen));
    if (ids.some((id) => !realises.has(id))) throw new ValidationError("Un examen coche n'est pas realise par ce laboratoire");
  }

  const maintenant = new Date();
  const creee = await prisma.$transaction(async (tx) => {
    const numero = await prochainNumero('DA', tx);
    const visite = await tx.episodeSoins.create({
      data: {
        numero: await prochainNumero('EP', tx),
        motif: `Analyses ${numero} (ordonnance papier)`.slice(0, 200),
        statut: 'EN_COURS',
        idPatient: patient.id,
        idStructure: labo.id,
        idOuvertPar: user.userId,
      },
      select: { id: true },
    });
    const demande = await tx.demandeAnalyse.create({
      data: {
        numero,
        urgence: (dto.urgence ?? 'ROUTINE') as Urgence,
        // Le patient est au comptoir : la demande est recue d'emblee.
        statut: 'RECUE',
        transmiseLe: maintenant,
        recueLe: maintenant,
        consignesPatient: composerConsignes(examens, dto.consignesPatient),
        origine: 'ORDONNANCE_PAPIER',
        medecinExterne: medecin,
        lieuExerciceExterne: lieu,
        dateOrdonnance: date,
        idSaisiPar: user.userId,
        idEpisode: visite.id,
        idPatient: patient.id,
        idLaboratoire: labo.id,
      },
      select: { id: true },
    });
    // Les lignes a leur niveau : leur commentaire est chiffre (S3).
    await tx.ligneDemandeAnalyse.createMany({ data: ids.map((idExamen) => ({ idDemande: demande.id, idExamen })) });
    const complete = await tx.demandeAnalyse.findUniqueOrThrow({ where: { id: demande.id }, include: DEMANDE_INCLUDE });
    // Au prix du plateau du laboratoire : la facture s'ouvre a sa caisse.
    await facturerExamensInternes(tx, { id: visite.id, idStructure: labo.id, idPatient: patient.id }, complete, user.userId);
    return complete;
  });

  logger.info('[LABORATOIRE] ordonnance papier saisie', { idDemande: creee.id, idLaboratoire: labo.id, parQui: user.userId });
  return versDemandeView(creee);
}

/** Une ordonnance papier de ce laboratoire, ou une erreur. */
async function ordonnanceDuLabo(user: JwtPayload, idDemande: string) {
  const labo = await laboratoireAutonome(user);
  const d = await prisma.demandeAnalyse.findFirst({
    where: { id: idDemande, idLaboratoire: labo.id },
    select: { id: true, numero: true, statut: true, origine: true, photoOrdonnance: true, photoOrdonnanceType: true },
  });
  if (!d) throw new NotFoundError('Demande introuvable');
  if (d.origine !== 'ORDONNANCE_PAPIER') throw new ConflictError("Cette demande ne vient pas d'une ordonnance papier");
  return d;
}

const chemin = (id: string) => {
  if (!/^[a-f0-9]+$/.test(id)) throw new Error('Identifiant de fichier invalide');
  return path.join(DOSSIER, `${id}.bin`);
};

/**
 * Joindre la photo de l'ordonnance (ou son scan en PDF). Le type vient des
 * octets ; une photo est reduite et perd ses metadonnees (souvent le lieu de
 * la prise de vue). Une nouvelle photo remplace l'ancienne.
 */
export async function joindrePhotoOrdonnance(
  user: JwtPayload,
  idDemande: string,
  fichier: { buffer: Buffer; originalname: string; mimetype: string } | undefined,
): Promise<DemandeAnalyseView> {
  const d = await ordonnanceDuLabo(user, idDemande);
  if (!fichier) throw new ValidationError("Choisissez la photo de l'ordonnance");
  if (!fichiersActives()) throw new ValidationError("L'envoi de fichiers n'est pas encore active sur ce serveur.");
  const reconnu = reconnaitreFichier(fichier.buffer, fichier.originalname, fichier.mimetype);
  if (!reconnu || !TYPES_PHOTO.includes(reconnu.type)) {
    throw new ValidationError('Envoyez une photo (JPEG, PNG, WebP) ou un PDF de l\'ordonnance.');
  }
  const contenu = reconnu.type === 'application/pdf' ? fichier.buffer : await preparerImage(fichier.buffer, reconnu.type);
  const id = randomBytes(16).toString('hex');
  await fs.mkdir(DOSSIER, { recursive: true });
  await fs.writeFile(chemin(id), chiffrerFichier(contenu), { mode: 0o600 });

  await prisma.demandeAnalyse.update({ where: { id: d.id }, data: { photoOrdonnance: id, photoOrdonnanceType: reconnu.type } });
  if (d.photoOrdonnance) {
    await fs.unlink(chemin(d.photoOrdonnance)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') logger.error('[LABORATOIRE] ancienne photo non effacee', { idDemande: d.id, erreur: e.message });
    });
  }
  const maj = await prisma.demandeAnalyse.findUniqueOrThrow({ where: { id: d.id }, include: DEMANDE_INCLUDE });
  return versDemandeView(maj);
}

/** La photo, dechiffree, pour le personnel du laboratoire seulement. */
export async function lirePhotoOrdonnance(user: JwtPayload, idDemande: string): Promise<{ contenu: Buffer; type: string }> {
  const d = await ordonnanceDuLabo(user, idDemande);
  if (!d.photoOrdonnance || !d.photoOrdonnanceType) throw new NotFoundError("Aucune photo jointe a cette ordonnance");
  const contenu = dechiffrerFichier(await fs.readFile(chemin(d.photoOrdonnance)));
  return { contenu, type: d.photoOrdonnanceType };
}

/**
 * Annuler une saisie : erreur de saisie, ou patient reparti avant le
 * prelevement. Ses examens sortent de la facture, sa visite est annulee.
 */
export async function annulerOrdonnancePapier(user: JwtPayload, idDemande: string, motif: string): Promise<DemandeAnalyseView> {
  const d = await ordonnanceDuLabo(user, idDemande);
  if (d.statut !== 'RECUE') throw new ConflictError(`La demande ${d.numero} ne peut plus etre annulee : le prelevement est fait`);
  const texte = motif.replace(/\s+/g, ' ').trim();
  const maj = await prisma.$transaction(async (tx) => {
    const prise = await tx.demandeAnalyse.updateMany({
      where: { id: d.id, statut: 'RECUE' },
      data: { statut: 'ANNULEE', annuleeLe: new Date(), motifAnnulation: texte },
    });
    if (prise.count === 0) throw new ConflictError(`La demande ${d.numero} ne peut plus etre annulee`);
    await annulerLignesDeDemande(tx, d.id, texte, user.userId);
    return tx.demandeAnalyse.findUniqueOrThrow({ where: { id: d.id }, include: DEMANDE_INCLUDE });
  });
  return versDemandeView(maj);
}
