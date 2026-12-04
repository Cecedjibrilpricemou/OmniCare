// L'argent des cliniques, lot 6b : le plan des lits, pour le personnel
// (2026-12-04).
//
// **Qui voit quoi.** L'accueil, les infirmiers, les medecins, les sages-femmes
// et l'administrateur voient les chambres ouvertes de leur etablissement, et
// l'etat de chaque lit. **Seuls l'administrateur et l'accueil voient le prix**
// d'une nuit : les soignants ne voient aucun montant (decision du 2026-12-02).
//
// **Qui change quoi.** Le menage est l'affaire de l'accueil et des infirmiers
// (et de l'administrateur) : un lit passe « a nettoyer », puis « libre ». Un
// lit hors service ne se touche pas ici : c'est l'administrateur qui le remet
// en service, sur sa page, apres reparation. Le medecin regarde.
import type { ChangerEtatLitDto, ChambrePlanView, PlanLitsView } from '@baobaoheath/shared-types';
import { Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import type { JwtPayload } from '../types/auth.types';
import { aLaPermission, mesPermissions } from './metiers.service';

/** Ceux qui voient le plan. */
export const ROLES_PLAN: readonly Role[] = [Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL, Role.INFIRMIER, Role.MEDECIN, Role.SAGE_FEMME];
/** Ceux qui font le menage. */
export const ROLES_MENAGE: readonly Role[] = [Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL, Role.INFIRMIER];
/** Ceux qui voient le prix d'une nuit. */
const ROLES_PRIX: readonly Role[] = [Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL];

async function etablissementDe(user: JwtPayload): Promise<string> {
  if (!ROLES_PLAN.includes(user.role as Role)) throw new ForbiddenError('Le plan des lits est reserve au personnel de l etablissement');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
  return u.idStructure;
}

/**
 * Le perimetre de son metier (lot M-b, 2026-12-05) : les chambres de ces
 * services seulement. Sans perimetre, toute la structure.
 */
async function filtrePerimetre(user: JwtPayload): Promise<{ idService?: { in: string[] } }> {
  const { idServices } = await mesPermissions(user.userId);
  return idServices && idServices.length > 0 ? { idService: { in: idServices } } : {};
}

export async function planDesLits(user: JwtPayload): Promise<PlanLitsView> {
  const idStructure = await etablissementDe(user);
  const voitPrix = ROLES_PRIX.includes(user.role as Role);
  const chambres = await prisma.chambre.findMany({
    where: { idStructure, actif: true, ...(await filtrePerimetre(user)) },
    select: {
      id: true, numero: true, genre: true,
      service: { select: { id: true, nom: true } },
      categorie: { select: { nom: true, prixNuitGnf: true } },
      lits: {
        where: { actif: true },
        select: {
          id: true, lettre: true, etat: true, motifHorsService: true, etatModifieLe: true,
          // Lot 7 : le patient installe ; son nom, jamais son motif.
          mouvements: { where: { fin: null }, select: { debut: true, sejour: { select: { id: true, patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } } } } } },
        },
        orderBy: { lettre: 'asc' },
      },
    },
    orderBy: { numero: 'asc' },
  });

  const compteurs = { total: 0, LIBRE: 0, A_NETTOYER: 0, HORS_SERVICE: 0, OCCUPE: 0 };
  const services = new Map<string, PlanLitsView['services'][number]>();
  for (const c of chambres) {
    const cle = c.service?.id ?? '';
    if (!services.has(cle)) services.set(cle, { id: c.service?.id ?? null, nom: c.service?.nom ?? null, chambres: [] });
    const vue: ChambrePlanView = {
      id: c.id, numero: c.numero, genre: c.genre, categorie: c.categorie.nom,
      prixNuitGnf: voitPrix ? c.categorie.prixNuitGnf : null,
      lits: c.lits.map((l) => {
        compteurs.total += 1;
        const m = l.mouvements[0];
        // Un lit occupe compte comme occupe, pas comme libre.
        if (m) compteurs.OCCUPE += 1; else compteurs[l.etat] += 1;
        return {
          id: l.id, code: `${c.numero}-${l.lettre}`, etat: l.etat, motifHorsService: l.motifHorsService, depuis: l.etatModifieLe.toISOString(),
          occupant: m ? { idSejour: m.sejour.id, patient: `${m.sejour.patient.utilisateur.prenom} ${m.sejour.patient.utilisateur.nom}`, depuis: m.debut.toISOString() } : null,
        };
      }),
    };
    services.get(cle)!.chambres.push(vue);
  }

  return {
    // Les services par nom ; les chambres sans service a la fin.
    services: [...services.values()].sort((a, b) => (a.nom === null ? 1 : b.nom === null ? -1 : a.nom.localeCompare(b.nom, 'fr'))),
    compteurs,
    // Un metier peut retirer le menage (2026-12-04).
    peutChangerEtat: ROLES_MENAGE.includes(user.role as Role) && await aLaPermission(user.userId, user.role, 'LITS_MENAGE'),
    voitPrix,
  };
}

/** Le menage : « a nettoyer » apres une sortie, « libre » une fois propre. */
export async function changerEtatLit(user: JwtPayload, idLit: string, dto: ChangerEtatLitDto): Promise<PlanLitsView> {
  const idStructure = await etablissementDe(user);
  if (!ROLES_MENAGE.includes(user.role as Role)) throw new ForbiddenError('Le medecin voit le plan des lits ; l accueil et les infirmiers en changent l etat');
  if (dto.etat !== 'LIBRE' && dto.etat !== 'A_NETTOYER') throw new ValidationError('Un lit passe a nettoyer, ou libre');
  const lit = await prisma.lit.findFirst({
    where: { id: idLit, actif: true, chambre: { idStructure, actif: true, ...(await filtrePerimetre(user)) } },
    select: { id: true, etat: true, mouvements: { where: { fin: null }, select: { id: true } } },
  });
  if (!lit) throw new NotFoundError('Lit introuvable dans votre etablissement');
  if (lit.mouvements.length) throw new ConflictError('Ce lit est occupe : il se libere a la sortie du patient');
  if (lit.etat === 'HORS_SERVICE') throw new ConflictError('Ce lit est hors service : l administrateur le remet en service apres reparation');
  if (lit.etat !== dto.etat) {
    // Le verrou : le lit n'a pas ete mis hors service entre-temps.
    const maj = await prisma.lit.updateMany({
      where: { id: idLit, etat: lit.etat },
      data: { etat: dto.etat, etatModifieLe: new Date(), idEtatModifiePar: user.userId },
    });
    if (maj.count !== 1) throw new ConflictError('L etat de ce lit vient de changer : rechargez le plan');
    logger.info('[LITS] etat change', { idLit, etat: dto.etat, parQui: user.userId });
  }
  return planDesLits(user);
}
