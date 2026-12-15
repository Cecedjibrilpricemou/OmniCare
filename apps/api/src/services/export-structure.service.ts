// services/export-structure.service.ts — les donnees de la structure, en
// fichiers CSV (lot C des parametres, 2026-12-15).
//
// Le responsable (directeur, titulaire, assureur) telecharge, rubrique par
// rubrique, ce que sa structure a saisi : son personnel, ses tarifs, ses
// clotures de caisse, ses connexions, et pour une officine son stock et ses
// lots. Un fichier par rubrique, que tout tableur ouvre (point-virgule, BOM).
//
// **Aucun contenu medical** : ni patient, ni diagnostic, ni ordonnance, ni
// note. **Jamais de mot de passe** ni d'empreinte. Un export trop large est
// refuse, jamais tronque en silence : on conclurait d'une absence de ligne
// qu'il ne s'est rien passe. Chaque export va au journal d'audit.
import { RUBRIQUES_EXPORT_STRUCTURE, type RubriqueExportStructure } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { enCsv } from '../utils/csv';
import { decrireAppareil } from '../utils/appareil';
import { NotFoundError, ValidationError } from '../utils/app-error';
import { MAX_LIGNES_EXPORT } from './journal.service';
import { personnelDe, structureDuResponsable } from './responsable-structure';

const TYPES_DE_SOIN: readonly string[] = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'];

/** Les rubriques d'une structure de ce type. */
export function rubriquesPour(type: string): RubriqueExportStructure[] {
  if (TYPES_DE_SOIN.includes(type)) return ['personnel', 'tarifs', 'caisse', 'connexions'];
  if (type === 'PHARMACIE') return ['personnel', 'caisse', 'stock', 'lots', 'connexions'];
  return ['personnel', 'connexions'];
}

/** Les rubriques datees : la periode les borne. */
const DATEES: readonly RubriqueExportStructure[] = ['caisse', 'connexions'];
const JOUR_MS = 24 * 60 * 60 * 1000;
/** Une periode d'un an au plus ; trente jours sans precision. */
const PERIODE_MAX_JOURS = 366;
const PERIODE_DEFAUT_JOURS = 30;

export interface Periode { du: string; au: string }

/** La periode demandee, bornee ; `au` est inclus (heure de Conakry = UTC). */
export function periodeExport(du: string | undefined, au: string | undefined, maintenant = new Date()): { debut: Date; fin: Date; periode: Periode } {
  const jour = (d: Date) => d.toISOString().slice(0, 10);
  const auJour = au ?? jour(maintenant);
  const duJour = du ?? jour(new Date(Date.parse(`${auJour}T00:00:00Z`) - (PERIODE_DEFAUT_JOURS - 1) * JOUR_MS));
  const debut = new Date(`${duJour}T00:00:00Z`);
  const fin = new Date(Date.parse(`${auJour}T00:00:00Z`) + JOUR_MS);
  if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime())) throw new ValidationError('Dates illisibles');
  if (debut >= fin) throw new ValidationError('La date de début doit précéder la date de fin');
  if ((fin.getTime() - debut.getTime()) / JOUR_MS > PERIODE_MAX_JOURS) {
    throw new ValidationError('Une période d’un an au plus');
  }
  return { debut, fin, periode: { du: duJour, au: auJour } };
}

/** Refuser plutot que tronquer. Les requetes lisent une ligne de plus que la limite. */
function borne<T>(lignes: T[]): T[] {
  if (lignes.length > MAX_LIGNES_EXPORT) {
    throw new ValidationError(
      `L’export dépasse ${MAX_LIGNES_EXPORT.toLocaleString('fr-FR')} lignes : choisissez une période plus courte.`,
    );
  }
  return lignes;
}
const TAKE = MAX_LIGNES_EXPORT + 1;

const nomDe = (u: { prenom: string; nom: string } | null | undefined) => (u ? `${u.prenom} ${u.nom}`.trim() : '');

async function lignesPersonnel(idStructure: string) {
  const comptes = borne(await prisma.utilisateur.findMany({
    where: personnelDe(idStructure),
    orderBy: [{ nom: 'asc' }, { prenom: 'asc' }],
    take: TAKE,
    select: {
      prenom: true, nom: true, role: true, email: true, telephone: true, estActif: true, creeLe: true, derniereConnexion: true,
      pharmacienProfile: { select: { roleOfficine: true } },
    },
  }));
  return enCsv(
    ['Prénom', 'Nom', 'Rôle', 'Rôle à l’officine', 'E-mail', 'Téléphone', 'Actif', 'Créé le', 'Dernière connexion'],
    comptes.map((c) => [c.prenom, c.nom, c.role, c.pharmacienProfile?.roleOfficine ?? '', c.email ?? '', c.telephone,
      c.estActif ? 'oui' : 'non', c.creeLe, c.derniereConnexion]),
  );
}

async function lignesTarifs(idStructure: string) {
  const actes = borne(await prisma.acteTarife.findMany({
    where: { idStructure },
    orderBy: [{ categorie: 'asc' }, { libelle: 'asc' }],
    take: TAKE,
    select: { libelle: true, categorie: true, specialite: true, prixGnf: true, actif: true, proposeEnLigne: true },
  }));
  return enCsv(
    ['Acte', 'Catégorie', 'Spécialité', 'Prix (GNF)', 'Actif', 'Proposé en ligne'],
    actes.map((a) => [a.libelle, a.categorie, a.specialite ?? '', a.prixGnf, a.actif ? 'oui' : 'non', a.proposeEnLigne ? 'oui' : 'non']),
  );
}

async function lignesCaisse(idStructure: string, debut: Date, fin: Date) {
  const sessions = borne(await prisma.sessionCaisse.findMany({
    where: { idStructure, ouverteLe: { gte: debut, lt: fin } },
    orderBy: { ouverteLe: 'asc' },
    take: TAKE,
    select: {
      ouverteLe: true, clotureeLe: true, statut: true, montantOuvertureGnf: true, montantEspecesEncaisseGnf: true,
      montantOrangeMoneyGnf: true, montantMtnMomoGnf: true, montantTheoriqueGnf: true, montantCompteGnf: true, ecartGnf: true,
      motifEcart: true, nombreVentesPayees: true, nombreVentesEnAttente: true, nombreVentesAnnulees: true,
      utilisateur: { select: { prenom: true, nom: true } },
    },
  }));
  return enCsv(
    ['Ouverte le', 'Clôturée le', 'Caissier', 'Statut', 'Fond d’ouverture (GNF)', 'Espèces (GNF)', 'Orange Money (GNF)', 'MTN MoMo (GNF)',
      'Attendu (GNF)', 'Compté (GNF)', 'Écart (GNF)', 'Motif de l’écart', 'Ventes payées', 'Ventes en attente', 'Ventes annulées'],
    sessions.map((s) => [s.ouverteLe, s.clotureeLe, nomDe(s.utilisateur), s.statut, s.montantOuvertureGnf, s.montantEspecesEncaisseGnf,
      s.montantOrangeMoneyGnf, s.montantMtnMomoGnf, s.montantTheoriqueGnf, s.montantCompteGnf, s.ecartGnf, s.motifEcart ?? '',
      s.nombreVentesPayees, s.nombreVentesEnAttente, s.nombreVentesAnnulees]),
  );
}

async function lignesConnexions(idStructure: string, debut: Date, fin: Date) {
  const evenements = borne(await prisma.evenementConnexion.findMany({
    where: { idStructure, creeLe: { gte: debut, lt: fin } },
    orderBy: { creeLe: 'asc' },
    take: TAKE,
    select: { creeLe: true, type: true, ipAdresse: true, userAgent: true, utilisateur: { select: { prenom: true, nom: true, role: true } } },
  }));
  return enCsv(
    ['Date', 'Événement', 'Compte', 'Rôle', 'Adresse IP', 'Navigateur', 'Système'],
    evenements.map((e) => {
      const a = decrireAppareil(e.userAgent);
      return [e.creeLe, e.type, nomDe(e.utilisateur), e.utilisateur?.role ?? '', e.ipAdresse ?? '', a.navigateur ?? '', a.systeme ?? ''];
    }),
  );
}

const PRODUIT = { libelle: true, dci: true, forme: true, dosage: true } as const;

async function lignesStock(idStructure: string) {
  const stocks = borne(await prisma.stock.findMany({
    where: { idStructure },
    orderBy: { medicament: { libelle: 'asc' } },
    take: TAKE,
    select: {
      quantite: true, seuilAlerte: true, unite: true, prixVenteGnf: true, margeGnf: true, codeBarres: true, emplacement: true,
      conserverAuFroid: true, medicament: { select: PRODUIT }, rayon: { select: { nom: true } },
    },
  }));
  return enCsv(
    ['Produit', 'DCI', 'Forme', 'Dosage', 'Quantité', 'Seuil d’alerte', 'Unité', 'Prix de vente (GNF)', 'Marge (GNF)', 'Code-barres', 'Rayon', 'Emplacement', 'Au froid'],
    stocks.map((s) => [s.medicament.libelle, s.medicament.dci ?? '', s.medicament.forme ?? '', s.medicament.dosage ?? '', s.quantite, s.seuilAlerte,
      s.unite, s.prixVenteGnf, s.margeGnf, s.codeBarres ?? '', s.rayon?.nom ?? '', s.emplacement ?? '', s.conserverAuFroid ? 'oui' : 'non']),
  );
}

async function lignesLots(idStructure: string) {
  const lots = borne(await prisma.lotStock.findMany({
    where: { stock: { idStructure } },
    orderBy: [{ datePeremption: 'asc' }],
    take: TAKE,
    select: {
      numeroLot: true, quantite: true, quantiteRecue: true, datePeremption: true, prixAchatGnf: true, creeLe: true,
      stock: { select: { medicament: { select: PRODUIT } } },
    },
  }));
  return enCsv(
    ['Produit', 'DCI', 'Forme', 'Dosage', 'N° de lot', 'Quantité restante', 'Quantité reçue', 'Péremption', 'Prix d’achat (GNF)', 'Reçu le'],
    lots.map((l) => {
      const p = l.stock.medicament;
      return [p.libelle, p.dci ?? '', p.forme ?? '', p.dosage ?? '', l.numeroLot ?? '', l.quantite, l.quantiteRecue,
        l.datePeremption ? l.datePeremption.toISOString().slice(0, 10) : '', l.prixAchatGnf, l.creeLe];
    }),
  );
}

async function structureEtType(user: JwtPayload): Promise<{ idStructure: string; type: string }> {
  const idStructure = await structureDuResponsable(user);
  const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { type: true } });
  if (!s) throw new NotFoundError('Structure introuvable');
  return { idStructure, type: s.type };
}

/** Ce que la structure peut exporter. */
export async function rubriquesExport(user: JwtPayload): Promise<{ rubriques: RubriqueExportStructure[]; maxLignes: number }> {
  const { type } = await structureEtType(user);
  return { rubriques: rubriquesPour(type), maxLignes: MAX_LIGNES_EXPORT };
}

/** Le fichier d'une rubrique, et son nom. */
export async function exporterRubrique(
  user: JwtPayload,
  rubrique: string,
  du?: string,
  au?: string,
): Promise<{ contenu: string; nomFichier: string }> {
  if (!(RUBRIQUES_EXPORT_STRUCTURE as readonly string[]).includes(rubrique)) throw new NotFoundError('Rubrique inconnue');
  const r = rubrique as RubriqueExportStructure;
  const { idStructure, type } = await structureEtType(user);
  if (!rubriquesPour(type).includes(r)) throw new NotFoundError('Rubrique inconnue pour cette structure');

  const datee = DATEES.includes(r);
  const { debut, fin, periode } = periodeExport(du, au);
  let contenu: string;
  switch (r) {
    case 'personnel': contenu = await lignesPersonnel(idStructure); break;
    case 'tarifs': contenu = await lignesTarifs(idStructure); break;
    case 'caisse': contenu = await lignesCaisse(idStructure, debut, fin); break;
    case 'connexions': contenu = await lignesConnexions(idStructure, debut, fin); break;
    case 'stock': contenu = await lignesStock(idStructure); break;
    case 'lots': contenu = await lignesLots(idStructure); break;
  }
  // Une ligne d'en-tete, puis une par enregistrement (fins de ligne CRLF).
  const lignes = contenu.split('\r\n').length - 2;
  await prisma.journalAudit.create({
    data: {
      action: 'EXPORT_DONNEES_STRUCTURE', ressource: 'structures', idRessource: idStructure, idUtilisateur: user.userId,
      metadonnees: { rubrique: r, lignes, ...(datee ? periode : {}) },
    },
  });
  const jour = new Date().toISOString().slice(0, 10);
  const nomFichier = datee ? `${r}-${periode.du}-au-${periode.au}.csv` : `${r}-${jour}.csv`;
  return { contenu, nomFichier };
}
