// Les rayons de l'officine et le rangement de chaque produit (2026-11-23).
//
// Une vraie pharmacie ne range pas « la parapharmacie » en un tas : elle a un
// rayon bebe, un rayon solaire, des tiroirs derriere le comptoir et un
// refrigerateur. Chaque officine recoit une liste de depart inspiree des
// pharmacies reelles, a sa premiere visite, puis l'adapte : ajouter, renommer,
// retirer. Un rayon appartient a une famille (`CategorieProduit`) et ne recoit
// que les produits de cette famille.
//
// Le rangement d'un produit - son rayon, l'endroit exact, le froid - est porte
// par le stock de l'officine, pas par le produit : deux officines ne rangent
// pas le meme lait au meme endroit.
import type { CategorieProduit } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ConflictError, NotFoundError, ValidationError } from '../utils/app-error';
import { getPharmacienAvecStructure } from './pharmacien.service';
import { verifierCodeBarresLibre } from './code-barres-stock.service';
import type { RangementStockDto, RayonOfficineView } from '@baobaoheath/shared-types';

/**
 * La liste de depart, famille par famille, dans l'ordre ou on les parcourt
 * en officine. Des noms courts, que le comptoir reconnait.
 */
export const RAYONS_DE_DEPART: Readonly<Record<CategorieProduit, readonly string[]>> = {
  MEDICAMENT: [
    'Douleur et fièvre', 'Antipaludiques', 'Antibiotiques', 'Toux et rhume', 'Digestion',
    'Diabète et tension', 'Peau', 'Yeux, nez, oreilles',
  ],
  LAIT_INFANTILE: ['Laits 1er âge', 'Laits 2e âge', 'Laits de croissance', 'Laits spéciaux', 'Céréales et petits pots'],
  COMPLEMENT_ALIMENTAIRE: ['Vitamines et minéraux', 'Fortifiants', 'Plantes'],
  COSMETIQUE: ['Soins du visage', 'Soins du corps', 'Cheveux', 'Solaires'],
  HYGIENE: ['Hygiène dentaire', 'Hygiène du corps', 'Hygiène intime', 'Protections'],
  PARAPHARMACIE: ['Bébé et maman', 'Premiers secours', 'Anti-moustiques', 'Préservatifs et tests'],
  DISPOSITIF_MEDICAL: ['Pansements et soins', 'Tensiomètres et glucomètres', 'Orthopédie', 'Seringues et perfusion'],
  AUTRE: [],
};

const ORDRE_FAMILLES: CategorieProduit[] = [
  'MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE',
  'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
];

/** « Laits 1er âge » et « laits 1er age » sont le meme rayon. */
function cle(nom: string): string {
  return nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function nomPropre(nom: string): string {
  const n = nom.replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 60) throw new ValidationError('Le nom du rayon compte de 2 a 60 caracteres');
  return n;
}

async function structureDuPharmacien(pharmacienId: string): Promise<string> {
  return (await getPharmacienAvecStructure(pharmacienId)).idStructure!;
}

/**
 * Les rayons de l'officine, groupes dans l'ordre des familles. A la premiere
 * visite, la liste de depart est posee ; deux visites simultanees ne la
 * doublent pas (contrainte d'unicite, doublons ignores).
 */
export async function listerRayons(pharmacienId: string): Promise<RayonOfficineView[]> {
  const idStructure = await structureDuPharmacien(pharmacienId);
  if ((await prisma.rayonOfficine.count({ where: { idStructure } })) === 0) {
    await prisma.rayonOfficine.createMany({
      data: ORDRE_FAMILLES.flatMap((categorie) =>
        RAYONS_DE_DEPART[categorie].map((nom, ordre) => ({ idStructure, categorie, nom, ordre }))),
      skipDuplicates: true,
    });
  }
  const rayons = await prisma.rayonOfficine.findMany({
    where: { idStructure },
    select: { id: true, nom: true, categorie: true, ordre: true, _count: { select: { stocks: true } } },
    orderBy: [{ ordre: 'asc' }, { nom: 'asc' }],
  });
  return rayons
    .map(({ _count, ...r }) => ({ ...r, produits: _count.stocks }))
    .sort((a, b) => ORDRE_FAMILLES.indexOf(a.categorie) - ORDRE_FAMILLES.indexOf(b.categorie));
}

async function exigerNomLibre(idStructure: string, categorie: CategorieProduit, nom: string, sauf?: string): Promise<void> {
  const memes = await prisma.rayonOfficine.findMany({
    where: { idStructure, categorie, ...(sauf ? { id: { not: sauf } } : {}) },
    select: { nom: true },
  });
  if (memes.some((r) => cle(r.nom) === cle(nom))) throw new ConflictError('Ce rayon existe deja dans cette famille');
}

export async function creerRayon(pharmacienId: string, dto: { nom: string; categorie: CategorieProduit }): Promise<RayonOfficineView> {
  const idStructure = await structureDuPharmacien(pharmacienId);
  const nom = nomPropre(dto.nom);
  await exigerNomLibre(idStructure, dto.categorie, nom);
  const dernier = await prisma.rayonOfficine.findFirst({
    where: { idStructure, categorie: dto.categorie },
    orderBy: { ordre: 'desc' },
    select: { ordre: true },
  });
  const cree = await prisma.rayonOfficine.create({
    data: { idStructure, categorie: dto.categorie, nom, ordre: (dernier?.ordre ?? -1) + 1 },
    select: { id: true, nom: true, categorie: true, ordre: true },
  });
  return { ...cree, produits: 0 };
}

export async function renommerRayon(pharmacienId: string, idRayon: string, dto: { nom: string }): Promise<RayonOfficineView> {
  const idStructure = await structureDuPharmacien(pharmacienId);
  const rayon = await prisma.rayonOfficine.findFirst({ where: { id: idRayon, idStructure }, select: { id: true, categorie: true } });
  if (!rayon) throw new NotFoundError('Rayon introuvable dans cette officine');
  const nom = nomPropre(dto.nom);
  await exigerNomLibre(idStructure, rayon.categorie, nom, rayon.id);
  const maj = await prisma.rayonOfficine.update({
    where: { id: rayon.id },
    data: { nom },
    select: { id: true, nom: true, categorie: true, ordre: true, _count: { select: { stocks: true } } },
  });
  const { _count, ...r } = maj;
  return { ...r, produits: _count.stocks };
}

/** Retirer un rayon : ses produits restent en stock, sans rayon. */
export async function supprimerRayon(pharmacienId: string, idRayon: string): Promise<void> {
  const idStructure = await structureDuPharmacien(pharmacienId);
  const resultat = await prisma.rayonOfficine.deleteMany({ where: { id: idRayon, idStructure } });
  if (resultat.count === 0) throw new NotFoundError('Rayon introuvable dans cette officine');
}

/**
 * Ranger un produit : son rayon, l'endroit exact, le froid. Le rayon doit
 * appartenir a l'officine et a la famille du produit - on ne range pas un
 * lait dans le rayon des antibiotiques.
 */
export async function rangerProduit(pharmacienId: string, idStock: string, dto: RangementStockDto) {
  const idStructure = await structureDuPharmacien(pharmacienId);
  const stock = await prisma.stock.findFirst({
    where: { id: idStock, idStructure },
    select: { id: true, medicament: { select: { categorie: true } } },
  });
  if (!stock) throw new NotFoundError('Produit introuvable dans le stock de cette officine');

  if (dto.idRayon) {
    const rayon = await prisma.rayonOfficine.findFirst({ where: { id: dto.idRayon, idStructure }, select: { categorie: true } });
    if (!rayon) throw new NotFoundError('Rayon introuvable dans cette officine');
    if (rayon.categorie !== stock.medicament.categorie) {
      throw new ValidationError("Ce rayon n'est pas de la meme famille que le produit");
    }
  }
  const emplacement = dto.emplacement === undefined ? undefined : (dto.emplacement?.replace(/\s+/g, ' ').trim() || null);
  if (dto.codeBarres) await verifierCodeBarresLibre(idStructure, dto.codeBarres, stock.id);

  return prisma.stock.update({
    where: { id: stock.id },
    data: {
      ...(dto.idRayon !== undefined ? { idRayon: dto.idRayon } : {}),
      ...(emplacement !== undefined ? { emplacement } : {}),
      ...(dto.conserverAuFroid !== undefined ? { conserverAuFroid: dto.conserverAuFroid } : {}),
      ...(dto.codeBarres !== undefined ? { codeBarres: dto.codeBarres } : {}),
    },
    select: {
      id: true, idRayon: true, emplacement: true, conserverAuFroid: true, codeBarres: true,
      rayon: { select: { id: true, nom: true } },
    },
  });
}
