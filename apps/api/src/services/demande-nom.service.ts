// src/services/demande-nom.service.ts
//
// Le changement de nom d'une structure (2026-12-31).
//
// Le nom porte l'agrement et s'imprime sur les ordonnances et les factures :
// la structure ne le change pas elle-meme.
//   - Son responsable le **demande**, avec un objectif (phase de test, erreur,
//     changement officiel, autre) et une explication. Une seule demande en
//     attente a la fois.
//   - Le super admin voit **toutes** les demandes, lit l'objectif et
//     l'explication, puis valide (en corrigeant au besoin le nom) ou refuse
//     avec une raison, que la structure lira.
//   - Il peut aussi **renommer directement** : par exemple remplacer les vrais
//     noms par des noms fictifs pendant les tests. Ce renommage est garde
//     parmi les demandes (`DIRECTE`).
// Chaque changement passe par le journal d'audit, avec l'ancien et le nouveau
// nom ; chacun est prevenu dans l'application et par e-mail (jamais de SMS).
import type {
  AccepterDemandeNomDto,
  CreerDemandeNomDto,
  DemandeNomView,
  ObjectifChangementNom,
  RenommerStructureDto,
  StatutDemandeNom,
} from '@baobaoheath/shared-types';

import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estResponsable, membre, structureDuMembre } from './apparence.service';
import { envoyerCourrielChangementNom } from './email.service';
import { langueDe } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';

const SELECTION = {
  id: true, ancienNom: true, nomDemande: true, nomRetenu: true, objectif: true, explication: true,
  statut: true, motifRefus: true, creeLe: true, traiteeLe: true,
} as const;

type Ligne = {
  id: string; ancienNom: string; nomDemande: string; nomRetenu: string | null;
  objectif: ObjectifChangementNom; explication: string; statut: StatutDemandeNom;
  motifRefus: string | null; creeLe: Date; traiteeLe: Date | null;
};

function versVue(d: Ligne): DemandeNomView {
  return {
    id: d.id, ancienNom: d.ancienNom, nomDemande: d.nomDemande, nomRetenu: d.nomRetenu,
    objectif: d.objectif, explication: d.explication, statut: d.statut, motifRefus: d.motifRefus,
    creeLe: d.creeLe.toISOString(), traiteeLe: d.traiteeLe?.toISOString() ?? null,
  };
}

/** Un nom propre : sans espaces en trop. */
const nettoyer = (v: string) => v.trim().replace(/\s+/g, ' ');
/** Le meme nom, a la casse et aux espaces pres. */
const memeNom = (a: string, b: string) => nettoyer(a).toLocaleLowerCase('fr') === nettoyer(b).toLocaleLowerCase('fr');

/** La structure du responsable connecte ; tout autre compte est refuse. */
async function structureDuResponsable(user: JwtPayload): Promise<string> {
  const m = await membre(user.userId);
  const idStructure = structureDuMembre(m);
  if (!idStructure) throw new NotFoundError("Ce compte n'est rattache a aucune structure.");
  if (!estResponsable(m)) throw new ForbiddenError('Seul le responsable de la structure demande un changement de nom.');
  return idStructure;
}

async function structureModifiable(id: string): Promise<{ id: string; nom: string }> {
  const s = await prisma.structureSante.findUnique({ where: { id }, select: { id: true, nom: true, supprimeeLe: true } });
  if (!s) throw new NotFoundError('Structure introuvable');
  if (s.supprimeeLe) throw new ValidationError('Cette structure a été supprimée : elle ne se renomme plus');
  return s;
}

// ── Les annonces : en arriere-plan, une notification et un e-mail ──

type Destinataire = { id: string; email: string | null; prenom: string; nom: string; langue: string | null };
const CHAMPS_DESTINATAIRE = { id: true, email: true, prenom: true, nom: true, langue: true } as const;

let derniereAnnonce: Promise<void> = Promise.resolve();
/** Pour les tests : la derniere annonce partie en arriere-plan. */
export const annoncesEnCours = () => derniereAnnonce;

function annoncer(
  destinataires: Destinataire[],
  evenement: 'DEMANDEE' | 'ACCEPTEE' | 'REFUSEE',
  d: { id: string; ancienNom: string; nouveauNom: string; motif?: string | null },
): void {
  derniereAnnonce = (async () => {
    for (const u of destinataires) {
      const en = langueDe(u) === 'en';
      await notifierSansBloquer(evenement === 'DEMANDEE'
        ? {
          idUtilisateur: u.id,
          type: 'DEMANDE_NOM',
          titre: en ? 'Name change request' : 'Demande de changement de nom',
          contenu: en ? `${d.ancienNom} asks to be renamed « ${d.nouveauNom} ».` : `${d.ancienNom} demande à s’appeler « ${d.nouveauNom} ».`,
          lienAction: '/admin/demandes-nom',
          metadonnees: { idDemandeNom: d.id },
        }
        : {
          idUtilisateur: u.id,
          type: 'DEMANDE_NOM_TRAITEE',
          titre: evenement === 'ACCEPTEE'
            ? (en ? 'Name change accepted' : 'Changement de nom accepté')
            : (en ? 'Name change declined' : 'Changement de nom refusé'),
          contenu: evenement === 'ACCEPTEE'
            ? (en ? `Your facility is now called « ${d.nouveauNom} ».` : `Votre structure s’appelle désormais « ${d.nouveauNom} ».`)
            : (en ? `Reason: ${d.motif ?? ''}` : `Raison : ${d.motif ?? ''}`),
          metadonnees: { idDemandeNom: d.id },
        });
      if (!u.email) continue;
      try {
        await envoyerCourrielChangementNom({
          destinataire: u.email, prenomNom: `${u.prenom} ${u.nom}`, evenement,
          ancienNom: d.ancienNom, nouveauNom: d.nouveauNom, motif: d.motif ?? null, langue: langueDe(u),
        });
      } catch (e) {
        logger.error('[NOM STRUCTURE] e-mail non envoye', { idUtilisateur: u.id, evenement, erreur: (e as Error).message });
      }
    }
  })();
}

// ── La structure ──

/** Sa derniere demande (hors renommages directs du super admin), ou rien. */
export async function maDemandeNom(user: JwtPayload): Promise<DemandeNomView | null> {
  const idStructure = await structureDuResponsable(user);
  const d = await prisma.demandeChangementNom.findFirst({
    where: { idStructure, statut: { not: 'DIRECTE' } },
    orderBy: { creeLe: 'desc' },
    select: SELECTION,
  });
  return d ? versVue(d as Ligne) : null;
}

export async function demanderChangementNom(user: JwtPayload, dto: CreerDemandeNomDto): Promise<DemandeNomView> {
  const idStructure = await structureDuResponsable(user);
  const structure = await structureModifiable(idStructure);
  const nomDemande = nettoyer(dto.nomDemande);
  if (memeNom(nomDemande, structure.nom)) throw new ValidationError('C’est déjà le nom de votre structure');

  const enAttente = await prisma.demandeChangementNom.findFirst({ where: { idStructure, statut: 'EN_ATTENTE' }, select: { id: true } });
  if (enAttente) throw new ConflictError('Une demande de changement de nom attend déjà la réponse de la plateforme');

  const cree = await prisma.$transaction(async (tx) => {
    const d = await tx.demandeChangementNom.create({
      data: {
        idStructure, idDemandeur: user.userId, ancienNom: structure.nom, nomDemande,
        objectif: dto.objectif, explication: dto.explication.trim(),
      },
      select: SELECTION,
    });
    await tx.journalAudit.create({
      data: {
        action: 'DEMANDE_CHANGEMENT_NOM', ressource: 'structures', idRessource: idStructure, idUtilisateur: user.userId,
        metadonnees: { idDemande: d.id, ancienNom: structure.nom, nomDemande, objectif: dto.objectif },
      },
    });
    return d;
  });

  const admins = await prisma.utilisateur.findMany({ where: { role: 'SUPER_ADMIN', estActif: true, supprimeLe: null }, select: CHAMPS_DESTINATAIRE });
  annoncer(admins, 'DEMANDEE', { id: cree.id, ancienNom: structure.nom, nouveauNom: nomDemande });
  logger.info('[NOM STRUCTURE] demande', { idStructure, idDemande: cree.id });
  return versVue(cree as Ligne);
}

// ── Le super admin ──

export async function listerDemandesNom(statut: StatutDemandeNom | undefined): Promise<DemandeNomView[]> {
  const lignes = await prisma.demandeChangementNom.findMany({
    where: statut ? { statut } : {},
    // Les demandes en attente, la plus ancienne d'abord ; le reste, la plus recente d'abord.
    orderBy: { creeLe: statut === 'EN_ATTENTE' ? 'asc' : 'desc' },
    take: 300,
    select: {
      ...SELECTION,
      structure: { select: { id: true, nom: true, type: true } },
      demandeur: { select: { prenom: true, nom: true } },
      traitePar: { select: { prenom: true, nom: true } },
    },
  });
  return lignes.map(({ structure, demandeur, traitePar, ...d }) => ({
    ...versVue(d as Ligne),
    structure: { id: structure.id, nom: structure.nom, type: String(structure.type) },
    demandeur,
    traitePar: traitePar ?? null,
  }));
}

export async function compterDemandesNomEnAttente(): Promise<number> {
  return prisma.demandeChangementNom.count({ where: { statut: 'EN_ATTENTE' } });
}

/** La demande a traiter : elle doit attendre encore. */
async function demandeEnAttente(id: string) {
  const d = await prisma.demandeChangementNom.findUnique({
    where: { id },
    select: { ...SELECTION, idStructure: true, idDemandeur: true },
  });
  if (!d) throw new NotFoundError('Demande introuvable');
  if (d.statut !== 'EN_ATTENTE') throw new ConflictError('Cette demande a déjà été traitée');
  return d;
}

/** Le changement lui-meme, dans la transaction de la decision. */
async function changerNom(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  auteur: string,
  s: { id: string; nom: string },
  nouveau: string,
  trace: { idDemande: string; objectif: ObjectifChangementNom; explication: string; direct: boolean },
): Promise<void> {
  await tx.structureSante.update({ where: { id: s.id }, data: { nom: nouveau } });
  await tx.journalAudit.create({
    data: {
      action: 'STRUCTURE_RENOMMEE', ressource: 'structures', idRessource: s.id, idUtilisateur: auteur,
      metadonnees: { avant: s.nom, apres: nouveau, ...trace },
    },
  });
}

async function responsableAPrevenir(idDemandeur: string): Promise<Destinataire[]> {
  const u = await prisma.utilisateur.findUnique({ where: { id: idDemandeur }, select: CHAMPS_DESTINATAIRE });
  return u ? [u] : [];
}

export async function accepterDemandeNom(admin: JwtPayload, id: string, dto: AccepterDemandeNomDto): Promise<DemandeNomView> {
  const d = await demandeEnAttente(id);
  const structure = await structureModifiable(d.idStructure);
  const nomRetenu = nettoyer(dto.nomRetenu ?? d.nomDemande);
  const maintenant = new Date();

  await prisma.$transaction(async (tx) => {
    // Deux super admins en meme temps : un seul passe.
    const prise = await tx.demandeChangementNom.updateMany({
      where: { id, statut: 'EN_ATTENTE' },
      data: { statut: 'ACCEPTEE', nomRetenu, idTraitePar: admin.userId, traiteeLe: maintenant },
    });
    if (prise.count !== 1) throw new ConflictError('Cette demande a déjà été traitée');
    await changerNom(tx, admin.userId, structure, nomRetenu, { idDemande: id, objectif: d.objectif as ObjectifChangementNom, explication: d.explication, direct: false });
  });

  annoncer(await responsableAPrevenir(d.idDemandeur), 'ACCEPTEE', { id, ancienNom: structure.nom, nouveauNom: nomRetenu });
  logger.info('[NOM STRUCTURE] acceptee', { idDemande: id, idStructure: structure.id });
  return versVue({ ...(d as Ligne), statut: 'ACCEPTEE', nomRetenu, traiteeLe: maintenant });
}

export async function refuserDemandeNom(admin: JwtPayload, id: string, motif: string): Promise<DemandeNomView> {
  const d = await demandeEnAttente(id);
  const raison = motif.trim();
  const maintenant = new Date();

  await prisma.$transaction(async (tx) => {
    const prise = await tx.demandeChangementNom.updateMany({
      where: { id, statut: 'EN_ATTENTE' },
      data: { statut: 'REFUSEE', motifRefus: raison, idTraitePar: admin.userId, traiteeLe: maintenant },
    });
    if (prise.count !== 1) throw new ConflictError('Cette demande a déjà été traitée');
    await tx.journalAudit.create({
      data: {
        action: 'CHANGEMENT_NOM_REFUSE', ressource: 'structures', idRessource: d.idStructure, idUtilisateur: admin.userId,
        metadonnees: { idDemande: id, nomDemande: d.nomDemande, motif: raison },
      },
    });
  });

  annoncer(await responsableAPrevenir(d.idDemandeur), 'REFUSEE', { id, ancienNom: d.ancienNom, nouveauNom: d.nomDemande, motif: raison });
  logger.info('[NOM STRUCTURE] refusee', { idDemande: id });
  return versVue({ ...(d as Ligne), statut: 'REFUSEE', motifRefus: raison, traiteeLe: maintenant });
}

/** Le super admin renomme lui-meme : garde parmi les demandes, en `DIRECTE`. */
export async function renommerStructure(admin: JwtPayload, idStructure: string, dto: RenommerStructureDto): Promise<DemandeNomView> {
  const structure = await structureModifiable(idStructure);
  const nom = nettoyer(dto.nom);
  if (nom === structure.nom) throw new ValidationError('C’est déjà le nom de cette structure');
  const maintenant = new Date();

  const cree = await prisma.$transaction(async (tx) => {
    const d = await tx.demandeChangementNom.create({
      data: {
        idStructure, idDemandeur: admin.userId, idTraitePar: admin.userId, ancienNom: structure.nom,
        nomDemande: nom, nomRetenu: nom, objectif: dto.objectif, explication: dto.explication.trim(),
        statut: 'DIRECTE', traiteeLe: maintenant,
      },
      select: SELECTION,
    });
    await changerNom(tx, admin.userId, structure, nom, { idDemande: d.id, objectif: dto.objectif, explication: dto.explication.trim(), direct: true });
    return d;
  });
  logger.info('[NOM STRUCTURE] renommage direct', { idStructure });
  return versVue(cree as Ligne);
}
