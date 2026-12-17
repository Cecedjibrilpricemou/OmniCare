// L'argent des cliniques, lot 2 : la facture de la visite (2026-12-02).
//
// Une facture par visite (episode de soins), qui se remplit d'elle-meme :
//   - a l'admission, l'acte de consultation choisi par l'accueil ;
//   - les examens faits **au laboratoire de l'etablissement**, au prix de son
//     plateau technique ; un examen envoye a un laboratoire exterieur n'est
//     pas facture ici, c'est ce laboratoire qui le fait payer ;
//   - les actes que l'accueil ajoute (soins, pansements...).
//
// **Le laboratoire autonome (2026-12-16).** Une demande venue d'un autre
// etablissement se paie au laboratoire qui la fait : il ouvre pour elle sa
// propre visite, et sa facture, des que la demande est reçue chez lui.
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
import { Prisma, Role, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import type { JwtPayload } from '../types/auth.types';
import { prochainNumero } from './numero.service';
import { retourAuStock } from './stock-soins.service';
import { CATEGORIE_HOSPITALISATION, calculerPartAssureur, conditionsHospitalisation, recalculerPartAssureur, resteAPayer } from './part-assureur';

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
export async function factureDe(tx: Tx, episode: { id: string; idStructure: string; idPatient: string }) {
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

export async function recalculer(tx: Tx, idFacture: string): Promise<void> {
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
  /** Lot T7 : le prix vu par le patient en ligne ; a defaut, celui du tarif. */
  prixConvenuGnf?: number,
): Promise<void> {
  const acte = await acteDeLaStructure(tx, episode.idStructure, idActe);
  if (!CATEGORIES_ADMISSION.includes(acte.categorie as CategorieActe)) {
    throw new ValidationError('A l admission, choisissez une consultation ou une urgence');
  }
  const prixGnf = prixConvenuGnf ?? acte.prixGnf;
  await ajouterLigneActe(tx, await factureDe(tx, episode), { ...acte, prixGnf }, 1, idAuteur);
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

/** Ce qu'il faut d'une demande pour la facturer au laboratoire. */
type DemandeAFacturer = {
  id: string;
  numero: string;
  idPatient: string;
  idLaboratoire: string;
  episode: { idStructure: string };
  lignes: { id: string; idExamen: string; examen: { libelle: string } }[];
};

/**
 * Une demande venue d'un autre etablissement, facturee par le laboratoire
 * qui la fait (2026-12-16). Il ouvre sa propre visite - le patient vient
 * chez lui - et y met les examens, au prix de son plateau technique.
 *
 * Rien a faire pour une demande faite sur place (l'etablissement la facture
 * lui-meme, a sa creation), ni pour une demande deja facturee ici : l'appel
 * peut se repeter sans rien doubler.
 */
export async function facturerAuLaboratoire(tx: Tx, demande: DemandeAFacturer, idAuteur: string): Promise<void> {
  if (demande.idLaboratoire === demande.episode.idStructure || demande.lignes.length === 0) return;
  const dejaFacturees = await tx.ligneFactureVisite.count({ where: { idLigneDemande: { in: demande.lignes.map((l) => l.id) } } });
  if (dejaFacturees > 0) return;
  const visite = await tx.episodeSoins.create({
    data: {
      numero: await prochainNumero('EP', tx),
      motif: `Analyses ${demande.numero}`.slice(0, 200),
      statut: 'EN_COURS',
      idPatient: demande.idPatient,
      idStructure: demande.idLaboratoire,
      idOuvertPar: idAuteur,
    },
    select: { id: true },
  });
  await facturerExamensInternes(tx, { id: visite.id, idStructure: demande.idLaboratoire, idPatient: demande.idPatient }, demande, idAuteur);
}

/**
 * Le reste a payer, au laboratoire autonome, pour cette demande ; null si
 * aucune facture du laboratoire ne la porte (2026-12-16).
 */
export async function resteDuAuLaboratoire(client: Pick<Tx, 'factureVisite'>, idDemande: string, idLaboratoire: string): Promise<number | null> {
  const factures = await client.factureVisite.findMany({
    where: { idStructure: idLaboratoire, statut: 'OUVERTE', lignes: { some: { annuleeLe: null, ligneDemande: { idDemande } } } },
    select: { totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true },
  });
  if (factures.length === 0) return null;
  return factures.reduce((s, f) => s + resteAPayer(f), 0);
}

/**
 * La visite ouverte au laboratoire autonome pour cette demande se ferme avec
 * elle : validee, elle est close ; renvoyee ailleurs ou annulee, annulee.
 * Seul un laboratoire autonome est concerne : a l'hopital, la visite est
 * celle du patient, et l'accueil la ferme.
 */
export async function fermerVisitesDuLaboratoire(tx: Tx, idDemande: string, statut: 'CLOS' | 'ANNULE'): Promise<void> {
  await tx.episodeSoins.updateMany({
    where: {
      statut: { in: ['OUVERT', 'EN_COURS'] },
      structure: { type: TypeStructure.LABORATOIRE },
      factureVisite: { lignes: { some: { ligneDemande: { idDemande } } } },
    },
    data: { statut, closLe: new Date() },
  });
}

/**
 * La demande part vers un autre laboratoire (2026-12-16) : ses examens
 * sortent de la facture de celui-ci, et se detachent de la demande pour que
 * le suivant puisse la facturer a son tour.
 */
export async function retirerDuLaboratoire(tx: Tx, idDemande: string, idLaboratoire: string, motif: string, idAuteur: string): Promise<void> {
  const lignes = await tx.ligneFactureVisite.findMany({
    where: { ligneDemande: { idDemande }, facture: { idStructure: idLaboratoire } },
    select: { id: true, idFacture: true, annuleeLe: true },
  });
  if (lignes.length === 0) return;
  await fermerVisitesDuLaboratoire(tx, idDemande, 'ANNULE');
  for (const l of lignes) {
    await tx.ligneFactureVisite.update({
      where: { id: l.id },
      data: {
        idLigneDemande: null,
        ...(l.annuleeLe ? {} : { annuleeLe: new Date(), motifAnnulation: `Demande renvoyee : ${motif}`.slice(0, 300), idAnnulePar: idAuteur }),
      },
    });
  }
  for (const idFacture of new Set(lignes.map((l) => l.idFacture))) await recalculer(tx, idFacture);
}

/** Une analyse annulee : ses examens sortent de la facture, avec le meme motif. */
export async function annulerLignesDeDemande(tx: Tx, idDemande: string, motif: string, idAuteur: string): Promise<void> {
  // 2026-12-16 : la visite ouverte pour elle au laboratoire autonome tombe aussi.
  await fermerVisitesDuLaboratoire(tx, idDemande, 'ANNULE');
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
  // Lot 7b : le numero de la visite, et l'accord de l'assureur pour les nuits.
  episode: { select: { numero: true, sejour: { select: { accordAssureurNumero: true, accordAssureurPlafondGnf: true, statut: true, cautionDemandeeGnf: true } } } },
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
    {
      tauxPourcent: f.tauxAssurancePourcent, franchiseGnf: f.franchiseAssuranceGnf, plafondRestantGnf: f.plafondAssuranceRestantGnf, exclues,
      hospitalisation: conditionsHospitalisation(f.episode?.sejour),
    },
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
  // Lot 7b : les nuits a ce jour, si le patient est hospitalise.
  await actualiserNuits({ idEpisode });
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
    select: { id: true, annuleeLe: true, idFacture: true, source: true, facture: { select: { statut: true, idEpisode: true } } },
  });
  if (!ligne) throw new NotFoundError('Ligne introuvable dans votre structure');
  if (ligne.annuleeLe) throw new ConflictError('Cette ligne est deja annulee');
  // Lot 7b : les nuits se comptent d'apres les dates du sejour, pas a la main.
  if (ligne.source === 'SEJOUR') throw new ConflictError('Les nuits se corrigent par les dates du sejour, pas sur la facture');
  if (ligne.facture.statut !== 'OUVERTE') throw new ConflictError('La facture de cette visite est close');
  await prisma.$transaction(async (tx) => {
    await tx.ligneFactureVisite.update({
      where: { id: idLigne },
      data: { annuleeLe: new Date(), motifAnnulation: propre.slice(0, 300), idAnnulePar: user.userId },
    });
    // Lot 9b : un medicament annule (erreur) revient en stock.
    if (ligne.source === 'MEDICAMENT') await retourAuStock(tx, idLigne, user.userId);
    await recalculer(tx, ligne.idFacture);
  });
  return (await lireFacture(user, ligne.facture.idEpisode))!;
}

// ── Lot 7b (2026-12-05) : les nuits d'hospitalisation ───────────────────
//
// **Par nuit passee** (decision du 2026-12-04) : chaque minuit franchi compte
// une nuit, a l'heure de Conakry (UTC), avec au moins une nuit pour un sejour
// tres court. Une ligne par passage dans un lit, au prix fige a l'entree dans
// ce lit : un transfert est facture au prix de chaque categorie.

const JOUR_MS = 86_400_000;

/** Les minuits franchis entre deux instants. */
export function nuitsEntre(debut: Date, fin: Date): number {
  return Math.max(0, Math.floor(fin.getTime() / JOUR_MS) - Math.floor(debut.getTime() / JOUR_MS));
}

/** Les nuits de chaque passage ; au moins une pour tout le sejour, sur le dernier lit. */
export function nuitsDesPassages(passages: readonly { debut: Date; fin: Date | null }[], maintenant: Date): number[] {
  const nuits = passages.map((p) => nuitsEntre(p.debut, p.fin ?? maintenant));
  if (nuits.length && !nuits.some((n) => n > 0)) nuits[nuits.length - 1] = 1;
  return nuits;
}

/**
 * Met les lignes de nuits d'un sejour a jour sur la facture de sa visite, puis
 * recalcule le total et la part de l'assureur. Une facture close n'est pas
 * touchee. Rend l'identifiant de la facture, ou null.
 */
export async function facturerNuits(tx: Tx, idSejour: string, maintenant: Date, idAuteur: string | null): Promise<string | null> {
  const s = await tx.sejour.findUnique({
    where: { id: idSejour },
    select: {
      idEpisode: true, idStructure: true, idPatient: true,
      mouvements: {
        select: { id: true, debut: true, fin: true, codeLit: true, categorie: true, prixNuitGnf: true, ligneFacture: { select: { id: true, quantite: true, annuleeLe: true } } },
        orderBy: { debut: 'asc' },
      },
    },
  });
  if (!s || s.mouvements.length === 0) return null;
  const existante = await tx.factureVisite.findUnique({ where: { idEpisode: s.idEpisode }, select: { id: true, statut: true } });
  if (existante && existante.statut !== 'OUVERTE') return null;
  const idFacture = existante?.id ?? await factureDe(tx, { id: s.idEpisode, idStructure: s.idStructure, idPatient: s.idPatient });

  const nuits = nuitsDesPassages(s.mouvements, maintenant);
  for (const [i, m] of s.mouvements.entries()) {
    const n = nuits[i]!;
    const l = m.ligneFacture;
    if (!l) {
      if (n > 0) {
        await tx.ligneFactureVisite.create({
          data: {
            idFacture, source: 'SEJOUR', idMouvementLit: m.id, libelle: `Hospitalisation — ${m.categorie} (${m.codeLit})`,
            categorie: CATEGORIE_HOSPITALISATION, prixUnitaireGnf: m.prixNuitGnf, quantite: n, montantGnf: m.prixNuitGnf * n, idAjoutePar: idAuteur,
          },
        });
      }
    } else if (n === 0) {
      // Un passage de moins d'une nuit, la nuit minimale allant au lit suivant.
      if (!l.annuleeLe) {
        await tx.ligneFactureVisite.update({
          where: { id: l.id },
          data: { annuleeLe: maintenant, motifAnnulation: 'Passage de moins d une nuit, compte sur le lit suivant', idAnnulePar: idAuteur },
        });
      }
    } else if (l.annuleeLe || l.quantite !== n) {
      await tx.ligneFactureVisite.update({
        where: { id: l.id },
        data: { quantite: n, montantGnf: m.prixNuitGnf * n, annuleeLe: null, motifAnnulation: null, idAnnulePar: null },
      });
    }
  }
  await recalculer(tx, idFacture);
  return idFacture;
}

/** Les nuits a ce jour, pour les sejours en cours d'une visite, d'une facture, d'une structure ou d'un patient. */
export async function actualiserNuits(filtre: { idEpisode?: string; idFacture?: string; idStructure?: string; idPatient?: string }): Promise<void> {
  const where: Prisma.SejourWhereInput = { statut: { in: ['EN_COURS', 'SORTIE_DECIDEE'] } };
  if (filtre.idEpisode) where.idEpisode = filtre.idEpisode;
  if (filtre.idFacture) where.episode = { factureVisite: { id: filtre.idFacture } };
  if (filtre.idStructure) where.idStructure = filtre.idStructure;
  if (filtre.idPatient) where.idPatient = filtre.idPatient;
  const sejours = await prisma.sejour.findMany({ where, select: { id: true }, take: 500 });
  const maintenant = new Date();
  for (const s of sejours) {
    await prisma.$transaction(async (tx) => { await facturerNuits(tx, s.id, maintenant, null); });
  }
}
