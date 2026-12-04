// L'argent des cliniques, lot 6a : les chambres et les lits (2026-12-04).
//
// **L'administrateur cree ses propres categories de chambre** (decision du
// 2026-12-04) : les noms qu'il veut (« VIP », « Salle commune »,
// « Climatisee »...), un prix par nuit, une description facultative. Puis ses
// chambres - un numero libre, un service, une categorie, hommes, femmes ou
// mixte - et leurs lits, nommes A, B, C : « 101-A ».
//
// **Rien ne se supprime.** Une categorie, une chambre ou un lit se desactive :
// les sejours passes (lot 7) doivent rester lisibles. Le nom et le prix seront
// figes sur chaque sejour : les changer ici ne touche pas au passe.
import type {
  CategorieChambreView,
  ChambreView,
  CreerCategorieChambreDto,
  CreerChambreDto,
  GenreChambre,
  LitView,
  ModifierCategorieChambreDto,
  ModifierChambreDto,
  ModifierLitDto,
} from '@baobaoheath/shared-types';
import { Prisma } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { TYPES_AVEC_SERVICES } from './services-hospitaliers.service';
import { structureGeree } from './gestion-deleguee';

export const NOM_CATEGORIE_MAX = 60;
export const DESCRIPTION_MAX = 300;
export const NUMERO_CHAMBRE_MAX = 20;
export const LITS_MAX = 26;
export const PRIX_NUIT_MAX_GNF = 100_000_000;
const LETTRES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GENRES: readonly GenreChambre[] = ['MIXTE', 'HOMMES', 'FEMMES'];

/** Espaces resserres. */
const net = (v: string) => v.replace(/\s+/g, ' ').trim();
/** La cle d'unicite : « vip » et « VIP » sont la meme categorie, « 101 » et « 101 » le meme numero. */
export const cle = (v: string) => net(v).toLocaleLowerCase('fr');

/**
 * L'etablissement gere par l'appelant, s'il a des services (et donc des
 * chambres) : son administrateur, ou un metier qui a recu la delegation
 * « gerer les chambres » (lot M-b, 2026-12-05).
 */
async function etablissementDe(adminId: string): Promise<string> {
  const { idStructure, type } = await structureGeree(adminId, 'GESTION_CHAMBRES');
  if (!TYPES_AVEC_SERVICES.includes(type)) throw new ForbiddenError("Ce type de structure n'a pas de chambres");
  return idStructure;
}

function doublon(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

function prixValide(prix: unknown): number {
  if (typeof prix !== 'number' || !Number.isInteger(prix) || prix < 0 || prix > PRIX_NUIT_MAX_GNF) {
    throw new ValidationError('Le prix de la nuit est un nombre entier de francs, positif');
  }
  return prix;
}

function nomCategorie(nom: string): string {
  const n = net(nom ?? '');
  if (n.length < 2) throw new ValidationError('Donnez un nom a la categorie (deux lettres au moins)');
  if (n.length > NOM_CATEGORIE_MAX) throw new ValidationError(`Un nom de categorie tient en ${NOM_CATEGORIE_MAX} caracteres`);
  return n.charAt(0).toLocaleUpperCase('fr') + n.slice(1);
}

function description(d: string | null | undefined): string | null {
  const n = net(d ?? '');
  if (n.length > DESCRIPTION_MAX) throw new ValidationError(`Une description tient en ${DESCRIPTION_MAX} caracteres`);
  return n || null;
}

function numeroChambre(numero: string): string {
  const n = net(numero ?? '');
  if (n.length < 1) throw new ValidationError('Donnez un numero a la chambre');
  if (n.length > NUMERO_CHAMBRE_MAX) throw new ValidationError(`Un numero de chambre tient en ${NUMERO_CHAMBRE_MAX} caracteres`);
  return n;
}

// ── Les categories ──────────────────────────────────────────────────

const SELECT_CATEGORIE = {
  id: true, nom: true, description: true, prixNuitGnf: true, actif: true,
  _count: { select: { chambres: { where: { actif: true } } } },
} as const;

function vueCategorie(c: Prisma.CategorieChambreGetPayload<{ select: typeof SELECT_CATEGORIE }>): CategorieChambreView {
  return { id: c.id, nom: c.nom, description: c.description, prixNuitGnf: c.prixNuitGnf, actif: c.actif, nombreChambres: c._count.chambres };
}

export async function listerCategories(adminId: string): Promise<CategorieChambreView[]> {
  const idStructure = await etablissementDe(adminId);
  const liste = await prisma.categorieChambre.findMany({
    where: { idStructure }, select: SELECT_CATEGORIE, orderBy: [{ actif: 'desc' }, { prixNuitGnf: 'asc' }, { nom: 'asc' }],
  });
  return liste.map(vueCategorie);
}

export async function creerCategorie(adminId: string, dto: CreerCategorieChambreDto): Promise<CategorieChambreView> {
  const idStructure = await etablissementDe(adminId);
  const nom = nomCategorie(dto.nom);
  try {
    const c = await prisma.categorieChambre.create({
      data: { idStructure, nom, nomCle: cle(nom), description: description(dto.description), prixNuitGnf: prixValide(dto.prixNuitGnf) },
      select: SELECT_CATEGORIE,
    });
    logger.info('[CHAMBRES] categorie creee', { idStructure, parQui: adminId });
    return vueCategorie(c);
  } catch (e) {
    if (doublon(e)) throw new ConflictError(`La categorie « ${nom} » existe deja`);
    throw e;
  }
}

export async function modifierCategorie(adminId: string, id: string, dto: ModifierCategorieChambreDto): Promise<CategorieChambreView> {
  const idStructure = await etablissementDe(adminId);
  const existante = await prisma.categorieChambre.findFirst({ where: { id, idStructure }, select: { id: true } });
  if (!existante) throw new NotFoundError('Categorie introuvable dans votre etablissement');
  const data: Prisma.CategorieChambreUpdateInput = {};
  if (dto.nom !== undefined) { data.nom = nomCategorie(dto.nom); data.nomCle = cle(data.nom); }
  if (dto.prixNuitGnf !== undefined) data.prixNuitGnf = prixValide(dto.prixNuitGnf);
  if (dto.description !== undefined) data.description = description(dto.description);
  if (dto.actif !== undefined) {
    if (dto.actif === false) {
      // On ne retire pas une categorie a des chambres encore ouvertes.
      const enUsage = await prisma.chambre.count({ where: { idCategorie: id, actif: true } });
      if (enUsage > 0) throw new ConflictError(`${enUsage} chambre(s) ouverte(s) utilisent cette categorie : changez-les d abord de categorie`);
    }
    data.actif = dto.actif;
  }
  try {
    const c = await prisma.categorieChambre.update({ where: { id }, data, select: SELECT_CATEGORIE });
    logger.info('[CHAMBRES] categorie modifiee', { id, parQui: adminId });
    return vueCategorie(c);
  } catch (e) {
    if (doublon(e)) throw new ConflictError(`La categorie « ${String(data.nom)} » existe deja`);
    throw e;
  }
}

// ── Les chambres et leurs lits ──────────────────────────────────────

const SELECT_CHAMBRE = {
  id: true, numero: true, genre: true, actif: true,
  service: { select: { id: true, nom: true } },
  categorie: { select: { id: true, nom: true, prixNuitGnf: true } },
  lits: { select: { id: true, lettre: true, etat: true, motifHorsService: true, actif: true }, orderBy: { lettre: 'asc' as const } },
} as const;

export function vueChambre(c: Prisma.ChambreGetPayload<{ select: typeof SELECT_CHAMBRE }>): ChambreView {
  return {
    id: c.id, numero: c.numero, genre: c.genre, actif: c.actif, service: c.service, categorie: c.categorie,
    lits: c.lits.map((l): LitView => ({
      id: l.id, lettre: l.lettre, code: `${c.numero}-${l.lettre}`, etat: l.etat, motifHorsService: l.motifHorsService, actif: l.actif,
    })),
  };
}

/** Les chambres de l'etablissement, ouvertes d'abord, par numero. */
export async function listerChambres(adminId: string): Promise<ChambreView[]> {
  const idStructure = await etablissementDe(adminId);
  const liste = await prisma.chambre.findMany({ where: { idStructure }, select: SELECT_CHAMBRE, orderBy: [{ actif: 'desc' }, { numero: 'asc' }] });
  return liste.map(vueChambre);
}

async function categorieOuverte(idStructure: string, idCategorie: string): Promise<void> {
  const c = await prisma.categorieChambre.findFirst({ where: { id: idCategorie, idStructure, actif: true }, select: { id: true } });
  if (!c) throw new ValidationError("Cette categorie n'existe pas dans votre etablissement, ou elle est desactivee");
}

async function serviceOuvert(idStructure: string, idService: string): Promise<void> {
  const s = await prisma.serviceHospitalier.findFirst({ where: { id: idService, idStructure, actif: true }, select: { id: true } });
  if (!s) throw new ValidationError("Ce service n'existe pas dans votre etablissement, ou il est ferme");
}

function genreValide(g: unknown): GenreChambre {
  if (!GENRES.includes(g as GenreChambre)) throw new ValidationError('Chambre pour hommes, pour femmes ou mixte');
  return g as GenreChambre;
}

export async function creerChambre(adminId: string, dto: CreerChambreDto): Promise<ChambreView> {
  const idStructure = await etablissementDe(adminId);
  const numero = numeroChambre(dto.numero);
  const nombre = dto.nombreLits;
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > LITS_MAX) throw new ValidationError(`Une chambre a de 1 a ${LITS_MAX} lits`);
  await categorieOuverte(idStructure, dto.idCategorie);
  if (dto.idService) await serviceOuvert(idStructure, dto.idService);
  try {
    const c = await prisma.chambre.create({
      data: {
        idStructure, numero, numeroCle: cle(numero), idCategorie: dto.idCategorie, idService: dto.idService || null,
        genre: genreValide(dto.genre ?? 'MIXTE'),
        lits: { create: [...LETTRES.slice(0, nombre)].map((lettre) => ({ lettre })) },
      },
      select: SELECT_CHAMBRE,
    });
    logger.info('[CHAMBRES] chambre creee', { idStructure, lits: nombre, parQui: adminId });
    return vueChambre(c);
  } catch (e) {
    if (doublon(e)) throw new ConflictError(`La chambre « ${numero} » existe deja`);
    throw e;
  }
}

async function chambreDe(idStructure: string, id: string) {
  const c = await prisma.chambre.findFirst({ where: { id, idStructure }, select: { id: true } });
  if (!c) throw new NotFoundError('Chambre introuvable dans votre etablissement');
}

export async function modifierChambre(adminId: string, id: string, dto: ModifierChambreDto): Promise<ChambreView> {
  const idStructure = await etablissementDe(adminId);
  await chambreDe(idStructure, id);
  const data: Prisma.ChambreUncheckedUpdateInput = {};
  if (dto.numero !== undefined) { data.numero = numeroChambre(dto.numero); data.numeroCle = cle(data.numero); }
  if (dto.idCategorie !== undefined) { await categorieOuverte(idStructure, dto.idCategorie); data.idCategorie = dto.idCategorie; }
  if (dto.idService !== undefined) {
    if (dto.idService) await serviceOuvert(idStructure, dto.idService);
    data.idService = dto.idService || null;
  }
  if (dto.genre !== undefined) data.genre = genreValide(dto.genre);
  if (dto.actif === false) {
    const occupes = await prisma.mouvementLit.count({ where: { fin: null, lit: { idChambre: id } } });
    if (occupes > 0) throw new ConflictError('Des patients sont hospitalises dans cette chambre : transferez-les d abord');
  }
  if (dto.actif !== undefined) data.actif = dto.actif;
  try {
    const c = await prisma.chambre.update({ where: { id }, data, select: SELECT_CHAMBRE });
    logger.info('[CHAMBRES] chambre modifiee', { id, parQui: adminId });
    return vueChambre(c);
  } catch (e) {
    if (doublon(e)) throw new ConflictError(`La chambre « ${String(data.numero)} » existe deja`);
    throw e;
  }
}

/** Un lit de plus dans la chambre : la lettre suivante. */
export async function ajouterLit(adminId: string, idChambre: string): Promise<ChambreView> {
  const idStructure = await etablissementDe(adminId);
  await chambreDe(idStructure, idChambre);
  const lits = await prisma.lit.findMany({ where: { idChambre }, select: { lettre: true } });
  const prise = new Set(lits.map((l) => l.lettre));
  const lettre = [...LETTRES].find((l) => !prise.has(l));
  if (!lettre) throw new ConflictError(`Une chambre a au plus ${LITS_MAX} lits`);
  try {
    await prisma.lit.create({ data: { idChambre, lettre } });
  } catch (e) {
    if (doublon(e)) throw new ConflictError('Un lit vient d etre ajoute : rechargez la page');
    throw e;
  }
  logger.info('[CHAMBRES] lit ajoute', { idChambre, lettre, parQui: adminId });
  return vueChambre(await prisma.chambre.findUniqueOrThrow({ where: { id: idChambre }, select: SELECT_CHAMBRE }));
}

/**
 * L'administrateur met un lit hors service (avec un motif), le remet en
 * service, ou le desactive. Le menage (« a nettoyer » puis « libre ») est
 * l'affaire de l'accueil et des infirmiers, sur le plan des lits (lot 6b).
 */
export async function modifierLit(adminId: string, idLit: string, dto: ModifierLitDto): Promise<ChambreView> {
  const idStructure = await etablissementDe(adminId);
  const lit = await prisma.lit.findFirst({ where: { id: idLit, chambre: { idStructure } }, select: { id: true, idChambre: true } });
  if (!lit) throw new NotFoundError('Lit introuvable dans votre etablissement');
  // Lot 7 : un lit ou dort un patient ne se ferme pas.
  if (dto.etat === 'HORS_SERVICE' || dto.actif === false) {
    const occupe = await prisma.mouvementLit.count({ where: { idLit, fin: null } });
    if (occupe > 0) throw new ConflictError('Un patient est hospitalise dans ce lit : transferez-le d abord');
  }
  const data: Prisma.LitUpdateInput = {};
  if (dto.etat !== undefined) {
    if (dto.etat === 'HORS_SERVICE') {
      const motif = net(dto.motif ?? '');
      if (motif.length < 3) throw new ValidationError('Dites pourquoi ce lit est hors service');
      data.motifHorsService = motif.slice(0, 300);
    } else {
      data.motifHorsService = null;
    }
    data.etat = dto.etat;
    data.etatModifieLe = new Date();
    data.idEtatModifiePar = adminId;
  }
  if (dto.actif !== undefined) data.actif = dto.actif;
  await prisma.lit.update({ where: { id: idLit }, data });
  logger.info('[CHAMBRES] lit modifie', { idLit, parQui: adminId });
  return vueChambre(await prisma.chambre.findUniqueOrThrow({ where: { id: lit.idChambre }, select: SELECT_CHAMBRE }));
}
