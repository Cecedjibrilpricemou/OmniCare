// L'argent des cliniques, lot 3 : la caisse (2026-12-02).
//
// Le caissier (ou l'accueil, si la clinique lui confie la caisse) ouvre sa
// caisse avec un fond, encaisse les factures des visites, et la ferme le soir
// en comptant les especes : l'ecart se voit et se justifie.
//
// Les regles viennent de l'administrateur (lot 1) : les modes acceptes, et la
// remise qu'un caissier peut faire seul. Au-dela, et pour toute annulation
// d'un encaissement, il faut l'accord de l'administrateur, donne par son
// telephone et son mot de passe - comme le titulaire en pharmacie.
//
// **La caisse ne lit rien du dossier medical** : le nom du patient, les actes
// factures, des montants.
//
// **Le laboratoire autonome a la meme caisse (2026-12-16).** Il n'a souvent
// ni accueil ni caissier : le laborantin et le directeur y encaissent, et le
// directeur peut creer un compte « caissier » pour son laboratoire.
import type {
  AnnulerEncaissementDto,
  AppliquerAssuranceFactureDto,
  AutorisationAdminDto,
  CloturerCaisseCliniqueDto,
  DemanderPaiementTelephoneDto,
  EncaissementVisiteView,
  EncaisserFactureDto,
  FactureACaisserView,
  FactureARendreView,
  FactureCaisseView,
  ModePaiement,
  OuvrirCaisseCliniqueDto,
  RemiseFactureDto,
  RenduVisiteView,
  SessionCaisseCliniqueView,
} from '@baobaoheath/shared-types';
import { Prisma, Role, StatutSessionCaisse, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { prevenirEcartCaisse } from './notifications-structure.service';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { verifyPassword } from '../utils/password.utils';
import type { JwtPayload } from '../types/auth.types';
import { identiteDocument } from './document-emetteur.service';
import * as chapchap from './chapchap.service';
import { MIN_MONTANT_PASSERELLE_GNF, ouvrirPaiementMobile } from './paiement.service';
import { paiementsDemoActifs } from './paiement-demo.service';
import { estReferenceDemo } from '../utils/reference-demo.util';
import { logger } from '../config/logger';
import { SELECTION_FACTURE, actualiserNuits, versVue } from './facture-visite.service';
import {
  CAUTION_VERSEE, STATUTS_CAUTION, STATUTS_SEJOUR_ACTIF, calculerPartAssureur, conditionsHospitalisation, etatCaution,
  recalculerPartAssureur, resteAPayer, somme, tropPercu,
} from './part-assureur';
import { couverturePourFacture } from './assurance.service';
import { prochainNumero } from './numero.service';
import { prevenirPaiementTardif, traiterPaiementTardif } from './annulations-teleconsultation.service';
import { TYPES_AVEC_TARIFS, lireReglesDeLaStructure } from './tarifs-clinique.service';

const PLAFOND_GNF = 2_000_000_000;
const ROLES_CAISSE: string[] = [Role.CAISSIER, Role.AGENT_ACCUEIL];
/** Au laboratoire autonome : son caissier, ses laborantins, son directeur. */
export const ROLES_CAISSE_LABO: string[] = [Role.CAISSIER, Role.TECHNICIEN_LABO, Role.ADMIN_STRUCTURE];
const MODES: ModePaiement[] = ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'];
/** Une facture plus vieille ne s'affiche plus dans la liste a encaisser ; elle se cherche. */
const JOURS_LISTE = 30;

async function caisseDe(user: JwtPayload): Promise<string> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: user.userId },
    select: { idStructure: true, structure: { select: { type: true } } },
  });
  if (u?.idStructure && u.structure?.type === TypeStructure.LABORATOIRE) {
    if (!ROLES_CAISSE_LABO.includes(user.role)) throw new ForbiddenError('Reserve a la caisse du laboratoire');
    return u.idStructure;
  }
  if (!ROLES_CAISSE.includes(user.role)) throw new ForbiddenError('Reserve a la caisse de l etablissement');
  if (!u?.idStructure || !u.structure || !TYPES_AVEC_TARIFS.includes(u.structure.type)) {
    throw new ForbiddenError('Aucun etablissement de soins rattache a votre compte');
  }
  return u.idStructure;
}

/** L'accord de l'administrateur de CET etablissement, verifie par son mot de passe. */
export async function accordDeLAdministrateur(idStructure: string, autorisation: AutorisationAdminDto | undefined, pourQuoi: string): Promise<string> {
  if (!autorisation?.telephone || !autorisation.motDePasse) {
    throw new ForbiddenError(`L accord de l administrateur est requis pour ${pourQuoi}`);
  }
  const admin = await prisma.utilisateur.findUnique({
    where: { telephone: autorisation.telephone.trim() },
    select: { id: true, idStructure: true, role: true, estActif: true, motDePasseHash: true },
  });
  if (
    !admin || !admin.estActif || admin.role !== Role.ADMIN_STRUCTURE || admin.idStructure !== idStructure
    || !(await verifyPassword(autorisation.motDePasse, admin.motDePasseHash))
  ) {
    throw new ForbiddenError('Accord de l administrateur refuse');
  }
  return admin.id;
}

function entierValide(v: number, min: number, message: string): number {
  if (!Number.isInteger(v) || v < min || v > PLAFOND_GNF) throw new ValidationError(message);
  return v;
}

// ── La session de caisse ───────────────────────────────────────────────

type SessionLue = { id: string; statut: StatutSessionCaisse; montantOuvertureGnf: number; ouverteLe: Date; clotureeLe: Date | null; montantCompteGnf: number | null; ecartGnf: number | null; motifEcart: string | null };

/** Lot 7c : les especes rendues aux patients depuis cette caisse. */
async function rendusDeLaSession(client: Pick<typeof prisma, 'renduVisite'>, idSession: string): Promise<number> {
  const r = await client.renduVisite.aggregate({ where: { idSession, modePaiement: 'ESPECES' }, _sum: { montantGnf: true } });
  return r._sum.montantGnf ?? 0;
}

async function vueSession(s: SessionLue): Promise<SessionCaisseCliniqueView> {
  const groupes = await prisma.encaissementVisite.groupBy({
    by: ['modePaiement'],
    where: { idSession: s.id, annuleLe: null, statut: 'CONFIRME' },
    _sum: { montantGnf: true },
    _count: true,
  });
  const rendus = await rendusDeLaSession(prisma, s.id);
  const totaux = Object.fromEntries(MODES.map((m) => [m, groupes.find((g) => g.modePaiement === m)?._sum.montantGnf ?? 0])) as Record<ModePaiement, number>;
  return {
    id: s.id,
    statut: s.statut,
    montantOuvertureGnf: s.montantOuvertureGnf,
    ouverteLe: s.ouverteLe.toISOString(),
    clotureeLe: s.clotureeLe?.toISOString() ?? null,
    totaux,
    nombreEncaissements: groupes.reduce((t, g) => t + g._count, 0),
    montantTheoriqueGnf: s.montantOuvertureGnf + totaux.ESPECES - rendus,
    rendusGnf: rendus,
    montantCompteGnf: s.montantCompteGnf,
    ecartGnf: s.ecartGnf,
    motifEcart: s.motifEcart,
  };
}

const SELECTION_SESSION = {
  id: true, statut: true, montantOuvertureGnf: true, ouverteLe: true, clotureeLe: true, montantCompteGnf: true, ecartGnf: true, motifEcart: true,
} as const;

/** La caisse ouverte du caissier, sinon sa derniere du jour. */
export async function maCaisse(user: JwtPayload): Promise<SessionCaisseCliniqueView | null> {
  const idStructure = await caisseDe(user);
  const debutJour = new Date();
  debutJour.setHours(0, 0, 0, 0);
  const s = await prisma.sessionCaisse.findFirst({
    where: { idStructure, idUtilisateur: user.userId, OR: [{ statut: StatutSessionCaisse.OUVERTE }, { ouverteLe: { gte: debutJour } }] },
    select: SELECTION_SESSION,
    orderBy: { ouverteLe: 'desc' },
  });
  return s ? vueSession(s) : null;
}

export async function ouvrirCaisse(user: JwtPayload, dto: OuvrirCaisseCliniqueDto): Promise<SessionCaisseCliniqueView> {
  const idStructure = await caisseDe(user);
  const fond = entierValide(dto.montantOuvertureGnf, 0, 'Le fond de caisse est un montant entier, positif ou nul');
  const ouverte = await prisma.sessionCaisse.findFirst({ where: { idStructure, idUtilisateur: user.userId, statut: StatutSessionCaisse.OUVERTE }, select: { id: true } });
  if (ouverte) throw new ConflictError('Votre caisse est deja ouverte');
  try {
    const s = await prisma.sessionCaisse.create({ data: { idStructure, idUtilisateur: user.userId, montantOuvertureGnf: fond }, select: SELECTION_SESSION });
    return vueSession(s);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictError('Votre caisse est deja ouverte');
    throw e;
  }
}

async function sessionOuverte(idStructure: string, userId: string) {
  const s = await prisma.sessionCaisse.findFirst({ where: { idStructure, idUtilisateur: userId, statut: StatutSessionCaisse.OUVERTE }, select: { id: true } });
  if (!s) throw new ConflictError('Ouvrez votre caisse avant d encaisser');
  return s.id;
}

export async function cloturerCaisse(user: JwtPayload, dto: CloturerCaisseCliniqueDto): Promise<SessionCaisseCliniqueView> {
  const idStructure = await caisseDe(user);
  const compte = entierValide(dto.montantCompteGnf, 0, 'Le montant compte est un montant entier, positif ou nul');
  const idSession = await sessionOuverte(idStructure, user.userId);
  const s = await prisma.$transaction(async (tx) => {
    const session = await tx.sessionCaisse.findUniqueOrThrow({ where: { id: idSession }, select: { montantOuvertureGnf: true } });
    // Une demande sur un telephone encore en attente : on ne ferme pas une caisse dont le compte peut encore bouger.
    const enAttente = await tx.encaissementVisite.count({ where: { idSession, statut: 'EN_ATTENTE' } });
    if (enAttente > 0) throw new ConflictError('Un paiement par telephone attend sa confirmation : verifiez-le ou abandonnez-le avant de fermer');
    const groupes = await tx.encaissementVisite.groupBy({ by: ['modePaiement'], where: { idSession, annuleLe: null, statut: 'CONFIRME' }, _sum: { montantGnf: true } });
    const mode = (m: ModePaiement) => groupes.find((g) => g.modePaiement === m)?._sum.montantGnf ?? 0;
    const theorique = session.montantOuvertureGnf + mode('ESPECES') - (await rendusDeLaSession(tx, idSession));
    const ecart = compte - theorique;
    const motif = dto.motifEcart?.trim() || null;
    if (ecart !== 0 && (!motif || motif.length < 5)) throw new ValidationError('La caisse presente un ecart : dites pourquoi, en quelques mots');
    const maj = await tx.sessionCaisse.updateMany({
      where: { id: idSession, statut: StatutSessionCaisse.OUVERTE },
      data: {
        statut: StatutSessionCaisse.CLOTUREE, clotureeLe: new Date(),
        montantEspecesEncaisseGnf: mode('ESPECES'), montantOrangeMoneyGnf: mode('ORANGE_MONEY'), montantMtnMomoGnf: mode('MTN_MOMO'),
        montantTheoriqueGnf: theorique, montantCompteGnf: compte, ecartGnf: ecart, motifEcart: ecart === 0 ? null : motif,
        version: { increment: 1 },
      },
    });
    if (maj.count !== 1) throw new ConflictError('Cette caisse est deja fermee');
    return tx.sessionCaisse.findUniqueOrThrow({ where: { id: idSession }, select: SELECTION_SESSION });
  });
  // Lot B des parametres : un ecart, au responsable, s'il l'a demande.
  await prevenirEcartCaisse(idStructure, { ecartGnf: s.ecartGnf ?? 0, idCaissier: user.userId, clotureeLe: s.clotureeLe ?? new Date(), chemin: '/hopital/finances' });
  return vueSession(s);
}

// ── Les factures a encaisser ───────────────────────────────────────────

// Lot 5 : la part de l'assureur ne se paie pas a la caisse.
const reste = resteAPayer;

type Client = Pick<typeof prisma, 'encaissementVisite'>;
/** Ce qui attend la confirmation de l'operateur : on ne le demande pas deux fois. */
async function montantEnAttente(client: Client, idFacture: string): Promise<number> {
  const a = await client.encaissementVisite.aggregate({ where: { idFacture, statut: 'EN_ATTENTE' }, _sum: { montantGnf: true } });
  return a._sum.montantGnf ?? 0;
}

/** Les factures ouvertes qui attendent un paiement ; la recherche porte sur le nom ou le numero. */
export async function facturesAEncaisser(user: JwtPayload, q?: string): Promise<FactureACaisserView[]> {
  const idStructure = await caisseDe(user);
  await actualiserNuits({ idStructure });
  const terme = (q ?? '').trim();
  const depuis = new Date(Date.now() - JOURS_LISTE * 24 * 3_600_000);
  const factures = await prisma.factureVisite.findMany({
    where: {
      idStructure,
      statut: 'OUVERTE',
      // Lot 7c : une facture encore vide, mais une caution a verser.
      AND: [{ OR: [{ totalGnf: { gt: 0 } }, { episode: { sejour: { statut: { in: [...STATUTS_CAUTION] }, cautionDemandeeGnf: { gt: 0 } } } }] }],
      ...(terme.length >= 2
        ? { OR: [
          { numero: { contains: terme, mode: 'insensitive' } },
          { episode: { numero: { contains: terme, mode: 'insensitive' } } },
          { patient: { utilisateur: { OR: [{ nom: { contains: terme, mode: 'insensitive' } }, { prenom: { contains: terme, mode: 'insensitive' } }] } } },
        ] }
        : { creeLe: { gte: depuis } }),
    },
    select: {
      id: true, numero: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true, creeLe: true, tauxAssurancePourcent: true,
      assureur: { select: { exclusionsActes: { select: { categorie: true } } } },
      episode: { select: { numero: true, sejour: { select: { statut: true, cautionDemandeeGnf: true, accordAssureurNumero: true } } } },
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
      encaissements: { where: CAUTION_VERSEE, select: { montantGnf: true } },
    },
    orderBy: { creeLe: 'desc' },
    take: 100,
  });
  const cautionRestante = (f: (typeof factures)[number]) => etatCaution(f, f.episode?.sejour, somme(f.encaissements ?? []))?.restanteGnf ?? 0;
  return factures
    .filter((f) => reste(f) > 0 || cautionRestante(f) > 0)
    .map((f) => ({
      id: f.id, numero: f.numero, numeroVisite: f.episode.numero,
      patient: { prenom: f.patient.utilisateur.prenom, nom: f.patient.utilisateur.nom },
      totalGnf: f.totalGnf, remiseGnf: f.remiseGnf, payeGnf: f.payeGnf, resteGnf: reste(f), creeLe: f.creeLe.toISOString(),
      partAssureurGnf: f.partAssureurGnf,
      cautionRestanteGnf: cautionRestante(f),
    }));
}

const SELECTION_ENCAISSEMENT = {
  id: true, numero: true, montantGnf: true, modePaiement: true, referenceTransaction: true, creeLe: true, annuleLe: true, motifAnnulation: true, idCaissier: true, canal: true, statut: true, numeroPayeur: true,
  estCaution: true,
} as const;

async function vueEncaissements(liste: Prisma.EncaissementVisiteGetPayload<{ select: typeof SELECTION_ENCAISSEMENT }>[]): Promise<EncaissementVisiteView[]> {
  const caissiers = await prisma.utilisateur.findMany({ where: { id: { in: [...new Set(liste.map((e) => e.idCaissier).filter((x): x is string => !!x))] } }, select: { id: true, prenom: true, nom: true } });
  const nom = new Map(caissiers.map((c) => [c.id, `${c.prenom} ${c.nom}`]));
  return liste.map((e) => ({
    id: e.id, numero: e.numero, montantGnf: e.montantGnf, modePaiement: e.modePaiement as ModePaiement,
    referenceTransaction: e.referenceTransaction, creeLe: e.creeLe.toISOString(), caissier: e.idCaissier ? (nom.get(e.idCaissier) ?? '') : 'En ligne',
    annule: e.annuleLe !== null, motifAnnulation: e.motifAnnulation, canal: e.canal, statut: e.statut, numeroPayeur: e.numeroPayeur,
    estCaution: e.estCaution,
  }));
}

const SELECTION_RENDU = { id: true, numero: true, montantGnf: true, creeLe: true, idCaissier: true } as const;

async function vueRendus(liste: Prisma.RenduVisiteGetPayload<{ select: typeof SELECTION_RENDU }>[]): Promise<RenduVisiteView[]> {
  if (!liste.length) return [];
  const caissiers = await prisma.utilisateur.findMany({ where: { id: { in: [...new Set(liste.map((r) => r.idCaissier))] } }, select: { id: true, prenom: true, nom: true } });
  const nom = new Map(caissiers.map((c) => [c.id, `${c.prenom} ${c.nom}`]));
  return liste.map((r) => ({ id: r.id, numero: r.numero, montantGnf: r.montantGnf, creeLe: r.creeLe.toISOString(), caissier: nom.get(r.idCaissier) ?? '' }));
}

async function factureDeLaCaisse(idStructure: string, idFacture: string) {
  const f = await prisma.factureVisite.findFirst({
    where: { id: idFacture, idStructure },
    select: {
      ...SELECTION_FACTURE,
      motifRemise: true,
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
      encaissements: { select: SELECTION_ENCAISSEMENT, orderBy: { creeLe: 'asc' } },
      rendus: { select: SELECTION_RENDU, orderBy: { creeLe: 'asc' } },
    },
  });
  if (!f) throw new NotFoundError('Facture introuvable dans votre etablissement');
  return f;
}

export async function lireFactureCaisse(user: JwtPayload, idFacture: string): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  // Lot 7b : les nuits a ce jour, si le patient est hospitalise.
  await actualiserNuits({ idFacture });
  const f = await factureDeLaCaisse(idStructure, idFacture);
  const regles = await lireReglesDeLaStructure(idStructure);
  // Lot 7c : la caution, et le trop-percu - une avance tant que le patient est hospitalise.
  const sejour = f.episode?.sejour;
  const actif = !!sejour && (STATUTS_SEJOUR_ACTIF as readonly string[]).includes(sejour.statut);
  const verse = somme(f.encaissements.filter((e) => e.estCaution && e.statut === 'CONFIRME' && !e.annuleLe));
  const trop = tropPercu(f);
  return {
    ...versVue(f),
    caution: etatCaution(f, sejour, verse),
    avanceGnf: actif ? trop : 0,
    aRendreGnf: actif ? 0 : trop,
    rendus: await vueRendus(f.rendus ?? []),
    numeroVisite: f.episode.numero,
    patient: { prenom: f.patient.utilisateur.prenom, nom: f.patient.utilisateur.nom },
    motifRemise: f.motifRemise,
    encaissements: await vueEncaissements(f.encaissements),
    plafondRemisePourcent: regles.plafondRemisePourcent,
    modesAcceptes: regles.modesAcceptes,
    paiementTelephone: chapchap.pullEstConfigure() || (await paiementsDemoActifs()),
  };
}

// ── Encaisser, remettre, annuler ───────────────────────────────────────

export async function encaisser(user: JwtPayload, idFacture: string, dto: EncaisserFactureDto): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const idSession = await sessionOuverte(idStructure, user.userId);
  const regles = await lireReglesDeLaStructure(idStructure);
  if (!regles.modesAcceptes.includes(dto.modePaiement)) throw new ValidationError('Ce mode de paiement n est pas accepte dans votre etablissement');
  const montant = entierValide(dto.montantGnf, 1, 'Le montant est un nombre entier de francs, plus grand que zero');
  const reference = dto.referenceTransaction?.trim() || null;
  if (dto.modePaiement !== 'ESPECES' && (!reference || reference.length < 4)) {
    throw new ValidationError('Saisissez la reference de la transaction, lue sur le SMS du patient');
  }

  const estCaution = dto.caution === true;
  await prisma.$transaction(async (tx) => {
    const f = await tx.factureVisite.findFirst({
      where: { id: idFacture, idStructure },
      select: {
        statut: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true, tauxAssurancePourcent: true,
        assureur: { select: { exclusionsActes: { select: { categorie: true } } } },
        episode: { select: { sejour: { select: { statut: true, cautionDemandeeGnf: true, accordAssureurNumero: true } } } },
        encaissements: { where: CAUTION_VERSEE, select: { montantGnf: true } },
      },
    });
    if (!f) throw new NotFoundError('Facture introuvable dans votre etablissement');
    if (f.statut !== 'OUVERTE') throw new ConflictError('Cette facture est close');
    if (estCaution) {
      // Lot 7c : une avance sur les nuits, jusqu'a la caution demandee.
      const caution = etatCaution(f, f.episode?.sejour, somme(f.encaissements ?? []));
      if (!caution) throw new ConflictError('Aucune caution n est demandee pour ce patient');
      if (montant > caution.restanteGnf) throw new ValidationError(`Il ne reste que ${caution.restanteGnf} GNF de caution a verser`);
    } else {
      const disponible = reste(f) - (await montantEnAttente(tx as Client, idFacture));
      if (montant > disponible) throw new ValidationError(`Il ne reste que ${Math.max(0, disponible)} GNF a payer sur cette facture`);
    }
    // Le verrou : la facture n'a pas bouge depuis sa lecture.
    const maj = await tx.factureVisite.updateMany({
      where: { id: idFacture, payeGnf: f.payeGnf, remiseGnf: f.remiseGnf, totalGnf: f.totalGnf, partAssureurGnf: f.partAssureurGnf },
      data: { payeGnf: { increment: montant } },
    });
    if (maj.count !== 1) throw new ConflictError('La facture a change pendant l encaissement : recommencez');
    await tx.encaissementVisite.create({
      data: {
        numero: await prochainNumero('RC', tx), idFacture, idSession, idStructure, montantGnf: montant,
        modePaiement: dto.modePaiement, referenceTransaction: reference, idCaissier: user.userId, estCaution,
      },
    });
  });
  return lireFactureCaisse(user, idFacture);
}

export async function accorderRemise(user: JwtPayload, idFacture: string, dto: RemiseFactureDto): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const motif = (dto.motif ?? '').trim();
  if (motif.length < 3) throw new ValidationError('Dites pourquoi cette remise');
  const montant = entierValide(dto.montantGnf, 0, 'La remise est un montant entier, positif ou nul');
  const f = await prisma.factureVisite.findFirst({
    where: { id: idFacture, idStructure },
    select: {
      statut: true, totalGnf: true, payeGnf: true, idAssureur: true,
      tauxAssurancePourcent: true, franchiseAssuranceGnf: true, plafondAssuranceRestantGnf: true,
      lignes: { where: { annuleeLe: null }, select: { categorie: true, montantGnf: true } },
      assureur: { select: { exclusionsActes: { select: { categorie: true } } } },
      episode: { select: { sejour: { select: { accordAssureurNumero: true, accordAssureurPlafondGnf: true } } } },
    },
  });
  if (!f) throw new NotFoundError('Facture introuvable dans votre etablissement');
  if (f.statut !== 'OUVERTE') throw new ConflictError('Cette facture est close');
  // Lot 5 : la remise profite au patient, pas a l'assureur : elle ne depasse
  // donc jamais ce que le patient doit lui-meme, part de l'assureur deduite.
  const part = f.tauxAssurancePourcent && f.assureur
    ? calculerPartAssureur(f.lignes, f.totalGnf, 0, {
      tauxPourcent: f.tauxAssurancePourcent, franchiseGnf: f.franchiseAssuranceGnf,
      plafondRestantGnf: f.plafondAssuranceRestantGnf, exclues: f.assureur.exclusionsActes.map((e) => e.categorie),
      hospitalisation: conditionsHospitalisation(f.episode?.sejour),
    }).partGnf
    : 0;
  if (montant > f.totalGnf - part - f.payeGnf) throw new ValidationError('La remise depasse ce qui reste a payer par le patient');
  const regles = await lireReglesDeLaStructure(idStructure);
  const pourcent = f.totalGnf > 0 ? (montant * 100) / f.totalGnf : 0;
  const idAccordePar = pourcent > regles.plafondRemisePourcent
    ? await accordDeLAdministrateur(idStructure, dto.autorisation, `une remise de plus de ${regles.plafondRemisePourcent} %`)
    : user.userId;
  await prisma.$transaction(async (tx) => {
    const maj = await tx.factureVisite.updateMany({
      where: { id: idFacture, statut: 'OUVERTE', payeGnf: f.payeGnf },
      data: { remiseGnf: montant, motifRemise: montant === 0 ? null : motif, idRemiseAccordeePar: montant === 0 ? null : idAccordePar },
    });
    if (maj.count !== 1) throw new ConflictError('La facture a change : recommencez');
    await recalculerPartAssureur(tx, idFacture);
  });
  return lireFactureCaisse(user, idFacture);
}

export async function annulerEncaissement(user: JwtPayload, idEncaissement: string, dto: AnnulerEncaissementDto): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const motif = (dto.motif ?? '').trim();
  if (motif.length < 3) throw new ValidationError('Dites pourquoi cet encaissement est annule');
  const e = await prisma.encaissementVisite.findFirst({
    where: { id: idEncaissement, idStructure },
    select: { id: true, idFacture: true, montantGnf: true, annuleLe: true, statut: true, session: { select: { statut: true } } },
  });
  if (!e) throw new NotFoundError('Encaissement introuvable dans votre etablissement');
  if (e.annuleLe) throw new ConflictError('Cet encaissement est deja annule');
  if (e.statut !== 'CONFIRME') throw new ConflictError('Seul un paiement confirme s annule ; un paiement en attente s abandonne');
  if (!e.session || e.session.statut !== StatutSessionCaisse.OUVERTE) throw new ConflictError('La caisse de cet encaissement est fermee : il ne s annule plus');
  const idAutorisePar = await accordDeLAdministrateur(idStructure, dto.autorisation, 'annuler un encaissement');
  await prisma.$transaction(async (tx) => {
    const maj = await tx.encaissementVisite.updateMany({
      where: { id: idEncaissement, annuleLe: null, statut: 'CONFIRME' },
      data: { annuleLe: new Date(), motifAnnulation: motif.slice(0, 300), idAnnulePar: user.userId, idAutorisePar },
    });
    if (maj.count !== 1) throw new ConflictError('Cet encaissement est deja annule');
    await tx.factureVisite.update({ where: { id: e.idFacture }, data: { payeGnf: { decrement: e.montantGnf } } });
  });
  return lireFactureCaisse(user, e.idFacture);
}

// ── Le recu ────────────────────────────────────────────────────────────

const echapper = (v: string | null | undefined) =>
  (v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const gnf = (n: number) => new Intl.NumberFormat('fr-FR').format(n).replace(/ | /g, ' ');
const LIBELLE_MODE: Record<ModePaiement, string> = { ESPECES: 'Especes', ORANGE_MONEY: 'Orange Money', MTN_MOMO: 'MTN Mobile Money' };

/** Le recu d'un encaissement, au format ticket (80 mm), a imprimer. */
export async function recuEncaissement(user: JwtPayload, idEncaissement: string): Promise<string> {
  const idStructure = await caisseDe(user);
  const e = await prisma.encaissementVisite.findFirst({ where: { id: idEncaissement, idStructure }, select: { idFacture: true, ...SELECTION_ENCAISSEMENT } });
  if (!e) throw new NotFoundError('Encaissement introuvable dans votre etablissement');
  if (e.statut !== 'CONFIRME') throw new ConflictError('Le recu n existe qu une fois le paiement confirme');
  const f = await lireFactureCaisse(user, e.idFacture);
  const [vue] = await vueEncaissements([e]);
  const identite = await identiteDocument(idStructure);
  const lignes = f.lignes.filter((l) => !l.annulee)
    .map((l) => `<tr><td>${echapper(l.libelle)}${l.quantite > 1 ? ` x${l.quantite}` : ''}</td><td class="m">${gnf(l.montantGnf)}</td></tr>`).join('');
  const date = new Date(e.creeLe).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Recu ${echapper(e.numero)}</title>
<style>
  body{font-family:Arial,sans-serif;width:72mm;margin:0 auto;padding:4mm;color:#000;font-size:12px}
  h1{font-size:15px;margin:0;text-align:center} .c{text-align:center} .p{color:#333;font-size:11px}
  table{width:100%;border-collapse:collapse;margin:6px 0} td{padding:2px 0;vertical-align:top} .m{text-align:right;white-space:nowrap}
  hr{border:0;border-top:1px dashed #000;margin:6px 0} .t td{font-weight:700;font-size:13px}
  .annule{border:2px solid #000;padding:4px;text-align:center;font-weight:700;margin-top:6px}
  @media print{@page{size:80mm auto;margin:0}}
</style></head><body>
<h1>${echapper(identite.nom)}</h1>
${identite.ligneEntete ? `<p class="c p">${echapper(identite.ligneEntete)}</p>` : ''}
${identite.emailContact ? `<p class="c p">${echapper(identite.emailContact)}</p>` : ''}
${identite.telephone ? `<p class="c p">Tel. ${echapper(identite.telephone)}</p>` : ''}
<hr>
<p>Recu <strong>${echapper(e.numero)}</strong><br>${date}<br>Facture ${echapper(f.numero)} · Visite ${echapper(f.numeroVisite)}<br>Patient : ${echapper(f.patient.prenom)} ${echapper(f.patient.nom)}</p>
<hr>
<table>${lignes}
<tr class="t"><td>Total</td><td class="m">${gnf(f.totalGnf)} GNF</td></tr>
${f.remiseGnf > 0 ? `<tr><td>Remise</td><td class="m">- ${gnf(f.remiseGnf)} GNF</td></tr>` : ''}
${f.assurance && f.partAssureurGnf > 0 ? `<tr><td>Pris par ${echapper(f.assurance.assureur)} (${f.assurance.tauxPourcent} %)</td><td class="m">- ${gnf(f.partAssureurGnf)} GNF</td></tr>` : ''}
</table>
<hr>
<table>
<tr class="t"><td>${e.estCaution ? 'Caution versee ce jour' : 'Paye ce jour'}</td><td class="m">${gnf(e.montantGnf)} GNF</td></tr>
<tr><td>Mode</td><td class="m">${LIBELLE_MODE[e.modePaiement as ModePaiement]}</td></tr>
${e.referenceTransaction ? `<tr><td>Reference</td><td class="m">${echapper(e.referenceTransaction)}</td></tr>` : ''}
${estReferenceDemo(e.referenceTransaction) ? '<tr><td colspan="2">Paiement de demonstration : aucun debit</td></tr>' : ''}
<tr><td>Deja paye au total</td><td class="m">${gnf(f.payeGnf)} GNF</td></tr>
<tr class="t"><td>Reste a payer</td><td class="m">${gnf(f.resteGnf)} GNF</td></tr>
${f.avanceGnf > 0 ? `<tr><td>Avance sur les nuits</td><td class="m">${gnf(f.avanceGnf)} GNF</td></tr>` : ''}
</table>
${vue!.annule ? `<p class="annule">ENCAISSEMENT ANNULE<br>${echapper(vue!.motifAnnulation)}</p>` : ''}
<hr>
<p class="c p">Caissier : ${echapper(vue!.caissier)}<br>${echapper(identite.copyright)}</p>
</body></html>`;
}

// ── Lot 5 : le tiers payant (2026-12-03) ──────────────────────────────

/**
 * La carte d'assurance du patient, appliquee a sa facture. Le taux de la
 * carte vaut pour tous les actes, sauf ceux que l'assureur retire de ses
 * contrats ; le patient ne paie plus que sa part.
 *
 * Refuse si le patient a deja paye plus que sa nouvelle part : il faut
 * d'abord annuler un paiement, avec l'accord de l'administrateur.
 */
export async function appliquerAssurance(user: JwtPayload, idFacture: string, dto: AppliquerAssuranceFactureDto): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const f = await prisma.factureVisite.findFirst({
    where: { id: idFacture, idStructure },
    select: { id: true, statut: true, idPatient: true, episode: { select: { sejour: { select: { id: true } } } } },
  });
  if (!f) throw new NotFoundError('Facture introuvable dans votre etablissement');
  if (f.statut !== 'OUVERTE') throw new ConflictError('Cette facture est close');
  const hospitalise = !!f.episode?.sejour;
  const c = await couverturePourFacture(user, dto.jetonCarte.trim(), { id: f.id, idStructure, idPatient: f.idPatient }, dto.photoComparee === true);

  await prisma.$transaction(async (tx) => {
    await tx.factureVisite.update({
      where: { id: idFacture },
      data: {
        idAssureur: c.idAssureur, idContratAssurance: c.idContratAssurance, idAdhesionAssurance: c.idAdhesionAssurance,
        numeroAssure: c.numeroAssure, tauxAssurancePourcent: c.tauxPourcent, franchiseAssuranceGnf: c.franchiseGnf,
        plafondAssuranceRestantGnf: c.plafondRestantGnf, idControleEligibilite: c.idControle,
        assuranceAppliqueeLe: new Date(), idAssuranceAppliqueePar: user.userId,
      },
    });
    await recalculerPartAssureur(tx, idFacture);
    const apres = await tx.factureVisite.findUniqueOrThrow({ where: { id: idFacture }, select: { totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true } });
    const attente = await montantEnAttente(tx as Client, idFacture);
    // Lot 7c : un patient hospitalise a pu verser une caution ; son trop-percu se rend a la sortie.
    if (!hospitalise && apres.payeGnf + attente > apres.totalGnf - apres.remiseGnf - apres.partAssureurGnf) {
      throw new ConflictError('Le patient a deja paye plus que sa part : annulez d abord un paiement, puis appliquez la carte');
    }
  });
  logger.info('[CAISSE] assurance appliquee a une facture', { idFacture, idAssureur: c.idAssureur, parQui: user.userId });
  return lireFactureCaisse(user, idFacture);
}

/** La carte retiree : le patient redoit la totalite, remise deduite. */
export async function retirerAssurance(user: JwtPayload, idFacture: string): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const f = await prisma.factureVisite.findFirst({ where: { id: idFacture, idStructure }, select: { statut: true, idAssureur: true } });
  if (!f) throw new NotFoundError('Facture introuvable dans votre etablissement');
  if (f.statut !== 'OUVERTE') throw new ConflictError('Cette facture est close');
  if (!f.idAssureur) return lireFactureCaisse(user, idFacture);
  await prisma.factureVisite.update({
    where: { id: idFacture },
    data: {
      partAssureurGnf: 0, idAssureur: null, idContratAssurance: null, idAdhesionAssurance: null, numeroAssure: null,
      tauxAssurancePourcent: null, franchiseAssuranceGnf: 0, plafondAssuranceRestantGnf: null,
      idControleEligibilite: null, assuranceAppliqueeLe: null, idAssuranceAppliqueePar: null,
    },
  });
  logger.info('[CAISSE] assurance retiree d une facture', { idFacture, parQui: user.userId });
  return lireFactureCaisse(user, idFacture);
}

// ── Lot 3b : la demande sur le telephone du patient (2026-12-03) ─────────
//
// La caisse envoie la demande ; le patient confirme sur son telephone avec
// son code. L'argent n'est compte qu'une fois l'operateur l'a confirme : par
// le rappel de Chap Chap Pay, ou quand le caissier verifie. **Un paiement
// acquis ne redescend jamais.**

/** Le prefixe des paiements de facture de visite chez Chap Chap Pay. */
export const PREFIXE_COMMANDE_VISITE = 'FVI-';

export async function demanderSurTelephone(user: JwtPayload, idFacture: string, dto: DemanderPaiementTelephoneDto): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const idSession = await sessionOuverte(idStructure, user.userId);
  if (!chapchap.pullEstConfigure() && !(await paiementsDemoActifs())) {
    throw new ConflictError('Le paiement sur le telephone n est pas encore active pour la plateforme');
  }
  const regles = await lireReglesDeLaStructure(idStructure);
  if (!regles.modesAcceptes.includes(dto.modePaiement)) throw new ValidationError('Ce mode de paiement n est pas accepte dans votre etablissement');
  const montant = entierValide(dto.montantGnf, MIN_MONTANT_PASSERELLE_GNF, `Le paiement sur le telephone demande au moins ${MIN_MONTANT_PASSERELLE_GNF} GNF`);
  const numero = (dto.numero ?? '').replace(/\s+/g, '');
  if (!/^\+?\d{8,15}$/.test(numero)) throw new ValidationError('Le numero de telephone du patient est invalide');

  const enc = await prisma.$transaction(async (tx) => {
    const f = await tx.factureVisite.findFirst({
      where: { id: idFacture, idStructure },
      select: { statut: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true, patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } } },
    });
    if (!f) throw new NotFoundError('Facture introuvable dans votre etablissement');
    if (f.statut !== 'OUVERTE') throw new ConflictError('Cette facture est close');
    const disponible = reste(f) - (await montantEnAttente(tx as Client, idFacture));
    if (montant > disponible) throw new ValidationError(`Il ne reste que ${Math.max(0, disponible)} GNF a payer sur cette facture`);
    const cree = await tx.encaissementVisite.create({
      data: {
        numero: await prochainNumero('RC', tx), idFacture, idSession, idStructure, montantGnf: montant, modePaiement: dto.modePaiement,
        idCaissier: user.userId, canal: 'TELEPHONE', statut: 'EN_ATTENTE', numeroPayeur: numero,
      },
      select: { id: true },
    });
    return { id: cree.id, nomClient: `${f.patient.utilisateur.prenom} ${f.patient.utilisateur.nom}` };
  });

  let paye: { statut: string; referenceTransaction: string | null } | null = null;
  try {
    const operation = await ouvrirPaiementMobile({
      montantGnf: montant, modePaiement: dto.modePaiement, numero, nomClient: enc.nomClient,
      orderId: PREFIXE_COMMANDE_VISITE + enc.id, description: 'Facture de visite',
    });
    await prisma.encaissementVisite.update({ where: { id: enc.id }, data: { idOperation: operation.operationId, urlPaiement: operation.urlPaiement || null } });
    paye = chapchap.estPaye(operation.statut) ? { statut: operation.statut!, referenceTransaction: operation.referenceTransaction ?? null } : null;
  } catch (e) {
    // Refusee d'emblee (numero inconnu, compte bloque) : rien n'attend plus.
    await prisma.encaissementVisite.update({ where: { id: enc.id }, data: { statut: 'ECHOUE' } });
    throw e;
  }
  // Deja payee (le mode demo) : confirmee tout de suite, par la decision unique.
  if (paye) await appliquerStatutEncaissement(enc.id, paye.statut, { referenceTransaction: paye.referenceTransaction });
  return lireFactureCaisse(user, idFacture);
}

/**
 * **Le point unique de decision** pour un paiement de visite qui attend
 * l'operateur : le rappel de Chap Chap Pay, la verification du caissier et
 * celle du patient arrivent tous ici.
 */
export async function appliquerStatutEncaissement(
  idEncaissement: string,
  statut: string,
  details: { referenceTransaction?: string | null } = {},
): Promise<{ changee: boolean; dejaPayee: boolean }> {
  const e = await prisma.encaissementVisite.findUnique({ where: { id: idEncaissement }, select: { id: true, statut: true, idFacture: true, montantGnf: true } });
  if (!e) throw new NotFoundError('Encaissement non trouve');
  if (e.statut === 'CONFIRME') return { changee: false, dejaPayee: true };
  if (chapchap.estPaye(statut)) {
    const resultat = await prisma.$transaction(async (tx) => {
      // Meme un paiement abandonne a la caisse : l'operateur a encaisse, l'argent est la.
      const maj = await tx.encaissementVisite.updateMany({
        where: { id: idEncaissement, statut: { in: ['EN_ATTENTE', 'ECHOUE'] } },
        data: { statut: 'CONFIRME', ...(details.referenceTransaction ? { referenceTransaction: details.referenceTransaction } : {}) },
      });
      if (maj.count !== 1) return null;
      await tx.factureVisite.update({ where: { id: e.idFacture }, data: { payeGnf: { increment: e.montantGnf } } });
      // Lot T6 : la seance en ligne ne peut plus avoir lieu ? Ce paiement est
      // rendu en entier, dans la meme transaction : jamais d'argent sans suite.
      return { tardif: await traiterPaiementTardif(tx, idEncaissement) };
    });
    const fait = resultat !== null;
    if (fait) logger.info('[CAISSE] paiement de visite confirme par l operateur', { idEncaissement });
    if (resultat?.tardif) {
      logger.info('[CAISSE] paiement arrive trop tard, remboursement a faire', { idEncaissement, numero: resultat.tardif.numero });
      try {
        await prevenirPaiementTardif(resultat.tardif);
      } catch (err) {
        logger.error('[CAISSE] prevenir du paiement tardif', { idEncaissement, erreur: (err as Error).message });
      }
    }
    return { changee: fait, dejaPayee: !fait };
  }
  if (!chapchap.estEnCours(statut) && e.statut === 'EN_ATTENTE') {
    await prisma.encaissementVisite.updateMany({ where: { id: idEncaissement, statut: 'EN_ATTENTE' }, data: { statut: 'ECHOUE' } });
    return { changee: true, dejaPayee: false };
  }
  return { changee: false, dejaPayee: false };
}

/** Le caissier relit l'etat chez l'operateur. */
export async function verifierEncaissement(user: JwtPayload, idEncaissement: string): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const e = await prisma.encaissementVisite.findFirst({ where: { id: idEncaissement, idStructure }, select: { idFacture: true, idOperation: true, statut: true } });
  if (!e) throw new NotFoundError('Encaissement introuvable dans votre etablissement');
  if (e.statut === 'EN_ATTENTE' && e.idOperation) {
    const op = await chapchap.relireOperation(e.idOperation);
    await appliquerStatutEncaissement(idEncaissement, op.statut ?? '', { referenceTransaction: op.referenceTransaction ?? null });
  }
  return lireFactureCaisse(user, e.idFacture);
}

/** Le patient n'a pas confirme : la caisse abandonne la demande. Relue d'abord, pour ne rien perdre. */
export async function abandonnerEncaissement(user: JwtPayload, idEncaissement: string): Promise<FactureCaisseView> {
  const vue = await verifierEncaissement(user, idEncaissement);
  await prisma.encaissementVisite.updateMany({ where: { id: idEncaissement, statut: 'EN_ATTENTE' }, data: { statut: 'ECHOUE' } });
  return lireFactureCaisse(user, vue.id);
}

// ── Lot 7c : le rendu du trop-percu (2026-12-06) ───────────────────────
//
// L'hospitalisation finie, le patient qui a paye plus que sa part (sa caution
// depassant ses nuits, l'accord de l'assureur arrive apres) recoit la
// difference **en especes**, de la caisse ouverte du caissier. Le montant est
// calcule, jamais saisi ; un rendu ne s'annule pas (la base le refuse).

/** Les especes du tiroir : le fond, les especes encaissees, moins celles deja rendues. */
async function especesDuTiroir(tx: Pick<typeof prisma, 'sessionCaisse' | 'encaissementVisite' | 'renduVisite'>, idSession: string): Promise<number> {
  const [s, e, r] = await Promise.all([
    tx.sessionCaisse.findUniqueOrThrow({ where: { id: idSession }, select: { montantOuvertureGnf: true } }),
    tx.encaissementVisite.aggregate({ where: { idSession, modePaiement: 'ESPECES', statut: 'CONFIRME', annuleLe: null }, _sum: { montantGnf: true } }),
    rendusDeLaSession(tx, idSession),
  ]);
  return s.montantOuvertureGnf + (e._sum.montantGnf ?? 0) - r;
}

export async function rendreTropPercu(user: JwtPayload, idFacture: string): Promise<FactureCaisseView> {
  const idStructure = await caisseDe(user);
  const idSession = await sessionOuverte(idStructure, user.userId);
  const montant = await prisma.$transaction(async (tx) => {
    const f = await tx.factureVisite.findFirst({
      where: { id: idFacture, idStructure },
      select: { statut: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true, episode: { select: { sejour: { select: { statut: true } } } } },
    });
    if (!f) throw new NotFoundError('Facture introuvable dans votre etablissement');
    if (f.statut === 'ANNULEE') throw new ConflictError('Cette facture est annulee');
    const s = f.episode.sejour;
    if (s && (STATUTS_SEJOUR_ACTIF as readonly string[]).includes(s.statut)) {
      throw new ConflictError('Le patient est encore hospitalise : son avance se rend a la sortie validee');
    }
    if ((await montantEnAttente(tx as Client, idFacture)) > 0) throw new ConflictError('Un paiement par telephone attend sa confirmation : verifiez-le d abord');
    const aRendre = tropPercu(f);
    if (aRendre <= 0) throw new ConflictError('Rien a rendre sur cette facture');
    const especes = await especesDuTiroir(tx, idSession);
    if (aRendre > especes) throw new ConflictError(`Votre caisse n a que ${Math.max(0, especes)} GNF en especes : il en faut ${aRendre} pour rendre`);
    // Le verrou : la facture n'a pas bouge depuis sa lecture.
    const maj = await tx.factureVisite.updateMany({
      where: { id: idFacture, payeGnf: f.payeGnf, remiseGnf: f.remiseGnf, totalGnf: f.totalGnf, partAssureurGnf: f.partAssureurGnf },
      data: { payeGnf: { decrement: aRendre } },
    });
    if (maj.count !== 1) throw new ConflictError('La facture a change pendant le rendu : recommencez');
    await tx.renduVisite.create({
      data: { numero: await prochainNumero('RD', tx), idFacture, idSession, idStructure, montantGnf: aRendre, idCaissier: user.userId },
    });
    return aRendre;
  });
  logger.info('[CAISSE] trop-percu rendu au patient', { idFacture, montant, parQui: user.userId });
  return lireFactureCaisse(user, idFacture);
}

/** Les hospitalisations finies dont le patient a trop paye : l'argent l'attend a la caisse. */
export async function facturesARendre(user: JwtPayload): Promise<FactureARendreView[]> {
  const idStructure = await caisseDe(user);
  const factures = await prisma.factureVisite.findMany({
    where: { idStructure, statut: { not: 'ANNULEE' }, payeGnf: { gt: 0 }, episode: { sejour: { statut: { in: ['TERMINE', 'ANNULE'] } } } },
    select: {
      id: true, numero: true, totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true,
      episode: { select: { numero: true, sejour: { select: { sortieLe: true, annuleLe: true } } } },
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
    },
    orderBy: { modifieLe: 'desc' },
    take: 500,
  });
  return factures
    .filter((f) => tropPercu(f) > 0)
    .map((f) => ({
      id: f.id, numero: f.numero, numeroVisite: f.episode.numero,
      patient: { prenom: f.patient.utilisateur.prenom, nom: f.patient.utilisateur.nom },
      aRendreGnf: tropPercu(f),
      sortieLe: (f.episode.sejour?.sortieLe ?? f.episode.sejour?.annuleLe)?.toISOString() ?? null,
    }));
}

/** Le recu du rendu, a faire signer par le patient. */
export async function recuRendu(user: JwtPayload, idRendu: string): Promise<string> {
  const idStructure = await caisseDe(user);
  const r = await prisma.renduVisite.findFirst({ where: { id: idRendu, idStructure }, select: { idFacture: true, ...SELECTION_RENDU } });
  if (!r) throw new NotFoundError('Rendu introuvable dans votre etablissement');
  const f = await lireFactureCaisse(user, r.idFacture);
  const [vue] = await vueRendus([r]);
  const identite = await identiteDocument(idStructure);
  const date = new Date(r.creeLe).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Rendu ${echapper(r.numero)}</title>
<style>
  body{font-family:Arial,sans-serif;width:72mm;margin:0 auto;padding:4mm;color:#000;font-size:12px}
  h1{font-size:15px;margin:0;text-align:center} .c{text-align:center} .p{color:#333;font-size:11px}
  table{width:100%;border-collapse:collapse;margin:6px 0} td{padding:2px 0;vertical-align:top} .m{text-align:right;white-space:nowrap}
  hr{border:0;border-top:1px dashed #000;margin:6px 0} .t td{font-weight:700;font-size:13px} .s{margin-top:18px}
  @media print{@page{size:80mm auto;margin:0}}
</style></head><body>
<h1>${echapper(identite.nom)}</h1>
${identite.ligneEntete ? `<p class="c p">${echapper(identite.ligneEntete)}</p>` : ''}
${identite.telephone ? `<p class="c p">Tel. ${echapper(identite.telephone)}</p>` : ''}
<hr>
<p>Rendu au patient <strong>${echapper(r.numero)}</strong><br>${date}<br>Facture ${echapper(f.numero)} · Visite ${echapper(f.numeroVisite)}<br>Patient : ${echapper(f.patient.prenom)} ${echapper(f.patient.nom)}</p>
<hr>
<table>
<tr><td>Total de la facture</td><td class="m">${gnf(f.totalGnf)} GNF</td></tr>
${f.remiseGnf > 0 ? `<tr><td>Remise</td><td class="m">- ${gnf(f.remiseGnf)} GNF</td></tr>` : ''}
${f.assurance && f.partAssureurGnf > 0 ? `<tr><td>Pris par ${echapper(f.assurance.assureur)}</td><td class="m">- ${gnf(f.partAssureurGnf)} GNF</td></tr>` : ''}
<tr class="t"><td>Rendu en especes</td><td class="m">${gnf(r.montantGnf)} GNF</td></tr>
</table>
<p class="s">Signature du patient :</p>
<hr>
<p class="c p">Caissier : ${echapper(vue!.caissier)}<br>${echapper(identite.copyright)}</p>
</body></html>`;
}
