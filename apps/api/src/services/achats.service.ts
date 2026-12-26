/**
 * PH4 (2026-12-26) : les achats de la pharmacie.
 *
 * - la fiche du fournisseur (nom, contact, delai de paiement) ;
 * - la commande, preparee depuis les produits sous le seuil, imprimee en bon
 *   de commande ;
 * - la reception, en une ou plusieurs livraisons : chaque livraison devient un
 *   approvisionnement (lots, peremptions), la commande passe « recue en
 *   partie » tant que tout n'est pas arrive ;
 * - le retour d'un lot au fournisseur, avec son bon de retour ;
 * - le prix d'un produit chez chaque fournisseur, lu dans les livraisons.
 */
import { Prisma } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type {
  CommandeFournisseurView,
  CreerCommandeFournisseurDto,
  CreerRetourFournisseurDto,
  EnregistrerFournisseurDto,
  FournisseurView,
  PrixFournisseurView,
  RecevoirCommandeDto,
  RetourFournisseurView,
  SuggestionCommandeView,
} from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { prochainNumero } from './numero.service';
import { enregistrerApprovisionnement } from './approvisionnement.service';

const PLAFOND_GNF = 2_000_000_000;

async function officineDe(user: JwtPayload): Promise<string> {
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return u.idStructure;
}

type FicheFournisseur = { id: string; nom: string; telephone: string | null; email: string | null; adresse: string | null; delaiPaiementJours: number; actif: boolean };
function versFournisseur(f: FicheFournisseur): FournisseurView {
  return { id: f.id, nom: f.nom, telephone: f.telephone, email: f.email, adresse: f.adresse, delaiPaiementJours: f.delaiPaiementJours, actif: f.actif };
}

function texte(v: string | null | undefined, max: number): string | null {
  const t = v?.trim();
  if (!t) return null;
  if (t.length > max) throw new ValidationError(`Un champ depasse ${max} caracteres`);
  return t;
}

// ── Fournisseurs ─────────────────────────────────────────────────────────

export async function listerFournisseurs(user: JwtPayload): Promise<FournisseurView[]> {
  const idStructure = await officineDe(user);
  const liste = await prisma.fournisseur.findMany({ where: { idStructure }, orderBy: [{ actif: 'desc' }, { nom: 'asc' }] });
  return liste.map(versFournisseur);
}

function donneesFournisseur(dto: EnregistrerFournisseurDto) {
  const nom = dto.nom?.trim() ?? '';
  if (nom.length < 2 || nom.length > 120) throw new ValidationError('Le nom du fournisseur fait de 2 a 120 caracteres');
  const delai = dto.delaiPaiementJours ?? 0;
  if (!Number.isInteger(delai) || delai < 0 || delai > 365) throw new ValidationError('Le delai de paiement est un nombre de jours, de 0 a 365');
  return {
    nom,
    telephone: texte(dto.telephone, 40),
    email: texte(dto.email, 200),
    adresse: texte(dto.adresse, 300),
    delaiPaiementJours: delai,
    ...(dto.actif !== undefined ? { actif: dto.actif } : {}),
  };
}

export async function creerFournisseur(user: JwtPayload, dto: EnregistrerFournisseurDto): Promise<FournisseurView> {
  const idStructure = await officineDe(user);
  try {
    return versFournisseur(await prisma.fournisseur.create({ data: { ...donneesFournisseur(dto), idStructure } }));
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictError('Un fournisseur porte deja ce nom');
    throw e;
  }
}

export async function modifierFournisseur(user: JwtPayload, id: string, dto: EnregistrerFournisseurDto): Promise<FournisseurView> {
  const idStructure = await officineDe(user);
  const existe = await prisma.fournisseur.findFirst({ where: { id, idStructure }, select: { id: true } });
  if (!existe) throw new NotFoundError('Fournisseur introuvable');
  try {
    return versFournisseur(await prisma.fournisseur.update({ where: { id }, data: donneesFournisseur(dto) }));
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictError('Un fournisseur porte deja ce nom');
    throw e;
  }
}

async function ficheActive(idStructure: string, idFournisseur: string) {
  const f = await prisma.fournisseur.findFirst({ where: { id: idFournisseur, idStructure } });
  if (!f) throw new NotFoundError('Fournisseur introuvable');
  if (!f.actif) throw new ValidationError("Ce fournisseur n'est plus actif");
  return f;
}

// ── Prix ─────────────────────────────────────────────────────────────────

export async function comparerPrix(user: JwtPayload, idMedicament: string): Promise<PrixFournisseurView[]> {
  const idStructure = await officineDe(user);
  const lots = await prisma.lotStock.findMany({
    where: { stock: { idStructure, idMedicament }, approvisionnement: { isNot: null }, prixAchatGnf: { gt: 0 } },
    select: { prixAchatGnf: true, approvisionnement: { select: { fournisseur: true, idFournisseur: true, dateFacture: true } } },
    orderBy: { creeLe: 'desc' },
    take: 500,
  });
  const parFournisseur = new Map<string, { fournisseur: string; idFournisseur: string | null; prix: number[]; dernier: number; date: Date }>();
  for (const l of lots) {
    const a = l.approvisionnement!;
    const cle = a.idFournisseur ?? `nom:${a.fournisseur.toLowerCase()}`;
    const g = parFournisseur.get(cle);
    if (!g) parFournisseur.set(cle, { fournisseur: a.fournisseur, idFournisseur: a.idFournisseur, prix: [l.prixAchatGnf], dernier: l.prixAchatGnf, date: a.dateFacture });
    else {
      g.prix.push(l.prixAchatGnf);
      if (a.dateFacture > g.date) { g.date = a.dateFacture; g.dernier = l.prixAchatGnf; }
    }
  }
  return [...parFournisseur.values()]
    .map((g) => ({
      fournisseur: g.fournisseur,
      idFournisseur: g.idFournisseur,
      dernierPrixGnf: g.dernier,
      dernierAchat: g.date.toISOString(),
      prixMoyenGnf: Math.round(g.prix.reduce((a, b) => a + b, 0) / g.prix.length),
      livraisons: g.prix.length,
    }))
    .sort((a, b) => a.dernierPrixGnf - b.dernierPrixGnf);
}

// ── Commandes ────────────────────────────────────────────────────────────

/** Les produits sous leur seuil, avec le dernier prix paye et chez qui. */
export async function suggestionCommande(user: JwtPayload): Promise<SuggestionCommandeView[]> {
  const idStructure = await officineDe(user);
  const stocks = await prisma.stock.findMany({
    where: { idStructure, medicament: { estActif: true } },
    select: { quantite: true, seuilAlerte: true, unite: true, idMedicament: true, medicament: { select: { libelle: true } } },
  });
  const bas = stocks.filter((s) => s.quantite <= s.seuilAlerte);
  if (bas.length === 0) return [];
  const lots = await prisma.lotStock.findMany({
    where: { stock: { idStructure, idMedicament: { in: bas.map((s) => s.idMedicament) } }, approvisionnement: { isNot: null } },
    select: { prixAchatGnf: true, stock: { select: { idMedicament: true } }, approvisionnement: { select: { fournisseur: true } } },
    orderBy: { creeLe: 'desc' },
  });
  const dernier = new Map<string, { prix: number; fournisseur: string }>();
  for (const l of lots) {
    if (!dernier.has(l.stock.idMedicament)) dernier.set(l.stock.idMedicament, { prix: l.prixAchatGnf, fournisseur: l.approvisionnement!.fournisseur });
  }
  return bas
    .map((s) => ({
      idMedicament: s.idMedicament,
      produit: s.medicament.libelle,
      unite: s.unite,
      quantite: s.quantite,
      seuilAlerte: s.seuilAlerte,
      quantiteProposee: Math.max(s.seuilAlerte * 2 - s.quantite, 1),
      dernierPrixGnf: dernier.get(s.idMedicament)?.prix ?? null,
      dernierFournisseur: dernier.get(s.idMedicament)?.fournisseur ?? null,
    }))
    .sort((a, b) => a.quantite - a.seuilAlerte - (b.quantite - b.seuilAlerte));
}

const COMMANDE_INCLUDE = {
  fournisseur: true,
  creePar: { select: { prenom: true, nom: true } },
  structure: { select: { nom: true } },
  lignes: { include: { medicament: { select: { libelle: true } } }, orderBy: { id: 'asc' } },
} satisfies Prisma.CommandeFournisseurInclude;
type Commande = Prisma.CommandeFournisseurGetPayload<{ include: typeof COMMANDE_INCLUDE }>;

function versCommande(c: Commande): CommandeFournisseurView {
  return {
    id: c.id,
    numero: c.numero,
    statut: c.statut,
    note: c.note,
    creeLe: c.creeLe.toISOString(),
    envoyeeLe: c.envoyeeLe?.toISOString() ?? null,
    closeLe: c.closeLe?.toISOString() ?? null,
    fournisseur: versFournisseur(c.fournisseur),
    creePar: c.creePar,
    nomStructure: c.structure.nom,
    montantGnf: c.lignes.reduce((t, l) => t + l.quantiteCommandee * l.prixUnitaireGnf, 0),
    lignes: c.lignes.map((l) => ({
      id: l.id,
      idMedicament: l.idMedicament,
      produit: l.medicament.libelle,
      quantiteCommandee: l.quantiteCommandee,
      quantiteRecue: l.quantiteRecue,
      prixUnitaireGnf: l.prixUnitaireGnf,
    })),
  };
}

async function commandeDe(idStructure: string, id: string): Promise<Commande> {
  const c = await prisma.commandeFournisseur.findFirst({ where: { id, idStructure }, include: COMMANDE_INCLUDE });
  if (!c) throw new NotFoundError('Commande introuvable');
  return c;
}

export async function creerCommande(user: JwtPayload, dto: CreerCommandeFournisseurDto): Promise<CommandeFournisseurView> {
  const idStructure = await officineDe(user);
  await ficheActive(idStructure, dto.idFournisseur);
  if (!dto.lignes?.length) throw new ValidationError('La commande ne contient aucun produit');
  const ids = dto.lignes.map((l) => l.idMedicament);
  if (new Set(ids).size !== ids.length) throw new ValidationError('Un produit apparait deux fois dans la commande');
  for (const l of dto.lignes) {
    if (!Number.isInteger(l.quantite) || l.quantite < 1 || l.quantite > 100_000) throw new ValidationError('Chaque quantite est un entier positif');
    const prix = l.prixUnitaireGnf ?? 0;
    if (!Number.isInteger(prix) || prix < 0 || prix > PLAFOND_GNF) throw new ValidationError('Prix unitaire invalide');
  }
  const connus = await prisma.medicament.count({ where: { id: { in: ids }, estActif: true, OR: [{ idStructure: null }, { idStructure }] } });
  if (connus !== ids.length) throw new ValidationError('Un ou plusieurs produits sont inconnus');

  const id = await prisma.$transaction(async (tx) => {
    const numero = await prochainNumero('CF', tx);
    const c = await tx.commandeFournisseur.create({
      data: {
        numero,
        note: texte(dto.note, 500),
        idStructure,
        idFournisseur: dto.idFournisseur,
        idCreePar: user.userId,
      },
      select: { id: true },
    });
    await tx.ligneCommandeFournisseur.createMany({
      data: dto.lignes.map((l) => ({ idCommande: c.id, idMedicament: l.idMedicament, quantiteCommandee: l.quantite, prixUnitaireGnf: l.prixUnitaireGnf ?? 0 })),
    });
    return c.id;
  });
  return versCommande(await commandeDe(idStructure, id));
}

export async function listerCommandes(user: JwtPayload): Promise<CommandeFournisseurView[]> {
  const idStructure = await officineDe(user);
  const liste = await prisma.commandeFournisseur.findMany({ where: { idStructure }, include: COMMANDE_INCLUDE, orderBy: { creeLe: 'desc' }, take: 100 });
  return liste.map(versCommande);
}

export async function commande(user: JwtPayload, id: string): Promise<CommandeFournisseurView> {
  return versCommande(await commandeDe(await officineDe(user), id));
}

async function changerStatut(user: JwtPayload, id: string, depuis: Commande['statut'][], vers: Commande['statut'], message: string, maintenant: Date) {
  const idStructure = await officineDe(user);
  const c = await commandeDe(idStructure, id);
  if (!depuis.includes(c.statut)) throw new ConflictError(message);
  const r = await prisma.commandeFournisseur.updateMany({
    where: { id: c.id, statut: { in: depuis } },
    data: { statut: vers, ...(vers === 'ENVOYEE' ? { envoyeeLe: maintenant } : { closeLe: maintenant }) },
  });
  if (r.count !== 1) throw new ConflictError(message);
  return versCommande(await commandeDe(idStructure, id));
}

export function envoyerCommande(user: JwtPayload, id: string, maintenant = new Date()) {
  return changerStatut(user, id, ['BROUILLON'], 'ENVOYEE', "Seule une commande en preparation s'envoie", maintenant);
}

export function annulerCommande(user: JwtPayload, id: string, maintenant = new Date()) {
  return changerStatut(user, id, ['BROUILLON', 'ENVOYEE'], 'ANNULEE', 'Une commande deja livree, meme en partie, ne s annule pas : soldez-la', maintenant);
}

/** Le reste ne viendra pas : la commande recue en partie est close. */
export function solderCommande(user: JwtPayload, id: string, maintenant = new Date()) {
  return changerStatut(user, id, ['RECUE_EN_PARTIE'], 'RECUE', 'Seule une commande recue en partie se solde', maintenant);
}

export async function recevoirCommande(user: JwtPayload, id: string, dto: RecevoirCommandeDto, maintenant = new Date()): Promise<CommandeFournisseurView> {
  const idStructure = await officineDe(user);
  const c = await commandeDe(idStructure, id);
  if (!['BROUILLON', 'ENVOYEE', 'RECUE_EN_PARTIE'].includes(c.statut)) throw new ConflictError('Cette commande est close');
  if (!dto.lignes?.length) throw new ValidationError('La livraison ne contient aucun produit');
  const idsLignes = dto.lignes.map((l) => l.idLigne);
  if (new Set(idsLignes).size !== idsLignes.length) throw new ValidationError('Une ligne apparait deux fois dans la livraison');
  const parId = new Map(c.lignes.map((l) => [l.id, l]));
  for (const l of dto.lignes) {
    const ligne = parId.get(l.idLigne);
    if (!ligne) throw new ValidationError("Une ligne n'appartient pas a cette commande");
    if (!Number.isInteger(l.quantite) || l.quantite < 1) throw new ValidationError('Chaque quantite livree est un entier positif');
    const reste = ligne.quantiteCommandee - ligne.quantiteRecue;
    if (l.quantite > reste) throw new ValidationError(`${ligne.medicament.libelle} : il reste ${reste} a recevoir`);
  }

  await enregistrerApprovisionnement(user, {
    fournisseur: c.fournisseur.nom,
    idFournisseur: c.idFournisseur,
    dateFacture: dto.dateFacture,
    ...(dto.numeroFacture ? { numeroFacture: dto.numeroFacture } : {}),
    lignes: dto.lignes.map((l) => {
      const ligne = parId.get(l.idLigne)!;
      return {
        idMedicament: ligne.idMedicament,
        quantite: l.quantite,
        ...(l.numeroLot ? { numeroLot: l.numeroLot } : {}),
        ...(l.datePeremption ? { datePeremption: l.datePeremption } : {}),
        prixAchatGnf: l.prixAchatGnf ?? ligne.prixUnitaireGnf,
      };
    }),
  }, {
    idCommande: c.id,
    apres: async (tx) => {
      for (const l of dto.lignes) {
        const ligne = parId.get(l.idLigne)!;
        const r = await tx.ligneCommandeFournisseur.updateMany({
          where: { id: ligne.id, quantiteRecue: { lte: ligne.quantiteCommandee - l.quantite } },
          data: { quantiteRecue: { increment: l.quantite } },
        });
        if (r.count !== 1) throw new ConflictError('La commande vient de changer : rechargez puis recommencez');
      }
      const lignes = await tx.ligneCommandeFournisseur.findMany({ where: { idCommande: c.id }, select: { quantiteCommandee: true, quantiteRecue: true } });
      const complete = lignes.every((l) => l.quantiteRecue >= l.quantiteCommandee);
      const r = await tx.commandeFournisseur.updateMany({
        where: { id: c.id, statut: { in: ['BROUILLON', 'ENVOYEE', 'RECUE_EN_PARTIE'] } },
        data: complete ? { statut: 'RECUE', closeLe: maintenant } : { statut: 'RECUE_EN_PARTIE' },
      });
      if (r.count !== 1) throw new ConflictError('Cette commande vient d etre close');
    },
  });
  return versCommande(await commandeDe(idStructure, id));
}

// ── Retours ──────────────────────────────────────────────────────────────

const RETOUR_INCLUDE = {
  fournisseur: true,
  creePar: { select: { prenom: true, nom: true } },
  structure: { select: { nom: true } },
  lot: { select: { numeroLot: true, stock: { select: { medicament: { select: { libelle: true } } } } } },
} satisfies Prisma.RetourFournisseurInclude;
type Retour = Prisma.RetourFournisseurGetPayload<{ include: typeof RETOUR_INCLUDE }>;

function versRetour(r: Retour): RetourFournisseurView {
  return {
    id: r.id,
    numero: r.numero,
    quantite: r.quantite,
    motif: r.motif,
    valeurGnf: r.valeurGnf,
    creeLe: r.creeLe.toISOString(),
    fournisseur: versFournisseur(r.fournisseur),
    produit: r.lot.stock.medicament.libelle,
    numeroLot: r.lot.numeroLot,
    creePar: r.creePar,
    nomStructure: r.structure.nom,
  };
}

export async function creerRetour(user: JwtPayload, dto: CreerRetourFournisseurDto): Promise<RetourFournisseurView> {
  const idStructure = await officineDe(user);
  const motif = dto.motif?.trim() ?? '';
  if (motif.length < 5 || motif.length > 300) throw new ValidationError('Le motif fait de 5 a 300 caracteres');
  if (!Number.isInteger(dto.quantite) || dto.quantite < 1) throw new ValidationError('La quantite est un entier positif');
  await ficheActive(idStructure, dto.idFournisseur);
  const lot = await prisma.lotStock.findFirst({
    where: { id: dto.idLot, stock: { idStructure } },
    select: { id: true, quantite: true, idStock: true, prixAchatGnf: true, stock: { select: { idMedicament: true } } },
  });
  if (!lot) throw new NotFoundError('Lot introuvable dans votre officine');
  if (dto.quantite > lot.quantite) throw new ValidationError(`Il reste ${lot.quantite} unite(s) dans ce lot`);

  const id = await prisma.$transaction(async (tx) => {
    const l = await tx.lotStock.updateMany({ where: { id: lot.id, quantite: { gte: dto.quantite } }, data: { quantite: { decrement: dto.quantite } } });
    if (l.count !== 1) throw new ConflictError('Le lot vient de changer : rechargez puis recommencez');
    const s = await tx.stock.updateMany({ where: { id: lot.idStock, quantite: { gte: dto.quantite } }, data: { quantite: { decrement: dto.quantite } } });
    if (s.count !== 1) throw new ConflictError('Le stock total ne permet pas ce retour : verifiez les lots');
    const numero = await prochainNumero('RF', tx);
    const retour = await tx.retourFournisseur.create({
      data: {
        numero, quantite: dto.quantite, motif, valeurGnf: dto.quantite * lot.prixAchatGnf,
        idStructure, idFournisseur: dto.idFournisseur, idLot: lot.id, idCreePar: user.userId,
      },
      select: { id: true },
    });
    await tx.mouvementStock.create({
      data: {
        type: 'SORTIE',
        quantite: -dto.quantite,
        reference: retour.id,
        motif: `Retour fournisseur ${numero} : ${motif}`,
        idStructure,
        idMedicament: lot.stock.idMedicament,
        idStock: lot.idStock,
        idLot: lot.id,
        idUtilisateur: user.userId,
      },
    });
    return retour.id;
  });
  return versRetour(await prisma.retourFournisseur.findUniqueOrThrow({ where: { id }, include: RETOUR_INCLUDE }));
}

export async function listerRetours(user: JwtPayload): Promise<RetourFournisseurView[]> {
  const idStructure = await officineDe(user);
  const liste = await prisma.retourFournisseur.findMany({ where: { idStructure }, include: RETOUR_INCLUDE, orderBy: { creeLe: 'desc' }, take: 100 });
  return liste.map(versRetour);
}

export async function retour(user: JwtPayload, id: string): Promise<RetourFournisseurView> {
  const idStructure = await officineDe(user);
  const r = await prisma.retourFournisseur.findFirst({ where: { id, idStructure }, include: RETOUR_INCLUDE });
  if (!r) throw new NotFoundError('Retour introuvable');
  return versRetour(r);
}
