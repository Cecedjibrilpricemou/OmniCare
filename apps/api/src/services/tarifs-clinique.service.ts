// L'argent des cliniques, lot 1 : les prix et les regles de caisse (2026-12-02).
//
// **C'est l'administrateur de l'etablissement qui decide** : le prix de chaque
// acte (consultation par specialite, soins, accouchement...), et quand et
// comment on paie. Personne d'autre ne touche a un prix ; au guichet, une
// remise restera bornee par le plafond fixe ici.
//
// Un acte ne se supprime pas, il se desactive : une facture qui l'a porte doit
// rester lisible. Le prix sera fige sur chaque facture (lot 2) : le changer ici
// ne touche pas au passe.
import {
  CATEGORIES_ACTE,
  type ActeTarifeView,
  type CategorieActe,
  type CreerActeTarifeDto,
  type ModePaiement,
  type ModifierActeTarifeDto,
  type ReglesCaisseView,
} from '@baobaoheath/shared-types';
import { Prisma, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { normaliserSpecialite } from '../utils/specialite.util';
import { structureGeree } from './gestion-deleguee';
import type { CodePermission } from '@baobaoheath/shared-types';

/** Les etablissements qui recoivent des patients : ceux qui facturent des actes. */
export const TYPES_AVEC_TARIFS: readonly TypeStructure[] = [
  TypeStructure.POSTE, TypeStructure.CENTRE, TypeStructure.HOPITAL_PREF, TypeStructure.HOPITAL_REG,
  TypeStructure.CHU, TypeStructure.CLINIQUE,
];

export const PRIX_MAX_GNF = 1_000_000_000;
export const LIBELLE_ACTE_MAX = 120;

const REGLES_PAR_DEFAUT: ReglesCaisseView = {
  paiementAvantConsultation: true,
  modesAcceptes: ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'],
  plafondRemisePourcent: 0,
  cautionHospitalisationGnf: 0,
};

/**
 * L'etablissement gere par l'appelant : son administrateur, ou un metier qui a
 * recu la delegation (lot M-b, 2026-12-05) - les tarifs par defaut, les
 * finances pour le tableau financier.
 */
export async function etablissementDe(idUtilisateur: string, delegation: CodePermission = 'GESTION_TARIFS'): Promise<string> {
  const { idStructure, type } = await structureGeree(idUtilisateur, delegation);
  if (!TYPES_AVEC_TARIFS.includes(type)) {
    throw new ForbiddenError('Ce type de structure ne facture pas d actes');
  }
  return idStructure;
}

const SELECTION = {
  id: true, libelle: true, categorie: true, specialite: true, prixGnf: true, actif: true, modifieLe: true, idModifiePar: true,
} as const;

type LigneActe = Prisma.ActeTarifeGetPayload<{ select: typeof SELECTION }>;

/** « Prenom Nom » de ceux qui ont touche les actes, en une seule requete. */
async function nomsDes(ids: (string | null)[]): Promise<Map<string, string>> {
  const uniques = [...new Set(ids.filter((i): i is string => !!i))];
  if (uniques.length === 0) return new Map();
  const gens = await prisma.utilisateur.findMany({ where: { id: { in: uniques } }, select: { id: true, prenom: true, nom: true } });
  return new Map(gens.map((g) => [g.id, `${g.prenom} ${g.nom}`.trim()]));
}

function versVue(a: LigneActe, noms: Map<string, string>): ActeTarifeView {
  const { idModifiePar, ...reste } = a;
  return {
    ...reste,
    categorie: a.categorie as CategorieActe,
    modifieLe: a.modifieLe.toISOString(),
    modifiePar: idModifiePar ? noms.get(idModifiePar) ?? null : null,
  };
}

async function vueDe(a: LigneActe): Promise<ActeTarifeView> {
  return versVue(a, await nomsDes([a.idModifiePar]));
}

/** Ce qui est au journal d'un acte : ce qui fixe ce qu'on facture. */
function etatJournal(a: LigneActe) {
  return { libelle: a.libelle, categorie: a.categorie, specialite: a.specialite, prixGnf: a.prixGnf, actif: a.actif };
}

/** Espaces resserres, majuscule initiale : « consultation  generaliste » -> « Consultation generaliste ». */
function libellePropre(brut: string): string {
  const l = brut.trim().replace(/\s+/g, ' ');
  if (l.length < 2 || l.length > LIBELLE_ACTE_MAX) throw new ValidationError(`Le nom de l acte fait entre 2 et ${LIBELLE_ACTE_MAX} caracteres`);
  return l.charAt(0).toLocaleUpperCase('fr') + l.slice(1);
}

function prixValide(prix: number): number {
  if (!Number.isInteger(prix) || prix <= 0 || prix > PRIX_MAX_GNF) throw new ValidationError('Le prix est un nombre entier de francs, plus grand que zero');
  return prix;
}

function categorieValide(c: string): CategorieActe {
  if (!(CATEGORIES_ACTE as readonly string[]).includes(c)) throw new ValidationError('Categorie inconnue');
  return c as CategorieActe;
}

function specialiteValide(s: string | null | undefined): string | null {
  if (s === null || s === undefined || s.trim() === '') return null;
  return normaliserSpecialite(s);
}

async function exigerLibelleLibre(idStructure: string, libelle: string, sauf?: string): Promise<void> {
  const autre = await prisma.acteTarife.findFirst({
    where: { idStructure, libelle: { equals: libelle, mode: 'insensitive' }, ...(sauf ? { NOT: { id: sauf } } : {}) },
    select: { id: true },
  });
  if (autre) throw new ConflictError('Un acte porte deja ce nom dans votre etablissement');
}

export async function listerActes(idUtilisateur: string): Promise<ActeTarifeView[]> {
  const idStructure = await etablissementDe(idUtilisateur);
  const actes = await prisma.acteTarife.findMany({
    where: { idStructure },
    select: SELECTION,
    orderBy: [{ categorie: 'asc' }, { libelle: 'asc' }],
  });
  const noms = await nomsDes(actes.map((a) => a.idModifiePar));
  return actes.map((a) => versVue(a, noms));
}

export async function creerActe(idUtilisateur: string, dto: CreerActeTarifeDto): Promise<ActeTarifeView> {
  const idStructure = await etablissementDe(idUtilisateur);
  const libelle = libellePropre(dto.libelle);
  await exigerLibelleLibre(idStructure, libelle);
  const data = {
    idStructure,
    libelle,
    categorie: categorieValide(dto.categorie),
    specialite: specialiteValide(dto.specialite),
    prixGnf: prixValide(dto.prixGnf),
    idModifiePar: idUtilisateur,
  };
  // Un prix saisi se retrouve toujours : qui, quand, combien.
  const acte = await prisma.$transaction(async (tx) => {
    const cree = await tx.acteTarife.create({ data, select: SELECTION });
    await tx.journalAudit.create({
      data: {
        action: 'TARIF_ACTE_CREE', ressource: 'acte_tarife', idRessource: cree.id, idUtilisateur,
        metadonnees: { idStructure, avant: null, apres: etatJournal(cree) },
      },
    });
    return cree;
  });
  return vueDe(acte);
}

export async function modifierActe(idUtilisateur: string, idActe: string, dto: ModifierActeTarifeDto): Promise<ActeTarifeView> {
  const idStructure = await etablissementDe(idUtilisateur);
  const avant = await prisma.acteTarife.findFirst({ where: { id: idActe, idStructure }, select: SELECTION });
  if (!avant) throw new NotFoundError('Acte introuvable dans votre etablissement');

  const data: Prisma.ActeTarifeUpdateInput = {};
  if (dto.libelle !== undefined) {
    data.libelle = libellePropre(dto.libelle);
    await exigerLibelleLibre(idStructure, data.libelle, idActe);
  }
  if (dto.categorie !== undefined) data.categorie = categorieValide(dto.categorie);
  if (dto.specialite !== undefined) data.specialite = specialiteValide(dto.specialite);
  if (dto.prixGnf !== undefined) data.prixGnf = prixValide(dto.prixGnf);
  if (dto.actif !== undefined) data.actif = dto.actif;
  if (Object.keys(data).length === 0) throw new ValidationError('Rien a modifier');

  // L'ancien et le nouveau prix vont au journal, avec l'auteur.
  const apres = await prisma.$transaction(async (tx) => {
    const modifie = await tx.acteTarife.update({ where: { id: idActe }, data: { ...data, idModifiePar: idUtilisateur }, select: SELECTION });
    await tx.journalAudit.create({
      data: {
        action: 'TARIF_ACTE_MODIFIE', ressource: 'acte_tarife', idRessource: idActe, idUtilisateur,
        metadonnees: { idStructure, avant: etatJournal(avant), apres: etatJournal(modifie) },
      },
    });
    return modifie;
  });
  return vueDe(apres);
}

const SELECTION_REGLES = { paiementAvantConsultation: true, modesAcceptes: true, plafondRemisePourcent: true, cautionHospitalisationGnf: true } as const;

/** Les regles d un etablissement, pour la caisse : sans controle de role, l appelant l a fait. */
export async function lireReglesDeLaStructure(idStructure: string): Promise<ReglesCaisseView> {
  const regles = await prisma.reglesCaisse.findUnique({
    where: { idStructure },
    select: SELECTION_REGLES,
  });
  return regles ? { ...regles, modesAcceptes: regles.modesAcceptes as ModePaiement[] } : REGLES_PAR_DEFAUT;
}

/**
 * Les regles de caisse : celles d'un etablissement qui facture des actes, ou
 * d'un laboratoire autonome, qui a sa caisse depuis le 2026-12-16 (paiement
 * avant le prelevement, modes acceptes, plafond de remise).
 */
async function caisseGeree(idUtilisateur: string): Promise<string> {
  const { idStructure, type } = await structureGeree(idUtilisateur, 'GESTION_TARIFS');
  if (!TYPES_AVEC_TARIFS.includes(type) && type !== TypeStructure.LABORATOIRE) {
    throw new ForbiddenError('Ce type de structure n a pas de caisse');
  }
  return idStructure;
}

export async function lireReglesCaisse(idUtilisateur: string): Promise<ReglesCaisseView> {
  return lireReglesDeLaStructure(await caisseGeree(idUtilisateur));
}

export async function definirReglesCaisse(
  idUtilisateur: string,
  dto: Omit<ReglesCaisseView, 'cautionHospitalisationGnf'> & { cautionHospitalisationGnf?: number },
): Promise<ReglesCaisseView> {
  const idStructure = await caisseGeree(idUtilisateur);
  const modes = [...new Set(dto.modesAcceptes)];
  if (modes.length === 0) throw new ValidationError('Acceptez au moins un mode de paiement');
  if (!Number.isInteger(dto.plafondRemisePourcent) || dto.plafondRemisePourcent < 0 || dto.plafondRemisePourcent > 100) {
    throw new ValidationError('Le plafond de remise est un pourcentage entre 0 et 100');
  }
  const caution = dto.cautionHospitalisationGnf;
  if (caution !== undefined && (!Number.isInteger(caution) || caution < 0 || caution > PRIX_MAX_GNF)) {
    throw new ValidationError('La caution est un montant entier, positif ou nul');
  }
  const donnees = {
    paiementAvantConsultation: dto.paiementAvantConsultation,
    modesAcceptes: modes,
    plafondRemisePourcent: dto.plafondRemisePourcent,
    // Lot 7c : absente (un ancien ecran), elle ne change pas.
    ...(caution !== undefined ? { cautionHospitalisationGnf: caution } : {}),
  };
  const regles = await prisma.reglesCaisse.upsert({
    where: { idStructure },
    create: { idStructure, ...donnees },
    update: donnees,
    select: SELECTION_REGLES,
  });
  return { ...regles, modesAcceptes: regles.modesAcceptes as ModePaiement[] };
}
