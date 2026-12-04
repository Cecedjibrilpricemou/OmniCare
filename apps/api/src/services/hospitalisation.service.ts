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
  HospitaliserDto,
  InstallerSejourDto,
  ModeSortie,
  SejourView,
  SortieSejourDto,
  StatutSejour,
} from '@baobaoheath/shared-types';
import { MODES_SORTIE } from '@baobaoheath/shared-types';
import { Prisma, Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { mesPermissions } from './metiers.service';
import { prochainNumero } from './numero.service';

/** Ceux qui decident d'hospitaliser et de la sortie. */
const PRATICIENS: readonly Role[] = [Role.MEDECIN, Role.SAGE_FEMME];
/** Ceux qui installent et transferent. */
const INSTALLATEURS: readonly Role[] = [Role.AGENT_ACCUEIL, Role.INFIRMIER, Role.ADMIN_STRUCTURE];
/** Ceux qui voient les sejours de l'etablissement. */
const LECTEURS: readonly Role[] = [...PRATICIENS, ...INSTALLATEURS];
/** Ceux qui voient le prix d'une nuit. */
const VOIENT_PRIX: readonly Role[] = [Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL];

const net = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();

async function etablissementDe(user: JwtPayload, roles: readonly Role[]): Promise<string> {
  if (!roles.includes(user.role as Role)) throw new ForbiddenError('Action reservee a d autres metiers de l etablissement');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
  return u.idStructure;
}

const SELECTION = {
  id: true, numero: true, statut: true, idEpisode: true, consigne: true, decideLe: true, entreeLe: true, sortieLe: true, modeSortie: true,
  idDecidePar: true, idServiceSouhaite: true,
  episode: { select: { numero: true } },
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
  const donnees = { idServiceSouhaite: dto.idServiceSouhaite || null, consigne, idDecidePar: user.userId, decideLe: new Date() };

  let id: string;
  if (episode.sejour) {
    // Une decision annulee se reprend ; une hospitalisation en cours, non.
    if (episode.sejour.statut !== 'ANNULE') throw new ConflictError('Ce patient est deja hospitalise pour cette visite');
    await prisma.sejour.update({ where: { id: episode.sejour.id }, data: { ...donnees, statut: 'A_INSTALLER', annuleLe: null, idAnnulePar: null } });
    id = episode.sejour.id;
  } else {
    const cree = await prisma.$transaction(async (tx) => tx.sejour.create({
      data: { numero: await prochainNumero('HO', tx), idEpisode, idStructure, idPatient: episode.idPatient, ...donnees },
      select: { id: true },
    }));
    id = cree.id;
  }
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
  if (s.statut !== 'EN_COURS') throw new ConflictError('Seul un patient installe se transfere');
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
    });
  } catch (e) {
    if (occupe(e)) throw new ConflictError('Ce lit vient d etre pris : choisissez-en un autre');
    throw e;
  }
  logger.info('[HOSPITALISATION] transferee', { idSejour: id, vers: lit.code, parQui: user.userId });
  return relire(user, idStructure, id);
}

// ── La sortie, decidee par le medecin ───────────────────────────────

export async function sortie(user: JwtPayload, id: string, dto: SortieSejourDto): Promise<SejourView> {
  const idStructure = await etablissementDe(user, PRATICIENS);
  if (!(MODES_SORTIE as readonly string[]).includes(dto.modeSortie)) throw new ValidationError('Mode de sortie inconnu');
  const s = await sejourDe(idStructure, id);
  if (s.statut !== 'EN_COURS') throw new ConflictError('Seul un patient installe sort ; une decision pas encore installee s annule');
  const actuel = s.mouvements.find((m) => m.fin === null);
  const maintenant = new Date();
  await prisma.$transaction(async (tx) => {
    const maj = await tx.sejour.updateMany({
      where: { id, statut: 'EN_COURS' },
      data: { statut: 'TERMINE', sortieLe: maintenant, modeSortie: dto.modeSortie, idSortiePar: user.userId },
    });
    if (maj.count !== 1) throw new ConflictError('Cette hospitalisation vient de se terminer : rechargez la page');
    if (actuel) {
      await tx.mouvementLit.update({ where: { id: actuel.id }, data: { fin: maintenant } });
      await tx.lit.update({ where: { id: actuel.idLit }, data: { etat: 'A_NETTOYER', etatModifieLe: maintenant, idEtatModifiePar: user.userId } });
    }
  });
  logger.info('[HOSPITALISATION] sortie', { idSejour: id, mode: dto.modeSortie, parQui: user.userId });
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
      statut: { in: ['A_INSTALLER', 'EN_COURS'] },
      ...(options.miens ? { OR: [{ idDecidePar: user.userId }, { episode: { idResponsable: user.userId } }] } : {}),
    },
    select: SELECTION,
    orderBy: [{ statut: 'asc' }, { decideLe: 'asc' }],
    take: 300,
  });
  return vues(liste, user);
}
