// Les cliniques, lot 8a : le plan de soins (2026-12-06).
//
// **Qui fait quoi.** Le medecin ou la sage-femme ecrit le plan d'un patient
// hospitalise : des medicaments (dose, voie, heures, duree), des soins, des
// consignes. Une ligne ne s'efface jamais : pour la changer, on l'arrete et on
// en ecrit une autre. L'infirmier (et tout soignant) note chaque creneau fait,
// ou pas fait avec un motif ; une prise « si besoin » se note a la demande,
// jamais plus que le maximum du jour. Ce qui est note ne se modifie plus.
//
// **Qui voit.** Les soignants de l'etablissement seulement - jamais l'accueil,
// la caisse ni l'administrateur : c'est du dossier medical. Un metier limite a
// des services ne voit que les patients couches dans ces services.
//
// **Les heures** sont celles de Conakry (UTC).
import type {
  AdministrerSoinDto,
  AjouterLignePlanDto,
  ArreterLignePlanDto,
  CreneauSoinView,
  LignePlanSoinsView,
  PlanSoinsView,
  SoinsAFaireView,
  StatutSejour,
  TypeLignePlan,
  VoieAdministration,
} from '@baobaoheath/shared-types';
import { Prisma, Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { mesPermissions } from './metiers.service';
import { consommerALaPrise } from './stock-soins.service';

const PRESCRIPTEURS: readonly Role[] = [Role.MEDECIN, Role.SAGE_FEMME];
const SOIGNANTS: readonly Role[] = [Role.MEDECIN, Role.SAGE_FEMME, Role.INFIRMIER];
/** Le plan s'ecrit des la decision d'hospitaliser, et vit jusqu'a la sortie validee. */
const STATUTS_PLAN = ['A_INSTALLER', 'EN_COURS', 'SORTIE_DECIDEE'] as const;

const HEURE_MS = 3_600_000;
const JOUR_MS = 24 * HEURE_MS;
/** Un creneau se note au plus tot une heure avant ; il est en retard une heure apres. */
const MARGE_MS = HEURE_MS;
/** Ce que montre le plan : les dernieres 24 heures, les 12 prochaines. */
const PASSE_MS = JOUR_MS;
const AVENIR_MS = 12 * HEURE_MS;

const net = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();

export type Acces = { idStructure: string; idServices: string[] | null };

export async function soignantDe(user: JwtPayload, roles: readonly Role[] = SOIGNANTS): Promise<Acces> {
  if (!roles.includes(user.role as Role)) throw new ForbiddenError('Reserve aux soignants de l etablissement');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
  const { idServices } = await mesPermissions(user.userId);
  return { idStructure: u.idStructure, idServices: idServices && idServices.length ? idServices : null };
}

/** Le perimetre d'un metier : le service du lit occupe, ou celui souhaite avant l'installation. */
export function dansLePerimetre(acces: Acces): Prisma.SejourWhereInput {
  if (!acces.idServices) return {};
  return {
    OR: [
      { mouvements: { some: { fin: null, lit: { chambre: { idService: { in: acces.idServices } } } } } },
      { mouvements: { none: { fin: null } }, idServiceSouhaite: { in: acces.idServices } },
    ],
  };
}

// ── Les creneaux ────────────────────────────────────────────────────────

type LignePourCreneaux = { heures: number[]; siBesoin: boolean; debut: Date; fin: Date | null; arreteeLe: Date | null; type: string };

/** Les creneaux d'une ligne entre deux instants : chaque heure du plan, chaque jour, entre son debut et sa fin. */
export function creneauxEntre(l: LignePourCreneaux, de: Date, a: Date): Date[] {
  if (l.type === 'CONSIGNE' || l.siBesoin || l.heures.length === 0) return [];
  const debut = Math.max(de.getTime(), l.debut.getTime());
  const fins = [a.getTime(), l.fin?.getTime(), l.arreteeLe?.getTime()].filter((x): x is number => x !== undefined);
  const fin = Math.min(...fins);
  const sortie: Date[] = [];
  for (let jour = Math.floor(debut / JOUR_MS) * JOUR_MS; jour < fin; jour += JOUR_MS) {
    for (const h of [...l.heures].sort((x, y) => x - y)) {
      const t = jour + h * HEURE_MS;
      if (t >= debut && t < fin) sortie.push(new Date(t));
    }
  }
  return sortie;
}

export function etatCreneau(t: Date, maintenant: Date): 'EN_RETARD' | 'A_FAIRE' | 'A_VENIR' {
  if (t.getTime() < maintenant.getTime() - MARGE_MS) return 'EN_RETARD';
  if (t.getTime() <= maintenant.getTime() + MARGE_MS) return 'A_FAIRE';
  return 'A_VENIR';
}

const debutDuJour = (d: Date) => new Date(Math.floor(d.getTime() / JOUR_MS) * JOUR_MS);

// ── La lecture ──────────────────────────────────────────────────────────

const SELECTION_LIGNE = {
  id: true, type: true, libelle: true, dose: true, voie: true, heures: true, siBesoin: true, maxParJour: true, debut: true, fin: true,
  idPrescripteur: true, creeLe: true, arreteeLe: true, idArreteePar: true, motifArret: true,
  quantiteParPrise: true, apporteParPatient: true,
} as const;

type LigneLue = Prisma.LignePlanSoinsGetPayload<{ select: typeof SELECTION_LIGNE }> & {
  administrations: { prevueLe: Date | null; statut: string; faiteLe: Date; motif: string | null; idAuteur: string }[];
};

export async function nomsDe(ids: string[]): Promise<Map<string, string>> {
  const uniques = [...new Set(ids)];
  if (!uniques.length) return new Map();
  const u = await prisma.utilisateur.findMany({ where: { id: { in: uniques } }, select: { id: true, prenom: true, nom: true } });
  return new Map(u.map((x) => [x.id, `${x.prenom} ${x.nom}`]));
}

function estActive(l: { arreteeLe: Date | null; fin: Date | null }, maintenant: Date): boolean {
  return !l.arreteeLe && (!l.fin || l.fin.getTime() > maintenant.getTime());
}

function vueLigne(l: LigneLue, maintenant: Date, nom: Map<string, string>): LignePlanSoinsView {
  const parCreneau = new Map(l.administrations.filter((a) => a.prevueLe).map((a) => [a.prevueLe!.getTime(), a]));
  const creneaux: CreneauSoinView[] = creneauxEntre(l, new Date(maintenant.getTime() - PASSE_MS), new Date(maintenant.getTime() + AVENIR_MS))
    .map((t) => {
      const a = parCreneau.get(t.getTime());
      return {
        prevueLe: t.toISOString(),
        etat: a ? (a.statut as 'FAIT' | 'NON_FAIT') : etatCreneau(t, maintenant),
        faiteLe: a?.faiteLe.toISOString() ?? null,
        par: a ? (nom.get(a.idAuteur) ?? '') : null,
        motif: a?.motif ?? null,
      };
    });
  const prises = l.administrations
    .filter((a) => !a.prevueLe && a.statut === 'FAIT' && a.faiteLe.getTime() >= maintenant.getTime() - PASSE_MS)
    .sort((x, y) => y.faiteLe.getTime() - x.faiteLe.getTime());
  const minuit = debutDuJour(maintenant).getTime();
  return {
    id: l.id, type: l.type as TypeLignePlan, quantiteParPrise: l.quantiteParPrise, apporteParPatient: l.apporteParPatient, libelle: l.libelle, dose: l.dose, voie: (l.voie as VoieAdministration | null) ?? null,
    heures: [...l.heures].sort((x, y) => x - y), siBesoin: l.siBesoin, maxParJour: l.maxParJour,
    debut: l.debut.toISOString(), fin: l.fin?.toISOString() ?? null,
    prescripteur: nom.get(l.idPrescripteur) ?? '', creeLe: l.creeLe.toISOString(),
    arreteeLe: l.arreteeLe?.toISOString() ?? null, arreteePar: l.idArreteePar ? (nom.get(l.idArreteePar) ?? '') : null, motifArret: l.motifArret,
    active: estActive(l, maintenant),
    creneaux,
    prisesDuJour: prises.filter((p) => p.faiteLe.getTime() >= minuit).length,
    prises: prises.map((p) => ({ faiteLe: p.faiteLe.toISOString(), par: nom.get(p.idAuteur) ?? '' })),
  };
}

function selectionAdministrations(maintenant: Date) {
  // Un creneau des dernieres 24 heures a pu etre note jusqu'a une heure avant : 48 heures suffisent.
  return {
    where: { faiteLe: { gte: new Date(maintenant.getTime() - 2 * PASSE_MS) } },
    select: { prevueLe: true, statut: true, faiteLe: true, motif: true, idAuteur: true },
  } as const;
}

export async function lirePlan(user: JwtPayload, idSejour: string): Promise<PlanSoinsView> {
  const acces = await soignantDe(user);
  const maintenant = new Date();
  const s = await prisma.sejour.findFirst({
    where: { id: idSejour, idStructure: acces.idStructure, ...dansLePerimetre(acces) },
    select: {
      id: true, numero: true, statut: true,
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
      mouvements: { where: { fin: null }, select: { codeLit: true } },
      lignesPlan: { select: { ...SELECTION_LIGNE, administrations: selectionAdministrations(maintenant) }, orderBy: { creeLe: 'asc' } },
    },
  });
  if (!s) throw new NotFoundError('Hospitalisation introuvable dans votre etablissement');
  const ids = s.lignesPlan.flatMap((l) => [l.idPrescripteur, ...(l.idArreteePar ? [l.idArreteePar] : []), ...l.administrations.map((a) => a.idAuteur)]);
  const nom = await nomsDe(ids);
  return {
    sejour: {
      id: s.id, numero: s.numero, statut: s.statut as StatutSejour,
      patient: { prenom: s.patient.utilisateur.prenom, nom: s.patient.utilisateur.nom },
      lit: s.mouvements[0]?.codeLit ?? null,
    },
    lignes: s.lignesPlan.map((l) => vueLigne(l, maintenant, nom)),
    peutPrescrire: PRESCRIPTEURS.includes(user.role as Role),
  };
}

// ── L'ecriture du plan ──────────────────────────────────────────────────

async function sejourOuvert(acces: Acces, idSejour: string) {
  const s = await prisma.sejour.findFirst({
    where: { id: idSejour, idStructure: acces.idStructure, ...dansLePerimetre(acces) },
    select: { id: true, statut: true },
  });
  if (!s) throw new NotFoundError('Hospitalisation introuvable dans votre etablissement');
  if (!(STATUTS_PLAN as readonly string[]).includes(s.statut)) throw new ConflictError('Cette hospitalisation est terminee : son plan ne change plus');
  return s;
}

export async function ajouterLigne(user: JwtPayload, idSejour: string, dto: AjouterLignePlanDto): Promise<PlanSoinsView> {
  const acces = await soignantDe(user, PRESCRIPTEURS);
  await sejourOuvert(acces, idSejour);
  const siBesoin = dto.siBesoin === true;
  const heures = [...new Set(dto.heures ?? [])].sort((a, b) => a - b);
  if (heures.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) throw new ValidationError('Une heure va de 0 a 23');

  let libelle: string;
  let idMedicament: string | null = null;
  let dose: string | null = net(dto.dose) || null;
  let voie: VoieAdministration | null = dto.voie ?? null;
  if (dto.type === 'MEDICAMENT') {
    if (!dto.idMedicament) throw new ValidationError('Choisissez le medicament dans la liste');
    const m = await prisma.medicament.findUnique({ where: { id: dto.idMedicament }, select: { id: true, libelle: true, dosage: true, forme: true, categorie: true } });
    if (!m || m.categorie !== 'MEDICAMENT') throw new ValidationError('Ce produit n est pas un medicament de la liste');
    if (!dose) throw new ValidationError('Indiquez la dose');
    if (!voie) throw new ValidationError('Indiquez la voie');
    idMedicament = m.id;
    libelle = [m.libelle, m.dosage, m.forme].filter(Boolean).join(' ');
  } else {
    libelle = net(dto.libelle);
    if (libelle.length < 3) throw new ValidationError(dto.type === 'SOIN' ? 'Decrivez le soin' : 'Ecrivez la consigne');
    if (dto.type === 'CONSIGNE') { dose = null; voie = null; }
  }
  if (dto.type === 'CONSIGNE') {
    if (heures.length || siBesoin) throw new ValidationError('Une consigne n a ni heure ni prise a la demande');
  } else if (siBesoin) {
    if (heures.length) throw new ValidationError('Une prise « si besoin » n a pas d heures fixes');
    if (!dto.maxParJour || dto.maxParJour < 1 || dto.maxParJour > 24) throw new ValidationError('Indiquez le nombre de prises au plus par jour');
  } else if (!heures.length) {
    throw new ValidationError('Choisissez au moins une heure, ou « si besoin »');
  }
  const debut = new Date();
  const fin = dto.dureeJours ? new Date(debut.getTime() + dto.dureeJours * JOUR_MS) : null;

  await prisma.lignePlanSoins.create({
    data: {
      idSejour, type: dto.type, idMedicament, libelle: libelle.slice(0, 300), dose: dose?.slice(0, 80) ?? null, voie,
      heures, siBesoin, maxParJour: siBesoin ? dto.maxParJour! : null, debut, fin, idPrescripteur: user.userId,
      // Lot 9b : ce qui sort du stock a chaque prise ; rien pour un soin ou une consigne.
      quantiteParPrise: dto.type === 'MEDICAMENT' ? (dto.quantiteParPrise ?? 1) : 1,
      apporteParPatient: dto.type === 'MEDICAMENT' && dto.apporteParPatient === true,
    },
  });
  logger.info('[PLAN DE SOINS] ligne ajoutee', { idSejour, type: dto.type, parQui: user.userId });
  return lirePlan(user, idSejour);
}

async function ligneDe(acces: Acces, idLigne: string) {
  const l = await prisma.lignePlanSoins.findFirst({
    where: { id: idLigne, sejour: { idStructure: acces.idStructure, ...dansLePerimetre(acces) } },
    select: { ...SELECTION_LIGNE, idSejour: true, idMedicament: true, sejour: { select: { statut: true, idEpisode: true, idStructure: true, idPatient: true } } },
  });
  if (!l) throw new NotFoundError('Ligne du plan introuvable dans votre etablissement');
  if (!(STATUTS_PLAN as readonly string[]).includes(l.sejour.statut)) throw new ConflictError('Cette hospitalisation est terminee : son plan ne change plus');
  return l;
}

export async function arreterLigne(user: JwtPayload, idLigne: string, dto: ArreterLignePlanDto): Promise<PlanSoinsView> {
  const acces = await soignantDe(user, PRESCRIPTEURS);
  const motif = net(dto.motif);
  if (motif.length < 3) throw new ValidationError('Dites pourquoi cette ligne s arrete');
  const l = await ligneDe(acces, idLigne);
  const maj = await prisma.lignePlanSoins.updateMany({
    where: { id: idLigne, arreteeLe: null },
    data: { arreteeLe: new Date(), idArreteePar: user.userId, motifArret: motif.slice(0, 300) },
  });
  if (maj.count !== 1) throw new ConflictError('Cette ligne est deja arretee');
  logger.info('[PLAN DE SOINS] ligne arretee', { idLigne, parQui: user.userId });
  return lirePlan(user, l.idSejour);
}

// ── Les soins notes ─────────────────────────────────────────────────────

export async function administrer(user: JwtPayload, idLigne: string, dto: AdministrerSoinDto): Promise<PlanSoinsView> {
  const acces = await soignantDe(user);
  const l = await ligneDe(acces, idLigne);
  const maintenant = new Date();
  if (l.type === 'CONSIGNE') throw new ValidationError('Une consigne se suit, elle ne se coche pas');
  const motif = net(dto.motif) || null;
  if (dto.statut === 'NON_FAIT' && (!motif || motif.length < 3)) throw new ValidationError('Dites pourquoi ce n est pas fait');

  let prevueLe: Date | null = null;
  if (l.siBesoin) {
    if (dto.prevueLe) throw new ValidationError('Une prise « si besoin » n a pas de creneau');
    if (dto.statut !== 'FAIT') throw new ValidationError('Une prise « si besoin » se note quand elle est donnee');
    if (!estActive(l, maintenant)) throw new ConflictError('Cette ligne est arretee');
    const duJour = await prisma.administrationSoin.count({ where: { idLigne, prevueLe: null, statut: 'FAIT', faiteLe: { gte: debutDuJour(maintenant) } } });
    if (duJour >= (l.maxParJour ?? 0)) throw new ConflictError(`Deja ${duJour} prise(s) aujourd hui : c est le maximum prescrit`);
  } else {
    if (!dto.prevueLe) throw new ValidationError('Indiquez le creneau');
    prevueLe = new Date(dto.prevueLe);
    // Le creneau doit etre l'un de ceux du plan, et pas trop en avance.
    const valide = creneauxEntre(l, new Date(prevueLe.getTime() - 1), new Date(prevueLe.getTime() + 1)).some((t) => t.getTime() === prevueLe!.getTime());
    if (!valide) throw new ValidationError('Ce creneau n est pas dans le plan');
    if (prevueLe.getTime() > maintenant.getTime() + MARGE_MS) throw new ValidationError('Ce creneau est trop loin : notez-le a l heure');
  }

  try {
    await prisma.$transaction(async (tx) => {
      const adm = await tx.administrationSoin.create({
        data: { idLigne, prevueLe, statut: dto.statut, faiteLe: maintenant, motif: motif?.slice(0, 300) ?? null, idAuteur: user.userId },
        select: { id: true },
      });
      // Lot 9b : un medicament de la clinique donne sort du stock et va sur la facture.
      if (dto.statut === 'FAIT' && l.type === 'MEDICAMENT' && l.idMedicament && !l.apporteParPatient) {
        await consommerALaPrise(tx, {
          idAdministration: adm.id,
          ligne: { libelle: l.libelle, idMedicament: l.idMedicament, quantiteParPrise: l.quantiteParPrise },
          sejour: l.sejour,
          idUtilisateur: user.userId,
          maintenant,
        });
      }
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictError('Ce creneau est deja note');
    throw e;
  }
  return lirePlan(user, l.idSejour);
}

// ── Ce qu'il y a a faire, pour l'infirmier ──────────────────────────────

export async function soinsAFaire(user: JwtPayload): Promise<SoinsAFaireView[]> {
  const acces = await soignantDe(user);
  const maintenant = new Date();
  const de = new Date(maintenant.getTime() - PASSE_MS);
  const a = new Date(maintenant.getTime() + MARGE_MS);
  const sejours = await prisma.sejour.findMany({
    where: { idStructure: acces.idStructure, statut: { in: ['EN_COURS', 'SORTIE_DECIDEE'] }, ...dansLePerimetre(acces) },
    select: {
      id: true,
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
      mouvements: { where: { fin: null }, select: { codeLit: true, lit: { select: { chambre: { select: { service: { select: { nom: true } } } } } } } },
      lignesPlan: {
        where: { arreteeLe: null, type: { not: 'CONSIGNE' }, OR: [{ fin: null }, { fin: { gt: de } }] },
        select: { ...SELECTION_LIGNE, administrations: { where: { prevueLe: { gte: de } }, select: { prevueLe: true } } },
      },
    },
    take: 300,
  });
  return sejours.map((s) => {
    const aFaire = s.lignesPlan.flatMap((l) => {
      const notes = new Set(l.administrations.map((x) => x.prevueLe?.getTime()));
      return creneauxEntre(l, de, a)
        .filter((t) => !notes.has(t.getTime()))
        .map((t) => ({
          idLigne: l.id, type: l.type as TypeLignePlan, libelle: l.libelle, dose: l.dose, voie: (l.voie as VoieAdministration | null) ?? null,
          prevueLe: t.toISOString(), etat: etatCreneau(t, maintenant) as 'EN_RETARD' | 'A_FAIRE',
        }));
    }).sort((x, y) => x.prevueLe.localeCompare(y.prevueLe));
    const lit = s.mouvements[0];
    return {
      idSejour: s.id,
      patient: { prenom: s.patient.utilisateur.prenom, nom: s.patient.utilisateur.nom },
      lit: lit?.codeLit ?? null,
      service: lit?.lit.chambre.service?.nom ?? null,
      aFaire,
      siBesoin: s.lignesPlan.filter((l) => l.siBesoin && estActive(l, maintenant)).length,
    };
  }).sort((x, y) => {
    // Les retards d'abord, puis le plus a faire.
    const r = (v: SoinsAFaireView) => v.aFaire.filter((f) => f.etat === 'EN_RETARD').length;
    return r(y) - r(x) || y.aFaire.length - x.aFaire.length || (x.lit ?? '').localeCompare(y.lit ?? '');
  });
}
