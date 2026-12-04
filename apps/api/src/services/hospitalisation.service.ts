// L'argent des cliniques, lot 7a : l'hospitalisation (2026-12-04).
//
// **Le parcours.** Le medecin (ou la sage-femme) decide d'hospitaliser, depuis
// la visite : c'est une decision medicale. L'accueil ou l'infirmier installe
// le patient dans un lit libre, puis le transfere si besoin. Le medecin decide
// la sortie ; le lit passe « a nettoyer ».
//
// **Chaque passage dans un lit fige la categorie et le prix de la nuit** du
// moment : changer un prix demain ne touche pas ce sejour (lot 7b : les nuits
// se facturent sur ces prix).
//
// **Ce que chacun voit.** Le nom du patient et son lit, jamais son motif ni
// son diagnostic. Seuls l'administrateur et l'accueil voient les prix.
import type {
  AccordAssureurSejourDto,
  HospitaliserDto,
  InstallerSejourDto,
  ModeSortie,
  SejourView,
  SortieSejourDto,
  StatutSejour,
  ValiderSortieDto,
} from '@baobaoheath/shared-types';
import { MODES_SORTIE } from '@baobaoheath/shared-types';
import { Prisma, Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { mesPermissions } from './metiers.service';
import { prochainNumero } from './numero.service';
import { factureDe, facturerNuits } from './facture-visite.service';
import { CAUTION_VERSEE, etatCaution, recalculerPartAssureur, resteAPayer, somme, tropPercu } from './part-assureur';
import { lireReglesDeLaStructure } from './tarifs-clinique.service';
import { accordDeLAdministrateur } from './caisse-clinique.service';

/** Ceux qui decident d'hospitaliser et de la sortie. */
const PRATICIENS: readonly Role[] = [Role.MEDECIN, Role.SAGE_FEMME];
/** Ceux qui installent et transferent. */
const INSTALLATEURS: readonly Role[] = [Role.AGENT_ACCUEIL, Role.INFIRMIER, Role.ADMIN_STRUCTURE];
/** Lot 7b : ceux qui valident la sortie (les nuits s'arretent, la facture se regle). */
const VALIDEURS: readonly Role[] = [Role.AGENT_ACCUEIL, Role.CAISSIER, Role.ADMIN_STRUCTURE];
/** Ceux qui voient les sejours de l'etablissement. */
const LECTEURS: readonly Role[] = [...PRATICIENS, ...INSTALLATEURS, Role.CAISSIER];
/** Ceux qui voient le prix d'une nuit et ce qui reste a payer : jamais les soignants. */
const VOIENT_PRIX: readonly Role[] = [Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL, Role.CAISSIER];

const net = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();

async function etablissementDe(user: JwtPayload, roles: readonly Role[]): Promise<string> {
  if (!roles.includes(user.role as Role)) throw new ForbiddenError('Action reservee a d autres metiers de l etablissement');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
  return u.idStructure;
}

const SELECTION = {
  id: true, numero: true, statut: true, idEpisode: true, consigne: true, decideLe: true, entreeLe: true, sortieLe: true, modeSortie: true,
  idDecidePar: true, idServiceSouhaite: true, sortieDecideeLe: true, accordAssureurNumero: true, accordAssureurPlafondGnf: true, cautionDemandeeGnf: true,
  episode: { select: { numero: true, factureVisite: { select: {
    totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true, idAssureur: true, tauxAssurancePourcent: true,
    assureur: { select: { exclusionsActes: { select: { categorie: true } } } },
    encaissements: { where: CAUTION_VERSEE, select: { montantGnf: true } },
  } } } },
  patient: { select: { id: true, sexe: true, utilisateur: { select: { prenom: true, nom: true } } } },
  mouvements: {
    select: {
      id: true, codeLit: true, categorie: true, prixNuitGnf: true, debut: true, fin: true, motifGenre: true, idLit: true,
      lit: { select: { chambre: { select: { service: { select: { nom: true } } } } } },
    },
    orderBy: { debut: 'asc' as const },
  },
} as const;

type SejourLu = Prisma.SejourGetPayload<{ select: typeof SELECTION }>;

async function vues(liste: SejourLu[], user: JwtPayload): Promise<SejourView[]> {
  const voitPrix = VOIENT_PRIX.includes(user.role as Role);
  const ids = [...new Set(liste.map((s) => s.idDecidePar))];
  const idsServices = [...new Set(liste.map((s) => s.idServiceSouhaite).filter((x): x is string => !!x))];
  const [medecins, services] = await Promise.all([
    ids.length ? prisma.utilisateur.findMany({ where: { id: { in: ids } }, select: { id: true, prenom: true, nom: true } }) : [],
    idsServices.length ? prisma.serviceHospitalier.findMany({ where: { id: { in: idsServices } }, select: { id: true, nom: true } }) : [],
  ]);
  const nomDe = new Map(medecins.map((m) => [m.id, `${m.prenom} ${m.nom}`]));
  const service = new Map(services.map((s) => [s.id, s]));
  return liste.map((s) => {
    const actuel = s.mouvements.find((m) => m.fin === null) ?? null;
    const f = s.episode.factureVisite;
    return {
      id: s.id, numero: s.numero, statut: s.statut as StatutSejour, idEpisode: s.idEpisode, numeroVisite: s.episode.numero,
      patient: { id: s.patient.id, prenom: s.patient.utilisateur.prenom, nom: s.patient.utilisateur.nom, sexe: s.patient.sexe },
      serviceSouhaite: s.idServiceSouhaite ? (service.get(s.idServiceSouhaite) ?? null) : null,
      consigne: s.consigne,
      decidePar: nomDe.get(s.idDecidePar) ?? '',
      decideLe: s.decideLe.toISOString(),
      entreeLe: s.entreeLe?.toISOString() ?? null,
      sortieLe: s.sortieLe?.toISOString() ?? null,
      modeSortie: (s.modeSortie as ModeSortie | null) ?? null,
      litActuel: actuel ? { id: actuel.idLit, code: actuel.codeLit, service: actuel.lit.chambre.service?.nom ?? null } : null,
      mouvements: s.mouvements.map((m) => ({
        id: m.id, codeLit: m.codeLit, categorie: m.categorie, prixNuitGnf: voitPrix ? m.prixNuitGnf : null,
        debut: m.debut.toISOString(), fin: m.fin?.toISOString() ?? null, motifGenre: m.motifGenre,
      })),
      sortieDecideeLe: s.sortieDecideeLe?.toISOString() ?? null,
      accordAssureur: s.accordAssureurNumero ? { numero: s.accordAssureurNumero, plafondGnf: s.accordAssureurPlafondGnf } : null,
      resteAPayerGnf: voitPrix ? (f ? resteAPayer(f) : 0) : null,
      assure: !!f?.idAssureur,
      // Lot 7c : la caution et le trop-percu, pour ceux qui voient l'argent.
      caution: voitPrix ? etatCaution(f, s, somme(f?.encaissements ?? [])) : null,
      aRendreGnf: voitPrix ? (f ? tropPercu(f) : 0) : null,
    };
  });
}

async function sejourDe(idStructure: string, id: string): Promise<SejourLu> {
  const s = await prisma.sejour.findFirst({ where: { id, idStructure }, select: SELECTION });
  if (!s) throw new NotFoundError('Hospitalisation introuvable dans votre etablissement');
  return s;
}

async function relire(user: JwtPayload, idStructure: string, id: string): Promise<SejourView> {
  return (await vues([await sejourDe(idStructure, id)], user))[0]!;
}

// ── La decision du medecin ──────────────────────────────────────────

/** Le medecin decide d'hospitaliser le patient de cette visite. */
export async function hospitaliser(user: JwtPayload, idEpisode: string, dto: HospitaliserDto): Promise<SejourView> {
  const idStructure = await etablissementDe(user, PRATICIENS);
  const episode = await prisma.episodeSoins.findFirst({
    where: { id: idEpisode, idStructure },
    select: { id: true, idPatient: true, statut: true, sejour: { select: { id: true, statut: true } } },
  });
  if (!episode) throw new NotFoundError('Visite introuvable dans votre etablissement');
  if (episode.statut === 'CLOS' || episode.statut === 'ANNULE') throw new ConflictError('Cette visite est terminee : ouvrez-en une autre');
  if (dto.idServiceSouhaite) {
    const svc = await prisma.serviceHospitalier.findFirst({ where: { id: dto.idServiceSouhaite, idStructure, actif: true }, select: { id: true } });
    if (!svc) throw new ValidationError("Ce service n'existe pas dans votre etablissement, ou il est ferme");
  }
  const consigne = net(dto.consigne).slice(0, 300) || null;
  // Lot 7c : la caution des regles de caisse, figee a la decision.
  const { cautionHospitalisationGnf } = await lireReglesDeLaStructure(idStructure);
  const donnees = {
    idServiceSouhaite: dto.idServiceSouhaite || null, consigne, idDecidePar: user.userId, decideLe: new Date(),
    cautionDemandeeGnf: cautionHospitalisationGnf,
  };

  const id = await prisma.$transaction(async (tx) => {
    let idSejour: string;
    if (episode.sejour) {
      // Une decision annulee se reprend ; une hospitalisation en cours, non.
      if (episode.sejour.statut !== 'ANNULE') throw new ConflictError('Ce patient est deja hospitalise pour cette visite');
      await tx.sejour.update({ where: { id: episode.sejour.id }, data: { ...donnees, statut: 'A_INSTALLER', annuleLe: null, idAnnulePar: null } });
      idSejour = episode.sejour.id;
    } else {
      const cree = await tx.sejour.create({
        data: { numero: await prochainNumero('HO', tx), idEpisode, idStructure, idPatient: episode.idPatient, ...donnees },
        select: { id: true },
      });
      idSejour = cree.id;
    }
    // Lot 7c : la caution s'encaisse sur la facture de la visite ; elle doit exister.
    if (cautionHospitalisationGnf > 0) await factureDe(tx, { id: idEpisode, idStructure, idPatient: episode.idPatient });
    return idSejour;
  });
  logger.info('[HOSPITALISATION] decidee', { idSejour: id, parQui: user.userId });
  return relire(user, idStructure, id);
}

/** La decision retiree, avant l'installation. */
export async function annuler(user: JwtPayload, id: string): Promise<SejourView> {
  const idStructure = await etablissementDe(user, [...PRATICIENS, Role.ADMIN_STRUCTURE]);
  const maj = await prisma.sejour.updateMany({
    where: { id, idStructure, statut: 'A_INSTALLER' },
    data: { statut: 'ANNULE', annuleLe: new Date(), idAnnulePar: user.userId },
  });
  if (maj.count !== 1) throw new ConflictError('Seule une hospitalisation pas encore installee s annule ; sinon, decidez la sortie');
  return relire(user, idStructure, id);
}

// ── L'installation et le transfert ──────────────────────────────────

/**
 * Le lit choisi : actif, dans une chambre ouverte de l'etablissement (et du
 * perimetre du metier, s'il en a un), libre et inoccupe. Une chambre d'un autre
 * genre se force avec un motif.
 */
async function litDisponible(user: JwtPayload, idStructure: string, idLit: string, sexe: string, motifGenre: string | undefined) {
  const { idServices } = await mesPermissions(user.userId);
  const lit = await prisma.lit.findFirst({
    where: {
      id: idLit, actif: true,
      chambre: { idStructure, actif: true, ...(idServices && idServices.length ? { idService: { in: idServices } } : {}) },
    },
    select: {
      id: true, lettre: true, etat: true,
      mouvements: { where: { fin: null }, select: { id: true } },
      chambre: { select: { numero: true, genre: true, categorie: { select: { nom: true, prixNuitGnf: true } } } },
    },
  });
  if (!lit) throw new NotFoundError('Lit introuvable dans votre etablissement');
  if (lit.mouvements.length) throw new ConflictError('Ce lit est deja occupe');
  if (lit.etat !== 'LIBRE') throw new ConflictError(lit.etat === 'A_NETTOYER' ? 'Ce lit est a nettoyer : liberez-le d abord sur le plan des lits' : 'Ce lit est hors service');
  const s = sexe.trim().toUpperCase();
  const autreGenre = (lit.chambre.genre === 'HOMMES' && s.startsWith('F')) || (lit.chambre.genre === 'FEMMES' && s.startsWith('M'));
  const motif = net(motifGenre);
  if (autreGenre && motif.length < 3) {
    throw new ConflictError(`La chambre ${lit.chambre.numero} est reservee aux ${lit.chambre.genre === 'HOMMES' ? 'hommes' : 'femmes'} : dites pourquoi vous y placez ce patient`);
  }
  return {
    id: lit.id, code: `${lit.chambre.numero}-${lit.lettre}`, categorie: lit.chambre.categorie.nom,
    prixNuitGnf: lit.chambre.categorie.prixNuitGnf, motifGenre: autreGenre ? motif.slice(0, 300) : null,
  };
}

function occupe(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

export async function installer(user: JwtPayload, id: string, dto: InstallerSejourDto): Promise<SejourView> {
  const idStructure = await etablissementDe(user, INSTALLATEURS);
  const s = await sejourDe(idStructure, id);
  if (s.statut !== 'A_INSTALLER') throw new ConflictError('Ce patient n attend pas de lit');
  const lit = await litDisponible(user, idStructure, dto.idLit, s.patient.sexe, dto.motifGenre);
  const maintenant = new Date();
  try {
    await prisma.$transaction(async (tx) => {
      const maj = await tx.sejour.updateMany({ where: { id, statut: 'A_INSTALLER' }, data: { statut: 'EN_COURS', entreeLe: maintenant } });
      if (maj.count !== 1) throw new ConflictError('Ce patient vient d etre installe : rechargez la page');
      await tx.mouvementLit.create({
        data: { idSejour: id, idLit: lit.id, debut: maintenant, codeLit: lit.code, categorie: lit.categorie, prixNuitGnf: lit.prixNuitGnf, idPar: user.userId, motifGenre: lit.motifGenre },
      });
      // Lot 7b : la premiere nuit entre sur la facture de la visite.
      await facturerNuits(tx, id, maintenant, user.userId);
    });
  } catch (e) {
    if (occupe(e)) throw new ConflictError('Ce lit vient d etre pris : choisissez-en un autre');
    throw e;
  }
  logger.info('[HOSPITALISATION] installee', { idSejour: id, lit: lit.code, parQui: user.userId });
  return relire(user, idStructure, id);
}

export async function transferer(user: JwtPayload, id: string, dto: InstallerSejourDto): Promise<SejourView> {
  const idStructure = await etablissementDe(user, INSTALLATEURS);
  const s = await sejourDe(idStructure, id);
  if (s.statut !== 'EN_COURS' && s.statut !== 'SORTIE_DECIDEE') throw new ConflictError('Seul un patient installe se transfere');
  const actuel = s.mouvements.find((m) => m.fin === null);
  if (!actuel) throw new ConflictError('Ce patient n a pas de lit');
  if (actuel.idLit === dto.idLit) throw new ValidationError('Le patient est deja dans ce lit');
  const lit = await litDisponible(user, idStructure, dto.idLit, s.patient.sexe, dto.motifGenre);
  const maintenant = new Date();
  try {
    await prisma.$transaction(async (tx) => {
      const ferme = await tx.mouvementLit.updateMany({ where: { id: actuel.id, fin: null }, data: { fin: maintenant } });
      if (ferme.count !== 1) throw new ConflictError('Ce patient vient de changer de lit : rechargez la page');
      // Le lit quitte se nettoie avant d'accueillir quelqu'un d'autre.
      await tx.lit.update({ where: { id: actuel.idLit }, data: { etat: 'A_NETTOYER', etatModifieLe: maintenant, idEtatModifiePar: user.userId } });
      await tx.mouvementLit.create({
        data: { idSejour: id, idLit: lit.id, debut: maintenant, codeLit: lit.code, categorie: lit.categorie, prixNuitGnf: lit.prixNuitGnf, idPar: user.userId, motifGenre: lit.motifGenre },
      });
      // Lot 7b : le lit quitte arrete ses nuits ; le nouveau commence les siennes.
      await facturerNuits(tx, id, maintenant, user.userId);
    });
  } catch (e) {
    if (occupe(e)) throw new ConflictError('Ce lit vient d etre pris : choisissez-en un autre');
    throw e;
  }
  logger.info('[HOSPITALISATION] transferee', { idSejour: id, vers: lit.code, parQui: user.userId });
  return relire(user, idStructure, id);
}

// ── La sortie, en deux temps (lot 7b, 2026-12-05) ───────────────────
//
// **Le medecin decide** : c'est une decision medicale, et il ne voit aucun
// montant. Le patient garde son lit. **L'accueil ou la caisse valide** : les
// nuits s'arretent, la facture finale se calcule ; avec un reste a payer, il
// faut l'accord de l'administrateur (decision du 2026-12-04). Le lit passe
// alors « a nettoyer ».

export async function sortie(user: JwtPayload, id: string, dto: SortieSejourDto): Promise<SejourView> {
  const idStructure = await etablissementDe(user, PRATICIENS);
  if (!(MODES_SORTIE as readonly string[]).includes(dto.modeSortie)) throw new ValidationError('Mode de sortie inconnu');
  const maj = await prisma.sejour.updateMany({
    where: { id, idStructure, statut: 'EN_COURS' },
    data: { statut: 'SORTIE_DECIDEE', modeSortie: dto.modeSortie, idSortiePar: user.userId, sortieDecideeLe: new Date() },
  });
  if (maj.count !== 1) throw new ConflictError('Seul un patient installe sort ; une decision pas encore installee s annule');
  logger.info('[HOSPITALISATION] sortie decidee', { idSejour: id, mode: dto.modeSortie, parQui: user.userId });
  return relire(user, idStructure, id);
}

/** L'accueil ou la caisse valide la sortie decidee par le medecin. */
export async function validerSortie(user: JwtPayload, id: string, dto: ValiderSortieDto): Promise<SejourView> {
  const idStructure = await etablissementDe(user, VALIDEURS);
  const s = await sejourDe(idStructure, id);
  if (s.statut !== 'SORTIE_DECIDEE') throw new ConflictError('Le medecin n a pas encore decide la sortie de ce patient');
  const maintenant = new Date();
  // 1. Les nuits jusqu'a maintenant, et la part de l'assureur.
  const idFacture = await prisma.$transaction(async (tx) => facturerNuits(tx, id, maintenant, user.userId));
  // 2. Ce qui reste a payer : avec un reste, l'accord de l'administrateur.
  let reste = 0;
  if (idFacture) {
    const f = await prisma.factureVisite.findUniqueOrThrow({ where: { id: idFacture }, select: { totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true } });
    reste = resteAPayer(f);
  }
  const idAutorisation = reste > 0
    ? await accordDeLAdministrateur(idStructure, dto.autorisation, `une sortie avec ${reste} GNF a payer`)
    : null;
  // 3. Le patient quitte son lit.
  const actuel = s.mouvements.find((m) => m.fin === null);
  await prisma.$transaction(async (tx) => {
    const fini = await tx.sejour.updateMany({
      where: { id, statut: 'SORTIE_DECIDEE' },
      data: { statut: 'TERMINE', sortieLe: maintenant, idSortieValideePar: user.userId, idAutorisationSortie: idAutorisation },
    });
    if (fini.count !== 1) throw new ConflictError('Cette sortie vient d etre validee : rechargez la page');
    if (actuel) {
      await tx.mouvementLit.update({ where: { id: actuel.id }, data: { fin: maintenant } });
      await tx.lit.update({ where: { id: actuel.idLit }, data: { etat: 'A_NETTOYER', etatModifieLe: maintenant, idEtatModifiePar: user.userId } });
    }
  });
  logger.info('[HOSPITALISATION] sortie validee', { idSejour: id, reste, parQui: user.userId, accordAdmin: idAutorisation !== null });
  return relire(user, idStructure, id);
}

// ── L'accord prealable de l'assureur (lot 7b, 2026-12-05) ───────────
//
// Beaucoup d'assureurs ne sont pas encore sur la plateforme : la clinique note
// l'accord recu (par telephone ou par courrier), son numero et un plafond s'il
// y en a un. Sans accord, les nuits sont a la charge du patient (decision du
// 2026-12-04) ; une fois note, la part de l'assureur se recalcule.

export async function noterAccordAssureur(user: JwtPayload, id: string, dto: AccordAssureurSejourDto): Promise<SejourView> {
  const idStructure = await etablissementDe(user, VALIDEURS);
  const numero = net(dto.numero);
  if (numero.length < 2) throw new ValidationError('Le numero de l accord de l assureur est requis');
  const plafond = dto.plafondGnf ?? null;
  if (plafond !== null && (!Number.isInteger(plafond) || plafond < 0)) throw new ValidationError('Le plafond est un nombre entier de francs, positif');
  const maj = await prisma.sejour.updateMany({
    where: { id, idStructure, statut: { in: ['A_INSTALLER', 'EN_COURS', 'SORTIE_DECIDEE'] } },
    data: { accordAssureurNumero: numero.slice(0, 60), accordAssureurPlafondGnf: plafond, accordNoteLe: new Date(), idAccordNotePar: user.userId },
  });
  if (maj.count !== 1) throw new ConflictError('Cette hospitalisation est terminee');
  const s = await prisma.sejour.findUniqueOrThrow({ where: { id }, select: { episode: { select: { factureVisite: { select: { id: true, statut: true } } } } } });
  const facture = s.episode.factureVisite;
  if (facture && facture.statut === 'OUVERTE') {
    await prisma.$transaction(async (tx) => { await recalculerPartAssureur(tx, facture.id); });
  }
  logger.info('[HOSPITALISATION] accord de l assureur note', { idSejour: id, parQui: user.userId });
  return relire(user, idStructure, id);
}

// ── Les listes ──────────────────────────────────────────────────────

/** L'hospitalisation d'une visite, s'il y en a une. */
export async function sejourDeLaVisite(user: JwtPayload, idEpisode: string): Promise<SejourView | null> {
  const idStructure = await etablissementDe(user, LECTEURS);
  const s = await prisma.sejour.findFirst({ where: { idEpisode, idStructure }, select: SELECTION });
  return s ? (await vues([s], user))[0]! : null;
}

/**
 * Les hospitalisations en attente d'un lit et en cours. `miens` : celles que le
 * medecin a decidees, ou de ses visites.
 */
export async function lister(user: JwtPayload, options: { miens?: boolean } = {}): Promise<SejourView[]> {
  const idStructure = await etablissementDe(user, LECTEURS);
  const liste = await prisma.sejour.findMany({
    where: {
      idStructure,
      statut: { in: ['A_INSTALLER', 'EN_COURS', 'SORTIE_DECIDEE'] },
      ...(options.miens ? { OR: [{ idDecidePar: user.userId }, { episode: { idResponsable: user.userId } }] } : {}),
    },
    select: SELECTION,
    orderBy: [{ statut: 'asc' }, { decideLe: 'asc' }],
    take: 300,
  });
  return vues(liste, user);
}
