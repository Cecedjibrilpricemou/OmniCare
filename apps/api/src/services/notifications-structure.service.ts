// services/notifications-structure.service.ts — ce que la structure recoit
// par courriel (lot B des parametres, 2026-12-15).
//
// Le responsable (administrateur, titulaire, assureur) choisit, dans
// Parametres > Notifications :
//   - un message du public dans la boite (deja envoye avant : garde par defaut) ;
//   - une demande de rendez-vous (etablissements de soins) ;
//   - une caisse fermee avec un ecart (etablissements de soins, pharmacies) ;
//   - chaque matin, le stock bas et les peremptions proches (pharmacies).
//
// **Par courriel seulement**, jamais de SMS. **Jamais de contenu medical ni le
// nom d'un patient** : l'avis dit qu'il y a quelque chose a voir, le detail se
// lit dans l'espace de la structure. Les courriels partent a l'adresse de
// contact de la structure ; sans elle, a ses responsables (la regle de la
// boite). Un avis qui ne part pas ne bloque jamais le geste qui l'a cause.
import {
  EVENEMENTS_NOTIFICATION_STRUCTURE,
  type EvenementNotificationStructure,
  type NotificationsStructureDto,
  type NotificationsStructureView,
} from '@baobaoheath/shared-types';
import { env } from '../config/env';
import { Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estResponsable, membre, structureDuMembre } from './apparence.service';
import { estAdresseDeBoite } from './boite-email.service';
import { envoyerAvisStructure } from './email.service';
import { reglagesNotificationsDe } from './notifications-structure-lecture';
import { seuilsDe } from './seuils-stock-lecture';

/** Les etablissements qui recoivent des patients : demandes de rendez-vous et caisse. */
const TYPES_DE_SOIN: readonly string[] = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'];

/** Ce qu'une structure de ce type peut recevoir. */
export function evenementsPour(type: string): EvenementNotificationStructure[] {
  if (TYPES_DE_SOIN.includes(type)) return ['messagesPublic', 'demandesRendezVous', 'ecartsCaisse'];
  if (type === 'PHARMACIE') return ['messagesPublic', 'ecartsCaisse', 'resumeStock'];
  return ['messagesPublic'];
}

/** L'adresse du site des equipes, sans barre finale. */
function siteDesEquipes(): string {
  return (env.PRO_URL || env.FRONTEND_URL).replace(/\/+$/, '');
}

/**
 * Ou partent les avis : l'adresse de contact de la structure, sauf si c'est
 * celle de sa boite (l'avis y reviendrait comme un message) ; sinon, ses
 * responsables actifs.
 */
export async function destinatairesDe(idStructure: string): Promise<{ adresses: string[]; versContact: boolean }> {
  const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { email: true } });
  const contact = s?.email?.trim();
  if (contact && !estAdresseDeBoite(contact)) return { adresses: [contact], versContact: true };
  const candidats = await prisma.utilisateur.findMany({
    where: {
      estActif: true,
      supprimeLe: null,
      OR: [
        { role: { in: [Role.ADMIN_STRUCTURE, Role.ASSUREUR] }, idStructure },
        { role: Role.PHARMACIEN, pharmacienProfile: { idStructure } },
      ],
    },
    select: {
      email: true, role: true, idStructure: true,
      medecinProfile: { select: { idStructure: true } },
      ascProfile: { select: { idStructure: true } },
      pharmacienProfile: { select: { idStructure: true, roleOfficine: true, roleOfficineTemporaire: true, roleOfficineExpireLe: true } },
    },
  });
  const adresses = candidats
    .filter((u) => estResponsable(u as Parameters<typeof estResponsable>[0]))
    .map((u) => u.email?.trim())
    .filter((e): e is string => !!e);
  return { adresses: [...new Set(adresses)], versContact: false };
}

/** Le responsable et sa structure ; tout autre compte est refuse. */
async function structureDuResponsable(user: JwtPayload): Promise<{ id: string; type: string }> {
  const m = await membre(user.userId);
  const idStructure = structureDuMembre(m);
  if (!idStructure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  if (!estResponsable(m)) throw new ForbiddenError('Seul le responsable de la structure choisit ses notifications');
  const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { id: true, type: true } });
  if (!s) throw new NotFoundError('Structure introuvable');
  return s;
}

export async function lireNotifications(user: JwtPayload): Promise<NotificationsStructureView> {
  const s = await structureDuResponsable(user);
  const [valeurs, dest] = await Promise.all([reglagesNotificationsDe(s.id), destinatairesDe(s.id)]);
  return { evenements: evenementsPour(s.type), valeurs, destinataires: dest.adresses, versContact: dest.versContact };
}

export async function definirNotifications(user: JwtPayload, dto: NotificationsStructureDto): Promise<NotificationsStructureView> {
  const s = await structureDuResponsable(user);
  const permis = evenementsPour(s.type);
  const changes = Object.entries(dto).filter(([, v]) => v !== undefined) as [EvenementNotificationStructure, boolean][];
  for (const [cle, v] of changes) {
    if (!(EVENEMENTS_NOTIFICATION_STRUCTURE as readonly string[]).includes(cle) || typeof v !== 'boolean') {
      throw new ValidationError('Notification inconnue');
    }
    if (!permis.includes(cle)) throw new ValidationError("Cette notification ne concerne pas ce type de structure");
  }
  const avant = await reglagesNotificationsDe(s.id);
  const apres = { ...avant, ...Object.fromEntries(changes) };
  if (changes.every(([cle, v]) => avant[cle] === v)) return lireNotifications(user);

  await prisma.$transaction([
    prisma.notificationsStructure.upsert({
      where: { idStructure: s.id },
      create: { idStructure: s.id, ...apres, idModifiePar: user.userId },
      update: { ...apres, idModifiePar: user.userId },
    }),
    prisma.journalAudit.create({
      data: {
        action: 'NOTIFICATIONS_STRUCTURE_MODIFIEES', ressource: 'notifications_structure', idRessource: s.id, idUtilisateur: user.userId,
        metadonnees: { avant: { ...avant }, apres },
      },
    }),
  ]);
  return lireNotifications(user);
}

// ── Les avis ────────────────────────────────────────────────────────────

interface Avis {
  sujet: string;
  titre: string;
  lignes: string[];
  /** Le chemin dans le site des equipes (« /hopital/demandes »). */
  chemin: string;
  libelleLien: string;
}

/**
 * Previent la structure si son responsable l'a demande. Ne leve jamais : un
 * courriel qui ne part pas ne doit pas faire echouer une demande de
 * rendez-vous ni la fermeture d'une caisse.
 */
export async function prevenirStructure(idStructure: string, evenement: EvenementNotificationStructure, avis: Avis): Promise<number> {
  try {
    const reglages = await reglagesNotificationsDe(idStructure);
    if (!reglages[evenement]) return 0;
    const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { nom: true, type: true } });
    if (!s || !evenementsPour(s.type).includes(evenement)) return 0;
    const { adresses } = await destinatairesDe(idStructure);
    let envoyes = 0;
    for (const destinataire of adresses) {
      try {
        await envoyerAvisStructure({
          destinataire, nomStructure: s.nom, sujet: avis.sujet, titre: avis.titre, lignes: avis.lignes,
          lien: `${siteDesEquipes()}${avis.chemin}`, libelleLien: avis.libelleLien,
        });
        envoyes += 1;
      } catch (e) {
        logger.warn('[NOTIFICATIONS] avis non envoye', { idStructure, evenement, erreur: (e as Error).message });
      }
    }
    return envoyes;
  } catch (e) {
    logger.warn('[NOTIFICATIONS] avis impossible', { idStructure, evenement, erreur: (e as Error).message });
    return 0;
  }
}

/** « 15 000 GNF », espaces insecables comme a l'ecran. */
export function montantGnf(n: number): string {
  return `${Math.abs(n).toLocaleString('fr-FR').replace(/\s/g, ' ')} GNF`;
}

/** Une caisse fermee avec un ecart : le montant, le caissier, l'heure. Jamais le motif saisi. */
export async function prevenirEcartCaisse(idStructure: string, dto: { ecartGnf: number; idCaissier: string; clotureeLe: Date; chemin: string }): Promise<number> {
  if (dto.ecartGnf === 0) return 0;
  let caissier: { prenom: string; nom: string } | null = null;
  try {
    caissier = await prisma.utilisateur.findUnique({ where: { id: dto.idCaissier }, select: { prenom: true, nom: true } });
  } catch {
    caissier = null;
  }
  const qui = caissier ? `${caissier.prenom} ${caissier.nom}`.trim() : "un membre de l'équipe";
  const sens = dto.ecartGnf > 0 ? 'en trop' : 'en moins';
  const heure = dto.clotureeLe.toISOString().slice(11, 16);
  return prevenirStructure(idStructure, 'ecartsCaisse', {
    sujet: 'Écart de caisse',
    titre: 'Une caisse a été fermée avec un écart',
    lignes: [`Caisse de ${qui}, fermée à ${heure} (heure de Conakry).`, `Écart : ${montantGnf(dto.ecartGnf)} ${sens}.`, "Le motif donné par le caissier se lit dans l'historique des caisses."],
    chemin: dto.chemin,
    libelleLien: 'Voir les caisses',
  });
}

// ── Le resume du matin (pharmacies) ─────────────────────────────────────

/** L'heure ou part le resume du stock, heure de Conakry (UTC). */
export const HEURE_RESUME_STOCK = 7;

/**
 * Chaque matin, a partir de 7 h : le stock bas et les peremptions proches de
 * chaque pharmacie qui l'a demande. Appelee chaque heure ; une pharmacie ne
 * le recoit qu'une fois par jour, meme si plusieurs serveurs tournent : la
 * ligne est « prise » par une mise a jour conditionnelle avant l'envoi.
 * Rien a signaler : rien n'est envoye.
 */
export async function envoyerResumesStock(maintenant = new Date()): Promise<{ examinees: number; envoyes: number }> {
  if (maintenant.getUTCHours() < HEURE_RESUME_STOCK) return { examinees: 0, envoyes: 0 };
  const debutJour = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate()));
  const aFaire = await prisma.notificationsStructure.findMany({
    where: {
      resumeStock: true,
      OR: [{ resumeStockEnvoyeLe: null }, { resumeStockEnvoyeLe: { lt: debutJour } }],
      structure: { type: 'PHARMACIE', estActive: true, supprimeeLe: null },
    },
    select: { idStructure: true },
    take: 500,
  });
  let envoyes = 0;
  for (const { idStructure } of aFaire) {
    const prise = await prisma.notificationsStructure.updateMany({
      where: { idStructure, OR: [{ resumeStockEnvoyeLe: null }, { resumeStockEnvoyeLe: { lt: debutJour } }] },
      data: { resumeStockEnvoyeLe: maintenant },
    });
    if (prise.count !== 1) continue;
    const { delaiPeremptionJours } = await seuilsDe(idStructure);
    const limite = new Date(maintenant.getTime() + delaiPeremptionJours * 86_400_000);
    const [stockBas, perimes, proches] = await Promise.all([
      prisma.stock.count({ where: { idStructure, quantite: { lte: prisma.stock.fields.seuilAlerte } } }),
      prisma.lotStock.count({ where: { quantite: { gt: 0 }, datePeremption: { not: null, lte: maintenant }, stock: { idStructure } } }),
      prisma.lotStock.count({ where: { quantite: { gt: 0 }, datePeremption: { gt: maintenant, lte: limite }, stock: { idStructure } } }),
    ]);
    if (stockBas + perimes + proches === 0) continue;
    const lignes: string[] = [];
    if (stockBas > 0) lignes.push(`${stockBas} produit(s) au seuil d'alerte ou en dessous.`);
    if (perimes > 0) lignes.push(`${perimes} lot(s) périmé(s), à retirer des rayons.`);
    if (proches > 0) lignes.push(`${proches} lot(s) qui se périment dans moins de ${delaiPeremptionJours} jours.`);
    envoyes += await prevenirStructure(idStructure, 'resumeStock', {
      sujet: 'Le stock ce matin',
      titre: 'Le stock ce matin',
      lignes,
      chemin: perimes + proches > 0 ? '/pharmacien/peremptions' : '/pharmacien/stocks',
      libelleLien: 'Voir le stock',
    });
  }
  return { examinees: aFaire.length, envoyes };
}
