// src/services/lecture-facture.service.ts
//
// « Scanner la facture » : la facture d'un fournisseur, photographiee ou en
// PDF, remplit le formulaire d'approvisionnement.
//
// **Rien n'entre en stock ici** (decision du 2026-11-21) : on rend des champs
// proposes, chaque ligne avec ce qui reste a verifier, et c'est le pharmacien
// qui enregistre apres relecture. Une quantite ou une peremption mal lue ne
// doit jamais entrer seule en stock.
//
// Le lecteur : l'IA si l'exploitant l'a configuree, et la lecture locale
// gratuite sinon - ou si l'IA ne repond pas. La facture elle-meme est gardee
// comme justificatif, dans le stockage prive de la pharmacie.
import { randomUUID } from 'crypto';
import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import type {
  AvertissementLectureFacture,
  DouteLigneFacture,
  LectureFactureView,
  LigneFactureLueView,
  MoteurLectureFacture,
} from '@baobaoheath/shared-types';

import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { meilleureLecture, type FactureLue } from './analyse-facture.service';
import { iaDisponible } from './ia.service';
import { lireAvecIa, type TypeFichierFacture } from './lecteur-facture-ia.service';
import { lireImage, lirePdf } from './lecture-locale-facture.service';
import { rapprocher, type ProduitCatalogue } from './rapprochement-produit.service';

/** Hors du dossier servi publiquement : une facture dit a qui la pharmacie achete, et a quel prix. */
const DOSSIER_FACTURES = path.join(process.cwd(), 'stockage-prive', 'factures');

const EXTENSION: Record<TypeFichierFacture, string> = { pdf: 'pdf', jpeg: 'jpg', png: 'png', webp: 'webp' };
const TYPE_MIME: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** La reference d'une facture gardee : `facture:` puis un nom tire au hasard. */
const REFERENCE = /^facture:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp))$/;

/** Le type d'un fichier, d'apres son contenu et non son nom : un nom se change. */
export function typeDuFichier(f: Buffer): TypeFichierFacture | null {
  if (f.length >= 5 && f.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (f.length >= 3 && f[0] === 0xff && f[1] === 0xd8 && f[2] === 0xff) return 'jpeg';
  if (f.length >= 8 && f.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (f.length >= 12 && f.subarray(0, 4).toString('latin1') === 'RIFF' && f.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

async function structureDe(userId: string): Promise<string> {
  const u = await prisma.utilisateur.findUnique({ where: { id: userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return u.idStructure;
}

/** Ce qu'une ligne lue demande de verifier, avant tout enregistrement. */
export function doutesDe(
  l: FactureLue['lignes'][number],
  rapprochementIncertain: boolean,
  aujourdhui: string,
): DouteLigneFacture[] {
  const doutes: DouteLigneFacture[] = [];
  if (rapprochementIncertain) doutes.push('PRODUIT');
  if (l.quantite === null || l.quantiteDeduite) doutes.push('QUANTITE');
  if (l.prixAchatGnf === null || (!l.montantVerifie && !l.quantiteDeduite)) doutes.push('PRIX');
  // Une peremption absente, ou deja passee : une erreur de lecture le plus
  // souvent, un produit a refuser sinon.
  if (l.datePeremption === null || l.datePeremption <= aujourdhui) doutes.push('PEREMPTION');
  return doutes;
}

export async function lireFacture(userId: string, fichier: Buffer): Promise<LectureFactureView> {
  const type = typeDuFichier(fichier);
  if (!type) throw new ValidationError('Envoyez une photo (JPEG, PNG, WebP) ou un PDF de la facture');
  const idStructure = await structureDe(userId);

  // La facture est gardee d'abord : c'est le justificatif de l'entree en stock.
  const nom = `${randomUUID()}.${EXTENSION[type]}`;
  const dossier = path.join(DOSSIER_FACTURES, idStructure);
  await mkdir(dossier, { recursive: true });
  await writeFile(path.join(dossier, nom), fichier);

  const [anciens, catalogue] = await Promise.all([
    prisma.approvisionnement.findMany({
      where: { idStructure },
      distinct: ['fournisseur'],
      select: { fournisseur: true },
      orderBy: { creeLe: 'desc' },
      take: 200,
    }),
    prisma.medicament.findMany({
      where: { estActif: true, OR: [{ idStructure: null }, { idStructure }] },
      select: { id: true, libelle: true, dci: true, nomCommercial: true, dosage: true, forme: true },
    }),
  ]);

  const avertissements: AvertissementLectureFacture[] = [];
  let moteur: MoteurLectureFacture = 'LOCAL';
  let facture: FactureLue | null = null;

  if (iaDisponible()) {
    try {
      facture = await lireAvecIa(fichier, type);
      moteur = 'IA';
    } catch (e: unknown) {
      logger.warn('[FACTURE] lecture par l IA impossible, lecture locale', { erreur: e instanceof Error ? e.message : String(e) });
      avertissements.push('IA_INDISPONIBLE');
    }
  }
  if (!facture) {
    let textes: string[] = [];
    if (type === 'pdf') {
      try {
        textes = (await lirePdf(fichier)).textes;
      } catch (e: unknown) {
        logger.warn('[FACTURE] PDF illisible', { erreur: e instanceof Error ? e.message : String(e) });
        avertissements.push('PDF_ILLISIBLE');
      }
    } else {
      textes = await lireImage(fichier);
    }
    facture = meilleureLecture(textes, anciens.map((a) => a.fournisseur));
  }

  const aujourdhui = new Date().toISOString().slice(0, 10);
  const lignes: LigneFactureLueView[] = facture.lignes.map((l) => {
    const r = rapprocher(l.libelle, catalogue as ProduitCatalogue[]);
    return {
      libelleLu: l.libelle,
      idMedicament: r.idMedicament,
      quantite: l.quantite,
      numeroLot: l.numeroLot,
      datePeremption: l.datePeremption,
      prixAchatGnf: l.prixAchatGnf,
      doutes: doutesDe(l, r.incertain, aujourdhui),
    };
  });
  if (lignes.length === 0) avertissements.push('AUCUNE_LIGNE');
  if (!facture.fournisseur || !facture.dateFacture) avertissements.push('ENTETE_INCOMPLET');

  logger.info('[FACTURE] lue', { idStructure, moteur, lignes: lignes.length, aVerifier: lignes.filter((l) => l.doutes.length).length });
  return {
    moteur,
    fournisseur: facture.fournisseur,
    numeroFacture: facture.numeroFacture,
    dateFacture: facture.dateFacture,
    lignes,
    justificatif: `facture:${nom}`,
    avertissements,
  };
}

/**
 * Une reference de facture n'est acceptee a l'enregistrement que si elle
 * designe une facture deja gardee pour **cette** pharmacie.
 */
export async function verifierJustificatif(idStructure: string, justificatif: string | undefined): Promise<void> {
  if (!justificatif?.startsWith('facture:')) return;
  const m = REFERENCE.exec(justificatif);
  if (!m) throw new ValidationError('Reference de facture invalide');
  try {
    await readFile(path.join(DOSSIER_FACTURES, idStructure, m[1]!));
  } catch {
    throw new ValidationError('Cette facture scannee est introuvable : scannez-la de nouveau');
  }
}

/** La facture gardee d'un approvisionnement de sa propre pharmacie. */
export async function factureDeLApprovisionnement(
  userId: string,
  idApprovisionnement: string,
): Promise<{ contenu: Buffer; type: string }> {
  const idStructure = await structureDe(userId);
  const a = await prisma.approvisionnement.findFirst({
    where: { id: idApprovisionnement, idStructure },
    select: { justificatifUrl: true },
  });
  const m = a?.justificatifUrl ? REFERENCE.exec(a.justificatifUrl) : null;
  if (!m) throw new NotFoundError('Aucune facture scannee pour cet approvisionnement');
  try {
    return { contenu: await readFile(path.join(DOSSIER_FACTURES, idStructure, m[1]!)), type: TYPE_MIME[m[2]!]! };
  } catch {
    throw new NotFoundError('Le fichier de la facture est introuvable');
  }
}
