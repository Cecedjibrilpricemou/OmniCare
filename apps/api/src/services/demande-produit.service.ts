// src/services/demande-produit.service.ts
//
// Une pharmacie demande l'ajout d'un medicament absent du catalogue national
// (decision du 2026-11-22).
//
// Une pharmacie ne cree pas de medicament : seul un produit autorise entre au
// catalogue, et il y entre pour tout le pays. Le super admin verifie la
// demande contre le registre, puis :
//   - ajoute le medicament au catalogue, en corrigeant au besoin ce que la
//     pharmacie a ecrit ;
//   - ou rattache la demande a un produit deja la (les produits qui
//     ressemblent lui sont montres, pour eviter les doublons) ;
//   - ou la refuse, toujours avec un motif.
// La pharmacie est prevenue de la decision dans l'application.
import { tracerReglemente } from './prescription-distance.service';
import type {
  AccepterDemandeProduitDto,
  CreerDemandeProduitDto,
  DemandeProduitView,
  StatutDemandeProduit,
  SuggestionProduitView,
} from '@baobaoheath/shared-types';

import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { empreinteCatalogue } from '../utils/catalogue';
import { normaliser } from './analyse-facture.service';
import { notifierSansBloquer } from './notification.service';
import { prochainNumero } from './numero.service';
import { ressemblance } from './rapprochement-produit.service';

/** Au-dessous, un produit du catalogue ne ressemble pas assez pour etre montre. */
const SEUIL_SUGGESTION = 0.4;
const SUGGESTIONS_MAX = 3;

const DEMANDE_SELECT = {
  id: true, numero: true, libelle: true, dci: true, forme: true, dosage: true, nomCommercial: true,
  numeroAmm: true, laboratoire: true, commentaire: true, statut: true, motifRefus: true,
  creeLe: true, traiteLe: true,
  medicament: { select: { id: true, libelle: true } },
} as const;

type DemandeEnBase = {
  id: string; numero: string; libelle: string; dci: string; forme: string; dosage: string;
  nomCommercial: string | null; numeroAmm: string | null; laboratoire: string | null; commentaire: string | null;
  statut: StatutDemandeProduit; motifRefus: string | null; creeLe: Date; traiteLe: Date | null;
  medicament: { id: string; libelle: string } | null;
};

function versVue(d: DemandeEnBase): DemandeProduitView {
  return {
    ...d,
    creeLe: d.creeLe.toISOString(),
    traiteLe: d.traiteLe?.toISOString() ?? null,
  };
}

const vide = (v: string | undefined | null) => (v?.trim() ? v.trim() : null);

/** Le meme nom, aux accents, a la casse et aux espaces pres. */
const cle = (v: string) => normaliser(v).replace(/\s+/g, ' ').trim();

/** La structure de l'agent connecte : la demande vient de sa pharmacie, jamais d'un parametre. */
async function maPharmacie(userId: string): Promise<{ id: string; nom: string }> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: userId },
    select: { structure: { select: { id: true, nom: true } } },
  });
  if (!u?.structure) throw new ForbiddenError('Aucune pharmacie rattachee a votre compte');
  return u.structure;
}

export async function creerDemande(user: JwtPayload, dto: CreerDemandeProduitDto): Promise<DemandeProduitView> {
  const pharmacie = await maPharmacie(user.userId);

  // Une seule demande en attente par produit et par pharmacie : une seconde
  // ne ferait qu'allonger la file du super admin.
  const enAttente = await prisma.demandeProduit.findMany({
    where: { idStructure: pharmacie.id, statut: 'EN_ATTENTE' },
    select: { numero: true, libelle: true },
  });
  const deja = enAttente.find((d) => cle(d.libelle) === cle(dto.libelle));
  if (deja) throw new ConflictError(`Ce produit est deja demande (${deja.numero}), en attente de reponse`);

  const numero = await prochainNumero('DP');
  const cree = await prisma.demandeProduit.create({
    data: {
      numero,
      libelle: dto.libelle.trim(),
      dci: dto.dci.trim(),
      forme: dto.forme.trim(),
      dosage: dto.dosage.trim(),
      nomCommercial: vide(dto.nomCommercial),
      numeroAmm: vide(dto.numeroAmm)?.toUpperCase() ?? null,
      laboratoire: vide(dto.laboratoire),
      commentaire: vide(dto.commentaire),
      idStructure: pharmacie.id,
      idDemandeur: user.userId,
    },
    select: DEMANDE_SELECT,
  });

  const admins = await prisma.utilisateur.findMany({ where: { role: 'SUPER_ADMIN', estActif: true }, select: { id: true } });
  for (const a of admins) {
    await notifierSansBloquer({
      idUtilisateur: a.id,
      type: 'DEMANDE_PRODUIT',
      titre: "Demande d'ajout au catalogue",
      contenu: `${pharmacie.nom} demande l'ajout de « ${cree.libelle} » (${numero}).`,
      lienAction: '/admin/demandes-produits',
      metadonnees: { idDemandeProduit: cree.id },
    });
  }
  logger.info('[CATALOGUE] demande d ajout', { numero, idStructure: pharmacie.id });
  return versVue(cree);
}

/** Les demandes de sa pharmacie, les plus recentes d'abord. */
export async function mesDemandes(user: JwtPayload): Promise<DemandeProduitView[]> {
  const pharmacie = await maPharmacie(user.userId);
  const lignes = await prisma.demandeProduit.findMany({
    where: { idStructure: pharmacie.id },
    orderBy: { creeLe: 'desc' },
    take: 100,
    select: DEMANDE_SELECT,
  });
  return lignes.map(versVue);
}

type ProduitNational = { id: string; libelle: string; dci: string | null; forme: string | null; dosage: string | null; numeroAmm: string | null };

/**
 * Les produits du catalogue qui ressemblent a la demande : meme AMM d'abord,
 * puis par le nom ou la molecule et le dosage.
 */
export function suggestionsPour(
  d: { libelle: string; dci: string; dosage: string; numeroAmm: string | null },
  catalogue: ProduitNational[],
): SuggestionProduitView[] {
  return catalogue
    .map((p) => {
      const memeAmm = !!d.numeroAmm && !!p.numeroAmm && p.numeroAmm === d.numeroAmm;
      const parNom = ressemblance(d.libelle, p.libelle);
      const score = Math.max(parNom, p.dci ? ressemblance(`${d.dci} ${d.dosage}`, `${p.dci} ${p.dosage ?? ''}`) : 0);
      return { suggestion: { ...p, ressemblance: memeAmm ? 1 : Math.round(score * 100) / 100, memeAmm }, parNom };
    })
    .filter(({ suggestion: s }) => s.memeAmm || s.ressemblance >= SEUIL_SUGGESTION)
    // A molecule et dosage egaux, le nom le plus proche passe devant : la
    // generique « Amoxicilline 500 mg » avant la marque « Clamoxyl 500 mg ».
    .sort((a, b) => Number(b.suggestion.memeAmm) - Number(a.suggestion.memeAmm)
      || b.suggestion.ressemblance - a.suggestion.ressemblance
      || b.parNom - a.parNom)
    .slice(0, SUGGESTIONS_MAX)
    .map(({ suggestion }) => suggestion);
}

export async function listerPourAdmin(statut: StatutDemandeProduit | undefined): Promise<DemandeProduitView[]> {
  const lignes = await prisma.demandeProduit.findMany({
    where: statut ? { statut } : {},
    orderBy: { creeLe: statut === 'EN_ATTENTE' || !statut ? 'asc' : 'desc' },
    take: 200,
    select: {
      ...DEMANDE_SELECT,
      structure: { select: { id: true, nom: true } },
      demandeur: { select: { prenom: true, nom: true } },
    },
  });
  // Le catalogue national, une seule fois pour toute la liste.
  const aExaminer = lignes.some((l) => l.statut === 'EN_ATTENTE');
  const catalogue: ProduitNational[] = aExaminer
    ? await prisma.medicament.findMany({
      where: { idStructure: null, estActif: true },
      select: { id: true, libelle: true, dci: true, forme: true, dosage: true, numeroAmm: true },
    })
    : [];
  return lignes.map(({ structure, demandeur, ...d }) => ({
    ...versVue(d),
    structure,
    demandeur,
    ...(d.statut === 'EN_ATTENTE' ? { suggestions: suggestionsPour(d, catalogue) } : {}),
  }));
}

/**
 * Reserve la demande pour ce traitement : deux super admins qui cliquent en
 * meme temps ne l'accepteront pas deux fois.
 */
async function reserver(id: string): Promise<{ libelle: string; numero: string; idDemandeur: string; dci: string; forme: string; dosage: string; nomCommercial: string | null; numeroAmm: string | null }> {
  const d = await prisma.demandeProduit.findUnique({
    where: { id },
    select: { statut: true, libelle: true, numero: true, idDemandeur: true, dci: true, forme: true, dosage: true, nomCommercial: true, numeroAmm: true },
  });
  if (!d) throw new NotFoundError('Demande introuvable');
  if (d.statut !== 'EN_ATTENTE') throw new ConflictError('Cette demande a deja ete traitee');
  return d;
}

export async function accepter(admin: JwtPayload, id: string, dto: AccepterDemandeProduitDto): Promise<DemandeProduitView> {
  const d = await reserver(id);
  const maintenant = new Date();

  const traitee = await prisma.$transaction(async (tx) => {
    let idMedicament: string;
    if (dto.idMedicamentExistant) {
      const existant = await tx.medicament.findFirst({
        where: { id: dto.idMedicamentExistant, idStructure: null, estActif: true },
        select: { id: true, estReglemente: true },
      });
      if (!existant) throw new ValidationError("Ce produit n'est pas au catalogue national");
      idMedicament = existant.id;
      // Lot T5 : l'acceptation peut cocher « reglemente », jamais le decocher.
      if (dto.estReglemente === true && !existant.estReglemente) {
        await tx.medicament.update({ where: { id: existant.id }, data: { estReglemente: true } });
        await tracerReglemente(tx, { idUtilisateur: admin.userId, idMedicament, avant: false, apres: true, source: 'ACCEPTATION' });
      }
    } else {
      // Les champs de la demande, corriges par le super admin au besoin.
      const libelle = (dto.libelle ?? d.libelle).trim();
      const dci = (dto.dci ?? d.dci).trim();
      const forme = (dto.forme ?? d.forme).trim();
      const dosage = (dto.dosage ?? d.dosage).trim();
      const nomCommercial = dto.nomCommercial !== undefined ? vide(dto.nomCommercial) : d.nomCommercial;
      const numeroAmm = (dto.numeroAmm !== undefined ? vide(dto.numeroAmm) : d.numeroAmm)?.toUpperCase() ?? null;
      if (numeroAmm) {
        const pris = await tx.medicament.findFirst({ where: { numeroAmm }, select: { libelle: true } });
        if (pris) throw new ConflictError(`L'AMM ${numeroAmm} est deja au catalogue (« ${pris.libelle} ») : rattachez la demande a ce produit`);
      }
      const classeTherapeutique = vide(dto.classeTherapeutique);
      const cree = await tx.medicament.create({
        data: {
          libelle, dci, forme, dosage, nomCommercial, numeroAmm, classeTherapeutique,
          categorie: 'MEDICAMENT',
          prixUnitaireGnf: dto.prixUnitaireGnf ?? 0,
          listeEssentielle: dto.listeEssentielle ?? false,
          estReglemente: dto.estReglemente ?? false,
          estActif: true,
          rechercheTexte: empreinteCatalogue({ libelle, dci, nomCommercial, classeTherapeutique }),
        },
        select: { id: true },
      });
      idMedicament = cree.id;
      if (dto.estReglemente === true) {
        await tracerReglemente(tx, { idUtilisateur: admin.userId, idMedicament, avant: false, apres: true, source: 'ACCEPTATION' });
      }
    }
    const maj = await tx.demandeProduit.updateMany({
      where: { id, statut: 'EN_ATTENTE' },
      data: { statut: 'ACCEPTEE', idMedicament, traiteLe: maintenant, idTraitePar: admin.userId },
    });
    if (maj.count !== 1) throw new ConflictError('Cette demande a deja ete traitee');
    return tx.demandeProduit.findUniqueOrThrow({ where: { id }, select: DEMANDE_SELECT });
  });

  await notifierSansBloquer({
    idUtilisateur: d.idDemandeur,
    type: 'DEMANDE_PRODUIT_TRAITEE',
    titre: `Demande ${d.numero} acceptée`,
    contenu: `« ${traitee.medicament?.libelle ?? d.libelle} » est au catalogue : vous pouvez l'approvisionner et le vendre.`,
    lienAction: '/pharmacien/demandes-produits',
    metadonnees: { idDemandeProduit: id },
  });
  logger.info('[CATALOGUE] demande acceptee', { numero: d.numero, existant: !!dto.idMedicamentExistant, parQui: admin.userId });
  return versVue(traitee);
}

export async function refuser(admin: JwtPayload, id: string, motif: string): Promise<DemandeProduitView> {
  const d = await reserver(id);
  const maj = await prisma.demandeProduit.updateMany({
    where: { id, statut: 'EN_ATTENTE' },
    data: { statut: 'REFUSEE', motifRefus: motif.trim(), traiteLe: new Date(), idTraitePar: admin.userId },
  });
  if (maj.count !== 1) throw new ConflictError('Cette demande a deja ete traitee');
  await notifierSansBloquer({
    idUtilisateur: d.idDemandeur,
    type: 'DEMANDE_PRODUIT_TRAITEE',
    titre: `Demande ${d.numero} refusée`,
    contenu: `« ${d.libelle} » n'a pas été ajouté au catalogue. Motif : ${motif.trim()}`,
    lienAction: '/pharmacien/demandes-produits',
    metadonnees: { idDemandeProduit: id },
  });
  logger.info('[CATALOGUE] demande refusee', { numero: d.numero, parQui: admin.userId });
  return versVue(await prisma.demandeProduit.findUniqueOrThrow({ where: { id }, select: DEMANDE_SELECT }));
}
