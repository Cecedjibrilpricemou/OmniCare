import {
  Prisma,
  StatutSessionCaisse,
  StatutVente,
} from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { prevenirEcartCaisse } from './notifications-structure.service';
import type {
  CloturerSessionCaisseDto,
  OuvrirSessionCaisseDto,
  PeriodeFinances,
  RapportCaisseView,
  SessionCaisseView,
} from '@baobaoheath/shared-types';
import { ConflictError, ForbiddenError, ValidationError } from '../utils/app-error';
import type { JwtPayload } from '../types/auth.types';
import { estTitulaire, officineDe } from './vente.service';
import { chiffreParEquipe, etatGardeSession } from './chiffre-equipes.service';

export const SESSION_INCLUDE = {
  utilisateur: { select: { id: true, prenom: true, nom: true } },
} satisfies Prisma.SessionCaisseInclude;
const PLAFOND_MONTANT_GNF = 2_000_000_000;

export type SessionAvecUtilisateur = Prisma.SessionCaisseGetPayload<{ include: typeof SESSION_INCLUDE }>;

function jour(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Debut inclus, fin exclue, de la periode qui contient `date`. 2026-12-15 :
 * la semaine (du lundi) et le semestre (janvier-juin, juillet-decembre)
 * s'ajoutent au jour, au mois et a l'annee.
 */
export function bornes(periode: PeriodeFinances, date: string | undefined, maintenant = new Date()) {
  const reference = date ? new Date(`${date}T00:00:00`) : new Date(maintenant);
  if (Number.isNaN(reference.getTime())) throw new ValidationError('Date de rapport invalide');
  const a = reference.getFullYear();
  const m = reference.getMonth();
  const j = reference.getDate();
  switch (periode) {
    case 'SEMAINE': {
      const lundi = j - ((reference.getDay() + 6) % 7);
      return { debut: new Date(a, m, lundi), fin: new Date(a, m, lundi + 7) };
    }
    case 'MOIS': return { debut: new Date(a, m, 1), fin: new Date(a, m + 1, 1) };
    case 'SEMESTRE': { const d = m < 6 ? 0 : 6; return { debut: new Date(a, d, 1), fin: new Date(a, d + 6, 1) }; }
    case 'ANNEE': return { debut: new Date(a, 0, 1), fin: new Date(a + 1, 0, 1) };
    default: { const debut = jour(reference); return { debut, fin: new Date(a, m, j + 1) }; }
  }
}

type Client = Pick<typeof prisma, 'remboursementVente'>;

/**
 * Ce qui a ete rendu aux clients, par session et par mode (EF-08-07). L'argent
 * sort de la session de celui qui rembourse : ses especes attendues baissent.
 */
async function remboursementsParSession(ids: string[], client: Client = prisma) {
  const groupes = ids.length
    ? await client.remboursementVente.groupBy({ by: ['idSessionCaisse', 'modePaiement'], where: { idSessionCaisse: { in: ids } }, _sum: { montantGnf: true } })
    : [];
  const parSession = new Map<string, Record<string, number>>();
  for (const g of groupes) {
    const modes = parSession.get(g.idSessionCaisse) ?? {};
    modes[g.modePaiement] = (modes[g.modePaiement] ?? 0) + (g._sum.montantGnf ?? 0);
    parSession.set(g.idSessionCaisse, modes);
  }
  return parSession;
}

const totalRembourse = (modes: Record<string, number> | undefined) => Object.values(modes ?? {}).reduce((a, b) => a + b, 0);

type ClientMouvements = Pick<typeof prisma, 'mouvementCaisse'>;

/**
 * PH3 : les especes entrees et sorties hors des ventes, par session. Seuls
 * les mouvements valides comptent ; une sortie en attente ne compte pas
 * encore, mais elle est signalee.
 */
export async function mouvementsParSession(ids: string[], client: ClientMouvements = prisma) {
  const groupes = ids.length
    ? await client.mouvementCaisse.groupBy({ by: ['idSession', 'sens', 'statut'], where: { idSession: { in: ids } }, _sum: { montantGnf: true }, _count: true })
    : [];
  const parSession = new Map<string, { entrees: number; sorties: number; enAttente: number }>();
  for (const g of groupes) {
    const cumul = parSession.get(g.idSession) ?? { entrees: 0, sorties: 0, enAttente: 0 };
    if (g.statut === 'VALIDE' && g.sens === 'ENTREE') cumul.entrees += g._sum.montantGnf ?? 0;
    if (g.statut === 'VALIDE' && g.sens === 'SORTIE') cumul.sorties += g._sum.montantGnf ?? 0;
    if (g.statut === 'EN_ATTENTE') cumul.enAttente += g._count;
    parSession.set(g.idSession, cumul);
  }
  return parSession;
}

/**
 * PH3 : avec `aveugle`, une caisse encore ouverte ne dit pas ce qu'elle doit
 * contenir. Le caissier compte d'abord ; l'ecart apparait a la cloture.
 */
export async function versVuesSessions(sessions: SessionAvecUtilisateur[], aveugle = false): Promise<SessionCaisseView[]> {
  if (sessions.length === 0) return [];
  const groupes = await prisma.venteComptoir.groupBy({
    by: ['idSessionCaisse', 'statut', 'modePaiement'],
    where: { idSessionCaisse: { in: sessions.map((session) => session.id) } },
    _sum: { montantPatientGnf: true },
    _count: true,
  });
  const parSession = new Map<string, typeof groupes>();
  for (const groupe of groupes) {
    if (!groupe.idSessionCaisse) continue;
    const liste = parSession.get(groupe.idSessionCaisse) ?? [];
    liste.push(groupe);
    parSession.set(groupe.idSessionCaisse, liste);
  }

  const rembourses = await remboursementsParSession(sessions.map((session) => session.id));
  const mouvements = await mouvementsParSession(sessions.map((session) => session.id));
  return sessions.map((session) => {
    const mvt = mouvements.get(session.id) ?? { entrees: 0, sorties: 0, enAttente: 0 };
    const masquer = aveugle && session.statut === StatutSessionCaisse.OUVERTE;
    const ventes = parSession.get(session.id) ?? [];
    const rendus = rembourses.get(session.id) ?? {};
    const especes = ventes
      .filter((vente) => vente.statut === StatutVente.PAYEE && vente.modePaiement === 'ESPECES')
      .reduce((total, vente) => total + (vente._sum.montantPatientGnf ?? 0), 0) - (rendus['ESPECES'] ?? 0);
    const orangeMoney = ventes
      .filter((vente) => vente.statut === StatutVente.PAYEE && vente.modePaiement === 'ORANGE_MONEY')
      .reduce((total, vente) => total + (vente._sum.montantPatientGnf ?? 0), 0) - (rendus['ORANGE_MONEY'] ?? 0);
    const mtnMomo = ventes
      .filter((vente) => vente.statut === StatutVente.PAYEE && vente.modePaiement === 'MTN_MOMO')
      .reduce((total, vente) => total + (vente._sum.montantPatientGnf ?? 0), 0) - (rendus['MTN_MOMO'] ?? 0);
    const count = (statut: StatutVente) => ventes
      .filter((vente) => vente.statut === statut)
      .reduce((total, vente) => total + vente._count, 0);
    return {
      id: session.id,
      statut: session.statut,
      montantOuvertureGnf: session.montantOuvertureGnf,
      montantRembourseGnf: totalRembourse(rendus),
      montantEspecesEncaisseGnf: masquer ? null : session.montantEspecesEncaisseGnf ?? especes,
      montantOrangeMoneyGnf: session.montantOrangeMoneyGnf ?? orangeMoney,
      montantMtnMomoGnf: session.montantMtnMomoGnf ?? mtnMomo,
      montantTheoriqueGnf: masquer ? null : session.montantTheoriqueGnf ?? session.montantOuvertureGnf + especes + mvt.entrees - mvt.sorties,
      comptageAveugle: masquer,
      montantEntreesGnf: mvt.entrees,
      montantSortiesGnf: mvt.sorties,
      sortiesEnAttente: mvt.enAttente,
      montantCompteGnf: session.montantCompteGnf,
      ecartGnf: session.ecartGnf,
      motifEcart: session.motifEcart,
      ouverteLe: session.ouverteLe.toISOString(),
      clotureeLe: session.clotureeLe?.toISOString() ?? null,
      nombreVentesPayees: session.nombreVentesPayees ?? count(StatutVente.PAYEE),
      nombreVentesEnAttente: session.nombreVentesEnAttente ?? count(StatutVente.EN_ATTENTE),
      nombreVentesAnnulees: session.nombreVentesAnnulees ?? count(StatutVente.ANNULEE),
      utilisateur: session.utilisateur,
    };
  });
}

export async function sessionCourante(user: JwtPayload): Promise<SessionCaisseView | null> {
  const idStructure = await officineDe(user.userId);
  const maintenant = new Date();
  const debutJour = jour(maintenant);
  const sessions = await prisma.sessionCaisse.findMany({
    where: {
      idStructure,
      idUtilisateur: user.userId,
      OR: [
        { statut: StatutSessionCaisse.OUVERTE },
        { ouverteLe: { gte: debutJour } },
      ],
    },
    include: SESSION_INCLUDE,
    orderBy: { ouverteLe: 'desc' },
    take: 1,
  });
  const vue = (await versVuesSessions(sessions, !(await estTitulaire(user.userId))))[0] ?? null;
  // Equipes jour et nuit (2026-12-05) : une session ouverte pendant une garde
  // terminee est a cloturer, pour que chaque equipe rende ses comptes.
  if (vue && sessions[0]!.statut === StatutSessionCaisse.OUVERTE) {
    return { ...vue, ...(await etatGardeSession(idStructure, sessions[0]!.ouverteLe, maintenant)) };
  }
  return vue;
}

export async function ouvrirSession(
  user: JwtPayload,
  dto: OuvrirSessionCaisseDto,
): Promise<SessionCaisseView> {
  if (!Number.isInteger(dto.montantOuvertureGnf) || dto.montantOuvertureGnf < 0
    || dto.montantOuvertureGnf > PLAFOND_MONTANT_GNF) {
    throw new ValidationError('Le fond de caisse doit etre un montant entier valide');
  }
  const idStructure = await officineDe(user.userId);
  const ouverte = await prisma.sessionCaisse.findFirst({
    where: { idStructure, idUtilisateur: user.userId, statut: StatutSessionCaisse.OUVERTE },
    select: { id: true },
  });
  if (ouverte) throw new ConflictError('Une session de caisse est deja ouverte');
  try {
    const session = await prisma.sessionCaisse.create({
      data: {
        idStructure,
        idUtilisateur: user.userId,
        montantOuvertureGnf: dto.montantOuvertureGnf,
      },
      include: SESSION_INCLUDE,
    });
    return (await versVuesSessions([session]))[0]!;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictError('Une session de caisse est deja ouverte');
    }
    throw error;
  }
}

export async function cloturerSession(
  user: JwtPayload,
  idSession: string,
  dto: CloturerSessionCaisseDto,
): Promise<SessionCaisseView> {
  if (!Number.isInteger(dto.montantCompteGnf) || dto.montantCompteGnf < 0
    || dto.montantCompteGnf > PLAFOND_MONTANT_GNF) {
    throw new ValidationError('Le montant compte doit etre un montant entier valide');
  }
  const idStructure = await officineDe(user.userId);
  const titulaire = await estTitulaire(user.userId);
  const session = await prisma.sessionCaisse.findFirst({
    where: { id: idSession, idStructure, ...(!titulaire ? { idUtilisateur: user.userId } : {}) },
    select: { id: true, statut: true, montantOuvertureGnf: true },
  });
  if (!session) throw new ForbiddenError('Cette session ne vous appartient pas');
  if (session.statut !== StatutSessionCaisse.OUVERTE) {
    throw new ConflictError('Cette session de caisse est deja cloturee');
  }

  await prisma.$transaction(async (tx) => {
    const verrou = await tx.sessionCaisse.updateMany({
      where: { id: session.id, statut: StatutSessionCaisse.OUVERTE },
      data: { version: { increment: 1 } },
    });
    if (verrou.count !== 1) throw new ConflictError('Cette session de caisse est deja cloturee');

    const groupes = await tx.venteComptoir.groupBy({
      by: ['statut', 'modePaiement'],
      where: {
        idSessionCaisse: session.id,
      },
      _sum: { montantPatientGnf: true },
      _count: true,
    });
    // Ce qui a ete rendu aux clients sort de la caisse : on le deduit (EF-08-07).
    const rendus = (await remboursementsParSession([session.id], tx)).get(session.id) ?? {};
    const montantMode = (mode: string) => groupes
      .filter((groupe) => groupe.statut === StatutVente.PAYEE && groupe.modePaiement === mode)
      .reduce((total, groupe) => total + (groupe._sum.montantPatientGnf ?? 0), 0) - (rendus[mode] ?? 0);
    const nombreStatut = (statut: StatutVente) => groupes
      .filter((groupe) => groupe.statut === statut)
      .reduce((total, groupe) => total + groupe._count, 0);
    const especes = montantMode('ESPECES');
    // PH3 : une sortie qui attend l'accord du titulaire bloque la cloture,
    // sinon on ne saurait pas si l'argent est encore dans la caisse.
    const mvt = (await mouvementsParSession([session.id], tx)).get(session.id) ?? { entrees: 0, sorties: 0, enAttente: 0 };
    if (mvt.enAttente > 0) {
      throw new ConflictError("Une sortie d'especes attend l'accord du titulaire : elle doit etre acceptee ou refusee avant la cloture");
    }
    const montantTheoriqueGnf = session.montantOuvertureGnf + especes + mvt.entrees - mvt.sorties;
    if (montantTheoriqueGnf > PLAFOND_MONTANT_GNF) {
      throw new ValidationError('Le montant theorique depasse le plafond de la caisse');
    }
    const ecartGnf = dto.montantCompteGnf - montantTheoriqueGnf;
    const motif = dto.motifEcart?.trim();
    if (ecartGnf !== 0 && (!motif || motif.length < 5)) {
      throw new ValidationError('Un motif de cinq caracteres est requis lorsque la caisse presente un ecart');
    }
    const cloture = await tx.sessionCaisse.updateMany({
      where: { id: session.id, statut: StatutSessionCaisse.OUVERTE },
      data: {
        statut: StatutSessionCaisse.CLOTUREE,
        montantEspecesEncaisseGnf: especes,
        montantOrangeMoneyGnf: montantMode('ORANGE_MONEY'),
        montantMtnMomoGnf: montantMode('MTN_MOMO'),
        montantTheoriqueGnf,
        montantCompteGnf: dto.montantCompteGnf,
        ecartGnf,
        motifEcart: motif || null,
        nombreVentesPayees: nombreStatut(StatutVente.PAYEE),
        nombreVentesEnAttente: nombreStatut(StatutVente.EN_ATTENTE),
        nombreVentesAnnulees: nombreStatut(StatutVente.ANNULEE),
        clotureeLe: new Date(),
      },
    });
    if (cloture.count !== 1) throw new ConflictError('Cette session de caisse est deja cloturee');
  });

  const cloturee = await prisma.sessionCaisse.findUniqueOrThrow({
    where: { id: session.id },
    include: SESSION_INCLUDE,
  });
  // Lot B des parametres : un ecart, au titulaire, s'il l'a demande.
  await prevenirEcartCaisse(idStructure, {
    ecartGnf: cloturee.ecartGnf ?? 0, idCaissier: cloturee.utilisateur.id, clotureeLe: cloturee.clotureeLe ?? new Date(), chemin: '/pharmacien/caisse',
  });
  return (await versVuesSessions([cloturee]))[0]!;
}

export async function rapportCaisse(
  user: JwtPayload,
  periode: PeriodeFinances,
  date?: string,
): Promise<RapportCaisseView> {
  const idStructure = await officineDe(user.userId);
  const titulaire = await estTitulaire(user.userId);
  const { debut, fin } = bornes(periode, date);
  const filtreVentes: Prisma.VenteComptoirWhereInput = {
    idStructure,
    creeLe: { gte: debut, lt: fin },
    ...(!titulaire ? { idVendeur: user.userId } : {}),
  };
  const [ventesParStatutMode, ventesParUtilisateur, sessions, remboursements, parEquipe] = await Promise.all([
    prisma.venteComptoir.groupBy({
      by: ['statut', 'modePaiement'],
      where: filtreVentes,
      _sum: { montantNetGnf: true, montantPatientGnf: true },
      _count: true,
    }),
    titulaire
      ? prisma.venteComptoir.groupBy({
          by: ['idVendeur', 'statut'],
          where: filtreVentes,
          _sum: { montantNetGnf: true },
          _count: true,
        })
      : Promise.resolve([]),
    prisma.sessionCaisse.findMany({
      where: {
        idStructure,
        ouverteLe: { gte: debut, lt: fin },
        ...(!titulaire ? { idUtilisateur: user.userId } : {}),
      },
      include: SESSION_INCLUDE,
      orderBy: { ouverteLe: 'desc' },
    }),
    // Un remboursement compte le jour ou il est fait (EF-08-07).
    prisma.remboursementVente.groupBy({
      by: ['modePaiement'],
      where: { idStructure, creeLe: { gte: debut, lt: fin }, ...(!titulaire ? { idAuteur: user.userId } : {}) },
      _sum: { montantGnf: true },
    }),
    // Le chiffre de l'equipe de jour et de celle de nuit (2026-12-05).
    chiffreParEquipe(idStructure, debut, fin, titulaire ? undefined : user.userId),
  ]);
  const rendu = (mode?: string) => remboursements
    .filter((g) => !mode || g.modePaiement === mode)
    .reduce((total, g) => total + (g._sum.montantGnf ?? 0), 0);

  const payees = ventesParStatutMode.filter((groupe) => groupe.statut === StatutVente.PAYEE);
  const nombreVentesPayees = payees.reduce((total, groupe) => total + groupe._count, 0);
  const montantParUtilisateur = new Map<string, { chiffreAffairesGnf: number; nombreVentesPayees: number }>();
  for (const groupe of ventesParUtilisateur) {
    if (groupe.statut !== StatutVente.PAYEE) continue;
    const cumul = montantParUtilisateur.get(groupe.idVendeur) ?? { chiffreAffairesGnf: 0, nombreVentesPayees: 0 };
    cumul.chiffreAffairesGnf += groupe._sum.montantNetGnf ?? 0;
    cumul.nombreVentesPayees += groupe._count;
    montantParUtilisateur.set(groupe.idVendeur, cumul);
  }
  const utilisateurs = montantParUtilisateur.size > 0
    ? await prisma.utilisateur.findMany({
        where: { id: { in: [...montantParUtilisateur.keys()] } },
        select: { id: true, prenom: true, nom: true },
      })
    : [];

  return {
    periode,
    seulementMesVentes: !titulaire,
    dateDebut: debut.toISOString(),
    dateFin: new Date(fin.getTime() - 1).toISOString(),
    chiffreAffairesGnf: payees.reduce((total, groupe) => total + (groupe._sum.montantNetGnf ?? 0), 0) - rendu(),
    montantRembourseGnf: rendu(),
    nombreVentesPayees,
    nombreVentesEnAttente: ventesParStatutMode
      .filter((groupe) => groupe.statut === StatutVente.EN_ATTENTE)
      .reduce((total, groupe) => total + groupe._count, 0),
    nombreVentesAnnulees: ventesParStatutMode
      .filter((groupe) => groupe.statut === StatutVente.ANNULEE)
      .reduce((total, groupe) => total + groupe._count, 0),
    encaissementsParMode: payees.map((groupe) => ({
      modePaiement: groupe.modePaiement,
      montantGnf: (groupe._sum.montantPatientGnf ?? 0) - rendu(groupe.modePaiement),
      nombre: groupe._count,
    })),
    parUtilisateur: utilisateurs.map((utilisateur) => ({
      utilisateur,
      ...montantParUtilisateur.get(utilisateur.id)!,
    })),
    parEquipe,
    sessions: await versVuesSessions(sessions, !titulaire),
  };
}
