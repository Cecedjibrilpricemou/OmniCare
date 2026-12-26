/**
 * PH3 (2026-12-26) : la caisse de la pharmacie au-dela des ventes.
 *
 * - les especes entrees ou sorties hors des ventes (monnaie apportee,
 *   versement a la banque, petite depense), toujours avec un motif ; une
 *   sortie faite par un autre que le titulaire attend son accord ;
 * - le rapport Z d'une caisse cloturee, a imprimer ;
 * - le controle du soir du titulaire.
 */
import { Prisma, StatutSessionCaisse, StatutVente } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type {
  ControleSoirView,
  CreerMouvementCaisseDto,
  DeciderMouvementCaisseDto,
  MouvementCaisseView,
  RapportZView,
  VenteAnnuleeView,
} from '@baobaoheath/shared-types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import type { JwtPayload } from '../types/auth.types';
import { estTitulaire, officineDe } from './vente.service';
import { bornes, mouvementsParSession, SESSION_INCLUDE, versVuesSessions } from './caisse.service';
import { notifierSansBloquer } from './notification.service';

const PLAFOND_MONTANT_GNF = 2_000_000_000;
const PERSONNE = { select: { id: true, prenom: true, nom: true } } as const;
const MOUVEMENT_INCLUDE = { auteur: PERSONNE, decidePar: PERSONNE } satisfies Prisma.MouvementCaisseInclude;
type Mouvement = Prisma.MouvementCaisseGetPayload<{ include: typeof MOUVEMENT_INCLUDE }>;

function versMouvement(m: Mouvement): MouvementCaisseView {
  return {
    id: m.id,
    idSession: m.idSession,
    sens: m.sens,
    nature: m.nature,
    montantGnf: m.montantGnf,
    motif: m.motif,
    statut: m.statut,
    motifRefus: m.motifRefus,
    creeLe: m.creeLe.toISOString(),
    decideLe: m.decideLe?.toISOString() ?? null,
    auteur: m.auteur,
    decidePar: m.decidePar,
  };
}

const VENTE_ANNULEE_SELECT = {
  id: true, numero: true, montantNetGnf: true, motifAnnulation: true, annuleeLe: true,
  annuleePar: { select: { prenom: true, nom: true } },
} satisfies Prisma.VenteComptoirSelect;

function versVenteAnnulee(v: Prisma.VenteComptoirGetPayload<{ select: typeof VENTE_ANNULEE_SELECT }>): VenteAnnuleeView {
  return {
    id: v.id,
    numero: v.numero,
    montantNetGnf: v.montantNetGnf,
    motifAnnulation: v.motifAnnulation,
    annuleeLe: v.annuleeLe?.toISOString() ?? null,
    annuleePar: v.annuleePar,
  };
}

/** La session, si elle est de l'officine et que l'utilisateur peut la voir. */
async function sessionVisible(user: JwtPayload, idSession: string) {
  const idStructure = await officineDe(user.userId);
  const titulaire = await estTitulaire(user.userId);
  const session = await prisma.sessionCaisse.findFirst({
    where: { id: idSession, idStructure, ...(!titulaire ? { idUtilisateur: user.userId } : {}) },
    include: SESSION_INCLUDE,
  });
  if (!session) throw new ForbiddenError('Cette session ne vous appartient pas');
  return { idStructure, titulaire, session };
}

export async function mouvementsSession(user: JwtPayload, idSession: string): Promise<MouvementCaisseView[]> {
  const { session } = await sessionVisible(user, idSession);
  const liste = await prisma.mouvementCaisse.findMany({
    where: { idSession: session.id },
    include: MOUVEMENT_INCLUDE,
    orderBy: { creeLe: 'asc' },
  });
  return liste.map(versMouvement);
}

export async function ajouterMouvement(user: JwtPayload, idSession: string, dto: CreerMouvementCaisseDto): Promise<MouvementCaisseView> {
  if (!Number.isInteger(dto.montantGnf) || dto.montantGnf <= 0 || dto.montantGnf > PLAFOND_MONTANT_GNF) {
    throw new ValidationError('Le montant doit etre un entier positif');
  }
  const motif = dto.motif?.trim() ?? '';
  if (motif.length < 5) throw new ValidationError('Un motif de cinq caracteres est requis');
  if (dto.sens === 'ENTREE' && dto.nature !== 'APPORT_MONNAIE' && dto.nature !== 'AUTRE') {
    throw new ValidationError('Une entree est un apport de monnaie ou un autre motif');
  }
  if (dto.sens === 'SORTIE' && dto.nature === 'APPORT_MONNAIE') {
    throw new ValidationError('Un apport de monnaie est une entree');
  }
  const { idStructure, titulaire, session } = await sessionVisible(user, idSession);
  if (session.statut !== StatutSessionCaisse.OUVERTE) throw new ConflictError('Cette session de caisse est deja cloturee');

  const enAttente = dto.sens === 'SORTIE' && !titulaire;
  const cree = await prisma.$transaction(async (tx) => {
    const verrou = await tx.sessionCaisse.updateMany({
      where: { id: session.id, statut: StatutSessionCaisse.OUVERTE },
      data: { version: { increment: 1 } },
    });
    if (verrou.count !== 1) throw new ConflictError('Cette session de caisse est deja cloturee');
    if (dto.sens === 'SORTIE') {
      // On ne sort pas plus d'especes que la caisse n'en contient, en comptant
      // aussi les sorties qui attendent encore l'accord du titulaire.
      const especes = await tx.venteComptoir.aggregate({
        where: { idSessionCaisse: session.id, statut: StatutVente.PAYEE, modePaiement: 'ESPECES' },
        _sum: { montantPatientGnf: true },
      });
      const rendus = await tx.remboursementVente.aggregate({
        where: { idSessionCaisse: session.id, modePaiement: 'ESPECES' },
        _sum: { montantGnf: true },
      });
      const attente = await tx.mouvementCaisse.aggregate({
        where: { idSession: session.id, sens: 'SORTIE', statut: 'EN_ATTENTE' },
        _sum: { montantGnf: true },
      });
      const mvt = (await mouvementsParSession([session.id], tx)).get(session.id) ?? { entrees: 0, sorties: 0, enAttente: 0 };
      const disponible = session.montantOuvertureGnf + (especes._sum.montantPatientGnf ?? 0) - (rendus._sum.montantGnf ?? 0)
        + mvt.entrees - mvt.sorties - (attente._sum.montantGnf ?? 0);
      if (dto.montantGnf > disponible) throw new ValidationError("La caisse ne contient pas assez d'especes pour cette sortie");
    }
    return tx.mouvementCaisse.create({
      data: {
        sens: dto.sens,
        nature: dto.nature,
        montantGnf: dto.montantGnf,
        motif,
        statut: enAttente ? 'EN_ATTENTE' : 'VALIDE',
        ...(!enAttente && dto.sens === 'SORTIE' ? { idDecidePar: user.userId, decideLe: new Date() } : {}),
        idSession: session.id,
        idStructure,
        idAuteur: user.userId,
      },
      include: MOUVEMENT_INCLUDE,
    });
  });

  if (enAttente) {
    const titulaires = await prisma.pharmacienProfile.findMany({
      where: { idStructure, roleOfficine: 'TITULAIRE' },
      select: { idUtilisateur: true },
    });
    for (const t of titulaires) {
      await notifierSansBloquer({
        idUtilisateur: t.idUtilisateur,
        type: 'SORTIE_CAISSE',
        titre: "Une sortie d'especes attend votre accord",
        contenu: `${cree.auteur.prenom} ${cree.auteur.nom} : ${cree.montantGnf.toLocaleString('fr-FR')} GNF, ${motif}.`,
        lienAction: '/pharmacien/controle-caisse',
        metadonnees: { idMouvement: cree.id, idSession: session.id },
      });
    }
  }
  return versMouvement(cree);
}

export async function deciderMouvement(user: JwtPayload, idMouvement: string, dto: DeciderMouvementCaisseDto): Promise<MouvementCaisseView> {
  const idStructure = await officineDe(user.userId);
  if (!(await estTitulaire(user.userId))) throw new ForbiddenError('Seul le titulaire decide des sorties de caisse');
  const motifRefus = dto.motifRefus?.trim();
  if (!dto.accepter && (!motifRefus || motifRefus.length < 5)) {
    throw new ValidationError('Un motif de cinq caracteres est requis pour refuser');
  }
  const mouvement = await prisma.mouvementCaisse.findFirst({
    where: { id: idMouvement, idStructure },
    select: { id: true, statut: true, idAuteur: true, montantGnf: true, session: { select: { statut: true } } },
  });
  if (!mouvement) throw new NotFoundError('Mouvement de caisse introuvable');
  if (mouvement.statut !== 'EN_ATTENTE') throw new ConflictError('Cette sortie a deja ete decidee');
  if (mouvement.session.statut !== StatutSessionCaisse.OUVERTE) throw new ConflictError('Cette session de caisse est deja cloturee');

  const maj = await prisma.mouvementCaisse.updateMany({
    where: { id: mouvement.id, statut: 'EN_ATTENTE' },
    data: {
      statut: dto.accepter ? 'VALIDE' : 'REFUSE',
      motifRefus: dto.accepter ? null : motifRefus,
      idDecidePar: user.userId,
      decideLe: new Date(),
    },
  });
  if (maj.count !== 1) throw new ConflictError('Cette sortie a deja ete decidee');
  const decide = await prisma.mouvementCaisse.findUniqueOrThrow({ where: { id: mouvement.id }, include: MOUVEMENT_INCLUDE });

  await notifierSansBloquer({
    idUtilisateur: mouvement.idAuteur,
    type: 'SORTIE_CAISSE',
    titre: dto.accepter ? "Sortie d'especes acceptee" : "Sortie d'especes refusee",
    contenu: dto.accepter
      ? `${mouvement.montantGnf.toLocaleString('fr-FR')} GNF peuvent sortir de la caisse.`
      : `${mouvement.montantGnf.toLocaleString('fr-FR')} GNF : ${motifRefus}.`,
    lienAction: '/pharmacien/caisse',
    metadonnees: { idMouvement: mouvement.id },
  });
  return versMouvement(decide);
}

export async function rapportZ(user: JwtPayload, idSession: string, maintenant = new Date()): Promise<RapportZView> {
  const { idStructure, session } = await sessionVisible(user, idSession);
  if (session.statut !== StatutSessionCaisse.CLOTUREE) {
    throw new ConflictError('Le rapport Z se tire une fois la caisse cloturee');
  }
  const [structure, groupes, remboursements, mouvements, annulees] = await Promise.all([
    prisma.structureSante.findUnique({ where: { id: idStructure }, select: { nom: true } }),
    prisma.venteComptoir.groupBy({
      by: ['modePaiement'],
      where: { idSessionCaisse: session.id, statut: StatutVente.PAYEE },
      _sum: { montantNetGnf: true, montantPatientGnf: true, montantAssureGnf: true },
      _count: true,
    }),
    prisma.remboursementVente.groupBy({
      by: ['modePaiement'],
      where: { idSessionCaisse: session.id },
      _sum: { montantGnf: true },
    }),
    prisma.mouvementCaisse.findMany({ where: { idSession: session.id }, include: MOUVEMENT_INCLUDE, orderBy: { creeLe: 'asc' } }),
    prisma.venteComptoir.findMany({
      where: { idSessionCaisse: session.id, statut: StatutVente.ANNULEE },
      select: VENTE_ANNULEE_SELECT,
      orderBy: { creeLe: 'asc' },
    }),
  ]);
  const rendu = (mode?: string) => remboursements
    .filter((g) => !mode || g.modePaiement === mode)
    .reduce((total, g) => total + (g._sum.montantGnf ?? 0), 0);
  return {
    nomStructure: structure?.nom ?? '',
    session: (await versVuesSessions([session]))[0]!,
    chiffreAffairesGnf: groupes.reduce((t, g) => t + (g._sum.montantNetGnf ?? 0), 0) - rendu(),
    partAssureurGnf: groupes.reduce((t, g) => t + (g._sum.montantAssureGnf ?? 0), 0),
    encaissementsParMode: groupes.map((g) => ({
      modePaiement: g.modePaiement,
      montantGnf: (g._sum.montantPatientGnf ?? 0) - rendu(g.modePaiement),
      nombre: g._count,
    })),
    montantRembourseGnf: rendu(),
    mouvements: mouvements.map(versMouvement),
    ventesAnnulees: annulees.map(versVenteAnnulee),
    edite: maintenant.toISOString(),
  };
}

export async function controleSoir(user: JwtPayload, date?: string): Promise<ControleSoirView> {
  const idStructure = await officineDe(user.userId);
  if (!(await estTitulaire(user.userId))) throw new ForbiddenError('Le controle du soir est reserve au titulaire');
  const { debut, fin } = bornes('JOUR', date);
  const [ouvertes, ecarts, annulees, sorties, enAttente, rembourses] = await Promise.all([
    prisma.sessionCaisse.findMany({
      where: { idStructure, statut: StatutSessionCaisse.OUVERTE },
      include: SESSION_INCLUDE,
      orderBy: { ouverteLe: 'asc' },
    }),
    prisma.sessionCaisse.findMany({
      where: { idStructure, statut: StatutSessionCaisse.CLOTUREE, clotureeLe: { gte: debut, lt: fin }, NOT: { ecartGnf: 0 } },
      include: SESSION_INCLUDE,
      orderBy: { clotureeLe: 'asc' },
    }),
    prisma.venteComptoir.findMany({
      where: { idStructure, statut: StatutVente.ANNULEE, annuleeLe: { gte: debut, lt: fin } },
      select: VENTE_ANNULEE_SELECT,
      orderBy: { annuleeLe: 'asc' },
    }),
    prisma.mouvementCaisse.findMany({
      where: { idStructure, statut: 'EN_ATTENTE' },
      include: MOUVEMENT_INCLUDE,
      orderBy: { creeLe: 'asc' },
    }),
    prisma.venteComptoir.count({ where: { idStructure, statut: StatutVente.EN_ATTENTE, creeLe: { gte: debut, lt: fin } } }),
    prisma.remboursementVente.aggregate({
      where: { idStructure, creeLe: { gte: debut, lt: fin } },
      _sum: { montantGnf: true },
      _count: true,
    }),
  ]);
  return {
    date: debut.toISOString().slice(0, 10),
    caissesOuvertes: await versVuesSessions(ouvertes),
    caissesAvecEcart: await versVuesSessions(ecarts.filter((s) => s.ecartGnf !== null)),
    ventesAnnulees: annulees.map(versVenteAnnulee),
    sortiesEnAttente: sorties.map(versMouvement),
    ventesEnAttente: enAttente,
    remboursements: { nombre: rembourses._count, montantGnf: rembourses._sum.montantGnf ?? 0 },
  };
}
