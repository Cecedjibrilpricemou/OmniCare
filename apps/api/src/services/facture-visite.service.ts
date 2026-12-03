// L'argent des cliniques, lot 2 : la facture de la visite (2026-12-02).
//
// Une facture par visite (episode de soins), qui se remplit d'elle-meme :
//   - a l'admission, l'acte de consultation choisi par l'accueil ;
//   - les examens faits **au laboratoire de l'etablissement**, au prix de son
//     plateau technique ; un examen envoye a un laboratoire exterieur n'est
//     pas facture ici, c'est ce laboratoire qui le fait payer ;
//   - les actes que l'accueil ajoute (soins, pansements...).
//
// **Chaque ligne fige le nom et le prix du moment** : un tarif change demain
// ne touche pas a cette facture. Une ligne ne se supprime pas, elle s'annule
// avec un motif ; une analyse annulee annule sa ligne.
//
// **Le medecin ne voit aucun montant** (decision du 2026-12-02) : seuls
// l'accueil et l'administrateur lisent et modifient la facture.
import type {
  ActeFacturableView,
  AssuranceFactureView,
  AjouterActeFactureDto,
  CategorieActe,
  FactureVisiteView,
  LigneFactureVisiteView,
} from '@baobaoheath/shared-types';
import { Prisma, Role } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import type { JwtPayload } from '../types/auth.types';
import { prochainNumero } from './numero.service';
import { calculerPartAssureur, recalculerPartAssureur, resteAPayer } from './part-assureur';

/** La transaction du client Prisma etendu du projet. */
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Ceux qui voient l'argent de la visite. */
const ROLES_FACTURE: string[] = [Role.AGENT_ACCUEIL, Role.ADMIN_STRUCTURE];
export const QUANTITE_MAX = 100;
const CATEGORIES_ADMISSION: CategorieActe[] = ['CONSULTATION', 'URGENCE'];

async function structureDeLAccueil(user: JwtPayload): Promise<string> {
  if (!ROLES_FACTURE.includes(user.role)) throw new ForbiddenError('Reserve a l accueil et a l administrateur');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return u.idStructure;
}

async function episodeDe(idStructure: string, idEpisode: string) {
  const episode = await prisma.episodeSoins.findFirst({
    where: { id: idEpisode, idStructure },
    select: { id: true, idStructure: true, idPatient: true, statut: true },
  });
  if (!episode) throw new NotFoundError('Visite introuvable dans votre structure');
  return episode;
}

/** La facture de la visite, ouverte au premier acte facture. */
async function factureDe(tx: Tx, episode: { id: string; idStructure: string; idPatient: string }) {
  const existante = await tx.factureVisite.findUnique({ where: { idEpisode: episode.id }, select: { id: true, statut: true } });
  if (existante) {
    if (existante.statut !== 'OUVERTE') throw new ConflictError('La facture de cette visite est close');
    return existante.id;
  }
  const cree = await tx.factureVisite.create({
    data: { numero: await prochainNumero('FV', tx), idEpisode: episode.id, idStructure: episode.idStructure, idPatient: episode.idPatient },
    select: { id: true },
  });
  return cree.id;
}

async function recalculer(tx: Tx, idFacture: string): Promise<void> {
  const somme = await tx.ligneFactureVisite.aggregate({ where: { idFacture, annuleeLe: null }, _sum: { montantGnf: true } });
  await tx.factureVisite.update({ where: { id: idFacture }, data: { totalGnf: somme._sum.montantGnf ?? 0 } });
  // Lot 5 : un acte ajoute ou annule change aussi la part de l'assureur.
  await recalculerPartAssureur(tx, idFacture);
}

async function acteDeLaStructure(tx: Tx, idStructure: string, idActe: string) {
  const acte = await tx.acteTarife.findFirst({
    where: { id: idActe, idStructure, actif: true },
    select: { id: true, libelle: true, categorie: true, prixGnf: true },
  });
  if (!acte) throw new ValidationError('Acte introuvable ou desactive dans votre etablissement');
  return acte;
}

async function ajouterLigneActe(tx: Tx, idFacture: string, acte: { id: string; libelle: string; categorie: string; prixGnf: number }, quantite: number, idAuteur: string) {
  await tx.ligneFactureVisite.create({
    data: {
      idFacture, source: 'ACTE', idActe: acte.id, libelle: acte.libelle, categorie: acte.categorie,
      prixUnitaireGnf: acte.prixGnf, quantite, montantGnf: acte.prixGnf * quantite, idAjoutePar: idAuteur,
    },
  });
  await recalculer(tx, idFacture);
}

// ── Appeles par l'admission et par les analyses ─────────────────────────

/** A l'admission : la consultation choisie par l'accueil ouvre la facture. */
export async function facturerConsultation(
  tx: Tx,
  episode: { id: string; idStructure: string; idPatient: string },
  idActe: string,
  idAuteur: string,
): Promise<void> {
  const acte = await acteDeLaStructure(tx, episode.idStructure, idActe);
  if (!CATEGORIES_ADMISSION.includes(acte.categorie as CategorieActe)) {
    throw new ValidationError('A l admission, choisissez une consultation ou une urgence');
  }
  await ajouterLigneActe(tx, await factureDe(tx, episode), acte, 1, idAuteur);
}

/**
 * Les examens d'une demande faite au laboratoire de l'etablissement, au prix
 * de son plateau technique. Un examen sans prix declare entre a 0 GNF : il
 * reste visible, et l'accueil voit qu'il est a regler.
 */
export async function facturerExamensInternes(
  tx: Tx,
  episode: { id: string; idStructure: string; idPatient: string },
  demande: { idLaboratoire: string; lignes: { id: string; idExamen: string; examen: { libelle: string } }[] },
  idAuteur: string,
): Promise<void> {
  if (demande.idLaboratoire !== episode.idStructure || demande.lignes.length === 0) return;
  const plateau = await tx.plateauTechnique.findMany({
    where: { idStructure: episode.idStructure, idExamen: { in: demande.lignes.map((l) => l.idExamen) } },
    select: { idExamen: true, prixGnf: true },
  });
  const prix = new Map(plateau.map((p) => [p.idExamen, p.prixGnf ?? 0]));
  const idFacture = await factureDe(tx, episode);
  await tx.ligneFactureVisite.createMany({
    data: demande.lignes.map((l) => {
      const p = prix.get(l.idExamen) ?? 0;
      return {
        idFacture, source: 'EXAMEN' as const, idLigneDemande: l.id, libelle: l.examen.libelle, categorie: 'EXAMEN',
        prixUnitaireGnf: p, quantite: 1, montantGnf: p, idAjoutePar: idAuteur,
      };
    }),
  });
  await recalculer(tx, idFacture);
}

/** Une analyse annulee : ses examens sortent de la facture, avec le meme motif. */
export async function annulerLignesDeDemande(tx: Tx, idDemande: string, motif: string, idAuteur: string): Promise<void> {
  const lignes = await tx.ligneFactureVisite.findMany({
    where: { annuleeLe: null, ligneDemande: { idDemande } },
    select: { id: true, idFacture: true, facture: { select: { statut: true } } },
  });
  const ouvertes = lignes.filter((l) => l.facture.statut === 'OUVERTE');
  if (ouvertes.length === 0) return;
  await tx.ligneFactureVisite.updateMany({
    where: { id: { in: ouvertes.map((l) => l.id) } },
    data: { annuleeLe: new Date(), motifAnnulation: `Analyse annulee : ${motif}`.slice(0, 300), idAnnulePar: idAuteur },
  });
  for (const idFacture of new Set(ouvertes.map((l) => l.idFacture))) await recalculer(tx, idFacture);
}

// ── Pour l'accueil et l'administrateur ─────────────────────────────────

export const SELECTION_FACTURE = {
  id: true, numero: true, statut: true, totalGnf: true, remiseGnf: true, payeGnf: true, creeLe: true,
  partAssureurGnf: true, numeroAssure: true, tauxAssurancePourcent: true, franchiseAssuranceGnf: true, plafondAssuranceRestantGnf: true,
  assureur: { select: { nom: true, exclusionsActes: { select: { categorie: true } } } },
  lignes: {
    select: { id: true, source: true, libelle: true, categorie: true, prixUnitaireGnf: true, quantite: true, montantGnf: true, ajouteeLe: true, annuleeLe: true, motifAnnulation: true },
    orderBy: { ajouteeLe: 'asc' as const },
  },
} as const;

export function versVue(f: Prisma.FactureVisiteGetPayload<{ select: typeof SELECTION_FACTURE }>): FactureVisiteView {
  return {
    id: f.id, numero: f.numero, statut: f.statut, totalGnf: f.totalGnf, creeLe: f.creeLe.toISOString(),
    remiseGnf: f.remiseGnf, payeGnf: f.payeGnf, resteGnf: resteAPayer(f), partAssureurGnf: f.partAssureurGnf,
    assurance: vueAssurance(f),
    lignes: f.lignes.map((l): LigneFactureVisiteView => ({
      id: l.id, source: l.source, libelle: l.libelle, categorie: l.categorie, prixUnitaireGnf: l.prixUnitaireGnf,
      quantite: l.quantite, montantGnf: l.montantGnf, ajouteeLe: l.ajouteeLe.toISOString(),
      annulee: l.annuleeLe !== null, motifAnnulation: l.motifAnnulation,
    })),
  };
}

/** Le tiers payant de la facture, et ce qui a reduit la part de l'assureur. */
function vueAssurance(f: Prisma.FactureVisiteGetPayload<{ select: typeof SELECTION_FACTURE }>): AssuranceFactureView | null {
  if (!f.assureur || !f.tauxAssurancePourcent) return null;
  const exclues = f.assureur.exclusionsActes.map((e) => e.categorie);
  const { notes } = calculerPartAssureur(
    f.lignes.filter((l) => l.annuleeLe === null), f.totalGnf, f.remiseGnf,
    { tauxPourcent: f.tauxAssurancePourcent, franchiseGnf: f.franchiseAssuranceGnf, plafondRestantGnf: f.plafondAssuranceRestantGnf, exclues },
  );
  return { assureur: f.assureur.nom, numeroAssure: f.numeroAssure ?? '', tauxPourcent: f.tauxAssurancePourcent, categoriesExclues: exclues, notes };
}

/** Les actes actifs de l'etablissement, que l'accueil peut facturer. */
export async function actesFacturables(user: JwtPayload): Promise<ActeFacturableView[]> {
  const idStructure = await structureDeLAccueil(user);
  const actes = await prisma.acteTarife.findMany({
    where: { idStructure, actif: true },
    select: { id: true, libelle: true, categorie: true, specialite: true, prixGnf: true },
    orderBy: [{ categorie: 'asc' }, { libelle: 'asc' }],
  });
  return actes.map((a) => ({ ...a, categorie: a.categorie as CategorieActe }));
}

export async function lireFacture(user: JwtPayload, idEpisode: string): Promise<FactureVisiteView | null> {
  const idStructure = await structureDeLAccueil(user);
  await episodeDe(idStructure, idEpisode);
  const f = await prisma.factureVisite.findUnique({ where: { idEpisode }, select: SELECTION_FACTURE });
  return f ? versVue(f) : null;
}

export async function ajouterActe(user: JwtPayload, idEpisode: string, dto: AjouterActeFactureDto): Promise<FactureVisiteView> {
  const idStructure = await structureDeLAccueil(user);
  const episode = await episodeDe(idStructure, idEpisode);
  if (episode.statut === 'ANNULE') throw new ConflictError('Cette visite est annulee');
  const quantite = dto.quantite ?? 1;
  if (!Number.isInteger(quantite) || quantite < 1 || quantite > QUANTITE_MAX) throw new ValidationError(`La quantite va de 1 a ${QUANTITE_MAX}`);
  await prisma.$transaction(async (tx) => {
    const acte = await acteDeLaStructure(tx, idStructure, dto.idActe);
    await ajouterLigneActe(tx, await factureDe(tx, episode), acte, quantite, user.userId);
  });
  return (await lireFacture(user, idEpisode))!;
}

export async function annulerLigne(user: JwtPayload, idLigne: string, motif: string): Promise<FactureVisiteView> {
  const idStructure = await structureDeLAccueil(user);
  const propre = (motif ?? '').trim();
  if (propre.length < 3) throw new ValidationError('Dites pourquoi cette ligne est annulee');
  const ligne = await prisma.ligneFactureVisite.findFirst({
    where: { id: idLigne, facture: { idStructure } },
    select: { id: true, annuleeLe: true, idFacture: true, facture: { select: { statut: true, idEpisode: true } } },
  });
  if (!ligne) throw new NotFoundError('Ligne introuvable dans votre structure');
  if (ligne.annuleeLe) throw new ConflictError('Cette ligne est deja annulee');
  if (ligne.facture.statut !== 'OUVERTE') throw new ConflictError('La facture de cette visite est close');
  await prisma.$transaction(async (tx) => {
    await tx.ligneFactureVisite.update({
      where: { id: idLigne },
      data: { annuleeLe: new Date(), motifAnnulation: propre.slice(0, 300), idAnnulePar: user.userId },
    });
    await recalculer(tx, ligne.idFacture);
  });
  return (await lireFacture(user, ligne.facture.idEpisode))!;
}
