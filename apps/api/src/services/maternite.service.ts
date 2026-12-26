// services/maternite.service.ts — A4 (2026-12-26) : la maternite.
//
// Une sage-femme ou un medecin de l'etablissement ouvre le dossier de
// grossesse d'une patiente deja venue chez lui, note chaque visite prenatale
// (mesures, prochaine date), puis l'accouchement et les enfants nes, ou une
// interruption avec un motif. La patiente suit sa grossesse dans son espace.
//
// **Secret medical** : l'accueil et l'administration n'ont aucune route ici.
// Les textes libres (antecedents, observations, complications) sont chiffres.
import type {
  AjouterVisitePrenataleDto,
  AlerteGrossesse,
  EnregistrerAccouchementDto,
  GrossesseResumeView,
  GrossesseView,
  ModeAccouchement,
  NaissanceView,
  OuvrirGrossesseDto,
  SexeNaissance,
  StatutGrossesse,
  VisitePrenataleView,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estPraticien, nomDuPraticien } from '../utils/praticien.util';
import { prochainNumero } from './numero.service';
import { notifierSansBloquer } from './notification.service';

const JOUR_MS = 86_400_000;
/** Le terme prevu : 280 jours apres les dernieres regles. */
export const TERME_JOURS = 280;
/** Au-dela de 44 semaines, la date des dernieres regles est une erreur de saisie. */
const DDR_MAX_JOURS = 44 * 7;
/** Une prochaine visite se donne dans les deux mois. */
const PROCHAINE_MAX_JOURS = 62;

type Praticien = { prenom: string; nom: string; role: string | null };

const SELECTION = {
  id: true, numero: true, idPatient: true, idStructure: true, ddr: true, termePrevu: true, gestite: true, parite: true,
  facteursRisque: true, aRisque: true, statut: true, closeLe: true, modeAccouchement: true, detailFin: true,
  patient: { select: { id: true, idUtilisateur: true, utilisateur: { select: { prenom: true, nom: true } } } },
  structure: { select: { nom: true } },
  ouvertePar: { select: { prenom: true, nom: true, role: true } },
  closePar: { select: { prenom: true, nom: true, role: true } },
  visites: {
    orderBy: { rang: 'asc' as const },
    select: {
      id: true, rang: true, faiteLe: true, semaines: true, poidsKg: true, tensionSystolique: true, tensionDiastolique: true,
      hauteurUterineCm: true, bcf: true, observations: true, prochaineVisite: true, par: { select: { prenom: true, nom: true, role: true } },
    },
  },
  naissances: { orderBy: { rang: 'asc' as const }, select: { rang: true, sexe: true, poidsGrammes: true, apgar1: true, apgar5: true, issue: true } },
};

type LigneVisite = {
  id: string; rang: number; faiteLe: Date; semaines: number; poidsKg: number | null; tensionSystolique: number | null;
  tensionDiastolique: number | null; hauteurUterineCm: number | null; bcf: number | null; observations: string | null;
  prochaineVisite: Date | null; par: Praticien;
};
type Ligne = {
  id: string; numero: string; idPatient: string; idStructure: string; ddr: Date; termePrevu: Date; gestite: number; parite: number;
  facteursRisque: string | null; aRisque: boolean; statut: StatutGrossesse; closeLe: Date | null; modeAccouchement: ModeAccouchement | null;
  detailFin: string | null;
  patient: { id: string; idUtilisateur: string; utilisateur: { prenom: string; nom: string } };
  structure: { nom: string };
  ouvertePar: Praticien; closePar: Praticien | null;
  visites: LigneVisite[];
  naissances: { rang: number; sexe: string; poidsGrammes: number | null; apgar1: number | null; apgar5: number | null; issue: 'VIVANT' | 'MORT_NE' }[];
};

/** AAAA-MM-JJ (UTC : Conakry est a l'heure UTC). */
export function jourIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Minuit UTC du jour donne en AAAA-MM-JJ. */
function lireJour(s: string): Date {
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || jourIso(d) !== s) throw new ValidationError('Date invalide');
  return d;
}

function minuit(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Semaines d'amenorrhee revolues a une date. */
export function semainesAmenorrhee(ddr: Date, le: Date): number {
  return Math.max(0, Math.floor((minuit(le).getTime() - minuit(ddr).getTime()) / (7 * JOUR_MS)));
}

/** Les alertes d'une visite : tension a partir de 140/90, coeur foetal hors 110-160. */
export function alertesVisite(v: { tensionSystolique: number | null; tensionDiastolique: number | null; bcf: number | null; semaines: number }): AlerteGrossesse[] {
  const a: AlerteGrossesse[] = [];
  if ((v.tensionSystolique ?? 0) >= 140 || (v.tensionDiastolique ?? 0) >= 90) a.push('TENSION_ELEVEE');
  if (v.bcf !== null && (v.bcf < 110 || v.bcf > 160)) a.push('BCF_ANORMAL');
  if (v.semaines >= 42) a.push('TERME_DEPASSE');
  return a;
}

/** Les alertes du dossier en cours, aujourd'hui. */
export function alertesDossier(g: Pick<Ligne, 'statut' | 'aRisque' | 'ddr'> & { visites: Pick<LigneVisite, 'tensionSystolique' | 'tensionDiastolique' | 'bcf' | 'semaines' | 'prochaineVisite'>[] }, maintenant: Date): AlerteGrossesse[] {
  if (g.statut !== 'EN_COURS') return [];
  const a = new Set<AlerteGrossesse>();
  if (g.aRisque) a.add('A_RISQUE');
  const derniere = g.visites[g.visites.length - 1];
  if (derniere) for (const x of alertesVisite(derniere)) if (x !== 'TERME_DEPASSE') a.add(x);
  if (semainesAmenorrhee(g.ddr, maintenant) >= 41) a.add('TERME_DEPASSE');
  if (derniere?.prochaineVisite && derniere.prochaineVisite.getTime() < minuit(maintenant).getTime()) a.add('VISITE_EN_RETARD');
  return [...a];
}

function versVisite(v: LigneVisite): VisitePrenataleView {
  return {
    id: v.id, rang: v.rang, faiteLe: v.faiteLe.toISOString(), semaines: v.semaines, poidsKg: v.poidsKg,
    tensionSystolique: v.tensionSystolique, tensionDiastolique: v.tensionDiastolique, hauteurUterineCm: v.hauteurUterineCm,
    bcf: v.bcf, observations: v.observations, prochaineVisite: v.prochaineVisite ? jourIso(v.prochaineVisite) : null,
    par: nomDuPraticien(v.par), alertes: alertesVisite(v),
  };
}

function versResume(g: Ligne, maintenant: Date): GrossesseResumeView {
  const derniere = g.visites[g.visites.length - 1];
  return {
    id: g.id, numero: g.numero,
    patiente: { id: g.patient.id, prenom: g.patient.utilisateur.prenom, nom: g.patient.utilisateur.nom },
    structure: g.structure.nom, ddr: jourIso(g.ddr), termePrevu: jourIso(g.termePrevu),
    semaines: semainesAmenorrhee(g.ddr, g.closeLe ?? maintenant),
    gestite: g.gestite, parite: g.parite, aRisque: g.aRisque, statut: g.statut,
    nombreVisites: g.visites.length,
    derniereVisite: derniere ? derniere.faiteLe.toISOString() : null,
    prochaineVisite: g.statut === 'EN_COURS' && derniere?.prochaineVisite ? jourIso(derniere.prochaineVisite) : null,
    alertes: alertesDossier(g, maintenant),
  };
}

function versVue(g: Ligne, peutModifier: boolean, maintenant: Date): GrossesseView {
  return {
    ...versResume(g, maintenant),
    facteursRisque: g.facteursRisque,
    ouvertePar: nomDuPraticien(g.ouvertePar),
    closeLe: g.closeLe ? g.closeLe.toISOString() : null,
    closePar: g.closePar ? nomDuPraticien(g.closePar) : null,
    modeAccouchement: g.modeAccouchement,
    detailFin: g.detailFin,
    visites: g.visites.map(versVisite),
    naissances: g.naissances.map((n) => ({ ...n, sexe: n.sexe as SexeNaissance })),
    peutModifier: peutModifier && g.statut === 'EN_COURS',
  };
}

/** L'etablissement de la sage-femme ou du medecin. */
async function etablissement(user: JwtPayload): Promise<string> {
  if (!estPraticien(user.role)) throw new ForbiddenError('Reserve aux sages-femmes et aux medecins');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
  return u.idStructure;
}

async function dossierDeLEtablissement(user: JwtPayload, id: string): Promise<{ g: Ligne; idStructure: string }> {
  const idStructure = await etablissement(user);
  const g = (await prisma.grossesse.findUnique({ where: { id }, select: SELECTION })) as Ligne | null;
  if (!g || g.idStructure !== idStructure) throw new NotFoundError('Dossier introuvable');
  return { g, idStructure };
}

async function relire(id: string): Promise<Ligne> {
  return (await prisma.grossesse.findUnique({ where: { id }, select: SELECTION })) as Ligne;
}

/** Les dossiers en cours de l'etablissement, ceux qui demandent l'attention d'abord. */
export async function grossessesEnCours(user: JwtPayload, maintenant: Date = new Date()): Promise<GrossesseResumeView[]> {
  const idStructure = await etablissement(user);
  const lignes = (await prisma.grossesse.findMany({
    where: { idStructure, statut: 'EN_COURS' },
    select: SELECTION,
    orderBy: { termePrevu: 'asc' },
    take: 500,
  })) as Ligne[];
  const vues = lignes.map((g) => versResume(g, maintenant));
  return vues.sort((a, b) => (b.alertes.length > 0 ? 1 : 0) - (a.alertes.length > 0 ? 1 : 0));
}

export async function dossier(user: JwtPayload, id: string, maintenant: Date = new Date()): Promise<GrossesseView> {
  const { g } = await dossierDeLEtablissement(user, id);
  return versVue(g, true, maintenant);
}

/** Les dossiers de la patiente connectee, du plus recent au plus ancien. */
export async function mesGrossesses(user: JwtPayload, maintenant: Date = new Date()): Promise<GrossesseView[]> {
  if (user.role !== 'PATIENT') throw new ForbiddenError('Reserve a la patiente');
  const lignes = (await prisma.grossesse.findMany({
    where: { patient: { idUtilisateur: user.userId } },
    select: SELECTION,
    orderBy: { creeLe: 'desc' },
    take: 20,
  })) as Ligne[];
  return lignes.map((g) => versVue(g, false, maintenant));
}

export async function ouvrirGrossesse(user: JwtPayload, dto: OuvrirGrossesseDto, maintenant: Date = new Date()): Promise<GrossesseView> {
  const idStructure = await etablissement(user);
  const patient = await prisma.patientProfile.findUnique({ where: { id: dto.idPatient }, select: { id: true, sexe: true } });
  if (!patient) throw new NotFoundError('Patiente introuvable');
  if (patient.sexe !== 'F') throw new ValidationError('Le dossier de grossesse est reserve a une patiente');
  // Seulement une patiente deja venue ici : le dossier suit une visite.
  const venue = await prisma.episodeSoins.findFirst({ where: { idPatient: patient.id, idStructure }, select: { id: true } });
  if (!venue) throw new ForbiddenError("Cette patiente n'est jamais venue dans votre etablissement : ouvrez d'abord sa visite a l'accueil");
  if (dto.parite >= dto.gestite) throw new ValidationError('La parite est inferieure a la gestite (cette grossesse compte)');

  const ddr = lireJour(dto.ddr);
  const age = (minuit(maintenant).getTime() - ddr.getTime()) / JOUR_MS;
  if (age < 0) throw new ValidationError('La date des dernieres regles est dans le futur');
  if (age > DDR_MAX_JOURS) throw new ValidationError('La date des dernieres regles remonte a plus de 44 semaines');
  const termePrevu = new Date(ddr.getTime() + TERME_JOURS * JOUR_MS);

  const deja = await prisma.grossesse.findFirst({ where: { idPatient: patient.id, idStructure, statut: 'EN_COURS' }, select: { numero: true } });
  if (deja) throw new ConflictError(`Un dossier est deja en cours pour cette patiente (${deja.numero})`);

  const facteurs = dto.facteursRisque?.trim() || null;
  const cree = await prisma.$transaction(async (tx) => {
    const numero = await prochainNumero('GR', tx);
    return tx.grossesse.create({
      data: {
        numero, idPatient: patient.id, idStructure, idOuvertePar: user.userId, ddr, termePrevu,
        gestite: dto.gestite, parite: dto.parite, facteursRisque: facteurs, aRisque: dto.aRisque ?? false,
      },
      select: { id: true },
    });
  });
  return versVue(await relire(cree.id), true, maintenant);
}

export async function ajouterVisite(user: JwtPayload, id: string, dto: AjouterVisitePrenataleDto, maintenant: Date = new Date()): Promise<GrossesseView> {
  const { g } = await dossierDeLEtablissement(user, id);
  if (g.statut !== 'EN_COURS') throw new ConflictError('Ce dossier est clos');
  const vide = [dto.poidsKg, dto.tensionSystolique, dto.tensionDiastolique, dto.hauteurUterineCm, dto.bcf].every((x) => x === undefined) && !dto.observations?.trim();
  if (vide) throw new ValidationError('Notez au moins une mesure ou une observation');
  if ((dto.tensionSystolique === undefined) !== (dto.tensionDiastolique === undefined)) throw new ValidationError('La tension se note avec ses deux chiffres');
  if (dto.tensionSystolique !== undefined && dto.tensionDiastolique !== undefined && dto.tensionDiastolique >= dto.tensionSystolique) {
    throw new ValidationError('La tension diastolique est inferieure a la systolique');
  }
  let prochaine: Date | null = null;
  if (dto.prochaineVisite) {
    prochaine = lireJour(dto.prochaineVisite);
    const ecart = (prochaine.getTime() - minuit(maintenant).getTime()) / JOUR_MS;
    if (ecart < 1 || ecart > PROCHAINE_MAX_JOURS) throw new ValidationError('La prochaine visite se donne entre demain et deux mois');
  }
  const semaines = semainesAmenorrhee(g.ddr, maintenant);
  if (semaines > 45) throw new ValidationError('Plus de 45 semaines : verifiez la date des dernieres regles');

  try {
    await prisma.visitePrenatale.create({
      data: {
        idGrossesse: g.id, rang: g.visites.length + 1, faiteLe: maintenant, semaines,
        poidsKg: dto.poidsKg ?? null, tensionSystolique: dto.tensionSystolique ?? null, tensionDiastolique: dto.tensionDiastolique ?? null,
        hauteurUterineCm: dto.hauteurUterineCm ?? null, bcf: dto.bcf ?? null, observations: dto.observations?.trim() || null,
        prochaineVisite: prochaine, idPar: user.userId,
      },
    });
  } catch (e: unknown) {
    // Deux visites notees en meme temps : la seconde se rejoue.
    if ((e as { code?: string }).code === 'P2002') throw new ConflictError('Une autre visite vient d etre notee : rechargez le dossier');
    throw e;
  }

  await notifierSansBloquer({
    idUtilisateur: g.patient.idUtilisateur,
    type: 'SUIVI_GROSSESSE',
    titre: 'Visite prénatale notée',
    contenu: prochaine ? `Votre prochaine visite : le ${prochaine.toLocaleDateString('fr-FR', { timeZone: 'UTC' })}.` : 'Votre suivi de grossesse est à jour.',
    lienAction: '/patient/grossesse',
    metadonnees: { idGrossesse: g.id },
  });
  return versVue(await relire(g.id), true, maintenant);
}

export async function enregistrerAccouchement(user: JwtPayload, id: string, dto: EnregistrerAccouchementDto, maintenant: Date = new Date()): Promise<GrossesseView> {
  const { g } = await dossierDeLEtablissement(user, id);
  if (g.statut !== 'EN_COURS') throw new ConflictError('Ce dossier est clos');
  const le = new Date(dto.le);
  if (Number.isNaN(le.getTime())) throw new ValidationError('Date invalide');
  if (le.getTime() > maintenant.getTime() + 5 * 60_000) throw new ValidationError("L'accouchement ne se note pas a l'avance");
  if (semainesAmenorrhee(g.ddr, le) < 22) throw new ValidationError('Avant 22 semaines, notez une interruption de grossesse');
  const naissances: NaissanceView[] = dto.naissances.map((n, i) => ({
    rang: i + 1, sexe: n.sexe, poidsGrammes: n.poidsGrammes ?? null, apgar1: n.apgar1 ?? null, apgar5: n.apgar5 ?? null, issue: n.issue,
  }));

  const pris = await prisma.$transaction(async (tx) => {
    const r = await tx.grossesse.updateMany({
      where: { id: g.id, statut: 'EN_COURS' },
      data: { statut: 'ACCOUCHEE', closeLe: le, idClosePar: user.userId, modeAccouchement: dto.mode, detailFin: dto.complications?.trim() || null },
    });
    if (r.count === 0) return false;
    await tx.naissance.createMany({ data: naissances.map((n) => ({ idGrossesse: g.id, ...n })) });
    return true;
  });
  if (!pris) throw new ConflictError('Ce dossier vient d etre clos');

  await notifierSansBloquer({
    idUtilisateur: g.patient.idUtilisateur,
    type: 'SUIVI_GROSSESSE',
    titre: 'Accouchement enregistré',
    contenu: 'Votre dossier de grossesse est à jour dans votre espace.',
    lienAction: '/patient/grossesse',
    metadonnees: { idGrossesse: g.id },
  });
  return versVue(await relire(g.id), true, maintenant);
}

export async function interrompreGrossesse(user: JwtPayload, id: string, motif: string, maintenant: Date = new Date()): Promise<GrossesseView> {
  const { g } = await dossierDeLEtablissement(user, id);
  if (g.statut !== 'EN_COURS') throw new ConflictError('Ce dossier est clos');
  const r = await prisma.grossesse.updateMany({
    where: { id: g.id, statut: 'EN_COURS' },
    data: { statut: 'INTERROMPUE', closeLe: maintenant, idClosePar: user.userId, detailFin: motif.trim() },
  });
  if (r.count === 0) throw new ConflictError('Ce dossier vient d etre clos');
  return versVue(await relire(g.id), true, maintenant);
}
