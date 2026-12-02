// Le bon de remise d'une livraison (EF-10-06, 2026-11-30).
//
// Quand le taxi-moto vient chercher le colis, la pharmacie imprime un bon et
// le lui remet avec le sachet. Le bon porte un QR code et un code a six
// chiffres. A l'arrivee, **le client scanne le QR code depuis son compte**
// (ou tape le code) : c'est la preuve qu'il a recu sa commande. La pharmacie
// et le livreur sont prevenus, la commande se clot.
//
// Ce que ce fichier tient :
//   - le scan ne vaut que **depuis le compte du patient de la commande** : le
//     livreur, ou quiconque trouve le papier, ne peut pas clore a sa place ;
//   - le QR code ne contient ni le numero de commande ni rien de medical : un
//     jeton aleatoire, a usage unique. On n'en garde que l'empreinte, comme
//     pour le code ; reimprimer le bon en emet un nouveau, l'ancien ne vaut
//     plus ;
//   - le code a six chiffres se tente cinq fois, pas plus : au-dela, le QR
//     code ou la pharmacie ;
//   - au scan, le client dit « tout recu » ou « il y a un probleme » : un
//     probleme previent la pharmacie et ne clot rien ;
//   - si le client ne peut ni scanner ni taper le code, c'est la pharmacie qui
//     confirme, avec un motif.
import { createHash, randomBytes, randomInt } from 'crypto';
import { Role, StatutCommande, StatutCourse } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { notifierSansBloquer } from './notification.service';
import type { JwtPayload } from '../types/auth.types';
import { EFFACER_POSITION_LIVREUR } from './suivi-trajet.service';
import type { BonDeRemiseView, ConfirmerReceptionDto, ReceptionView } from '@baobaoheath/shared-types';

export const TENTATIVES_CODE_MAX = 5;
const MOTIF_MIN = 10;

const empreinte = (texte: string) => createHash('sha256').update(texte).digest('hex');
/** Le code est court : on le sale de l'identifiant de la course. */
const empreinteCode = (idCourse: string, code: string) => empreinte(`${idCourse}:${code}`);

/** Le lien du QR code : il ouvre la plateforme, qui demande au client de se connecter. */
export function lienReception(jeton: string): string {
  return `${env.FRONTEND_URL.replace(/\/+$/, '')}/patient/reception?j=${encodeURIComponent(jeton)}`;
}

/** Le jeton d'un lien de reception, ou le texte tel quel s'il n'est pas un lien. */
export function jetonDe(texteScanne: string): string {
  const brut = (texteScanne ?? '').trim();
  try {
    const url = new URL(brut);
    return url.searchParams.get('j') ?? brut;
  } catch {
    return brut;
  }
}

async function pharmacienDeLaCourse(user: JwtPayload, idCourse: string) {
  if (user.role !== Role.PHARMACIEN) throw new ForbiddenError('Reserve a la pharmacie');
  const [agent, course] = await Promise.all([
    prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } }),
    prisma.course.findUnique({
      where: { id: idCourse },
      select: {
        id: true, numero: true, statut: true,
        commande: {
          select: {
            id: true, numero: true, idPharmacie: true,
            _count: { select: { lignes: true } },
            ordonnance: { select: { consultation: { select: { patient: { select: { utilisateur: { select: { prenom: true } } } } } } } },
          },
        },
      },
    }),
  ]);
  if (!course) throw new NotFoundError('Course non trouvee');
  if (!agent?.idStructure || course.commande.idPharmacie !== agent.idStructure) {
    throw new ForbiddenError('Cette course ne concerne pas votre pharmacie');
  }
  return course;
}

/**
 * Emettre (ou reemettre) le bon de remise, au moment de donner le colis au
 * livreur. Le jeton et le code ne sont rendus qu'ici, une fois : la base n'en
 * garde que les empreintes.
 */
export async function emettreBonDeRemise(user: JwtPayload, idCourse: string): Promise<BonDeRemiseView> {
  const course = await pharmacienDeLaCourse(user, idCourse);
  if (course.statut !== StatutCourse.ATTRIBUEE && course.statut !== StatutCourse.EN_COURS) {
    throw new ValidationError('Le bon de remise s imprime quand un livreur a ete choisi, avant la livraison');
  }

  const jeton = randomBytes(24).toString('base64url');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await prisma.course.update({
    where: { id: idCourse },
    data: {
      jetonRemiseHash: empreinte(jeton),
      codeRemiseHash: empreinteCode(idCourse, code),
      tentativesCodeRemise: 0,
    },
  });
  logger.info('[REMISE] bon de remise emis', { idCourse, parQui: user.userId });

  return {
    idCourse,
    numeroCommande: course.commande.numero,
    // Le prenom seul, et le nombre d'articles : le papier voyage a moto et
    // peut se perdre. Le nom des medicaments reste sur la facture, dans le
    // sachet ferme.
    prenomClient: course.commande.ordonnance.consultation?.patient.utilisateur.prenom ?? '',
    nombreArticles: course.commande._count.lignes,
    lien: lienReception(jeton),
    code,
  };
}

type CourseAConfirmer = {
  id: string; numero: string; statut: StatutCourse; idLivreur: string | null;
  codeRemiseHash: string | null; tentativesCodeRemise: number;
  commande: { id: string; numero: string; idPharmacie: string | null; idPatientUtilisateur: string | null };
};

const SELECTION_COURSE = {
  id: true, numero: true, statut: true, idLivreur: true, codeRemiseHash: true, tentativesCodeRemise: true,
  livreur: { select: { idUtilisateur: true } },
  commande: {
    select: {
      id: true, numero: true, idPharmacie: true,
      ordonnance: { select: { consultation: { select: { patient: { select: { idUtilisateur: true } } } } } },
    },
  },
} as const;

async function lireCourse(where: { id: string } | { jetonRemiseHash: string }) {
  const c = await prisma.course.findUnique({ where, select: SELECTION_COURSE });
  if (!c) return null;
  return {
    ...c,
    idLivreurUtilisateur: c.livreur?.idUtilisateur ?? null,
    commande: {
      id: c.commande.id, numero: c.commande.numero, idPharmacie: c.commande.idPharmacie,
      idPatientUtilisateur: c.commande.ordonnance.consultation?.patient.idUtilisateur ?? null,
    },
  };
}

/** Clore la course et la commande : un seul gagnant, et rien si l'etat a change. */
async function clore(
  course: CourseAConfirmer,
  par: 'QR' | 'CODE' | 'PHARMACIE' | 'DECLARATION',
  extra: { motif?: string; idAuteur?: string } = {},
) {
  const maintenant = new Date();
  await prisma.$transaction(async (tx) => {
    const majCourse = await tx.course.updateMany({
      where: { id: course.id, statut: StatutCourse.EN_COURS },
      data: {
        statut: StatutCourse.LIVREE, livreeLe: maintenant, receptionConfirmeePar: par,
        ...(extra.motif ? { motifReceptionPharmacie: extra.motif } : {}),
        ...(extra.idAuteur ? { idReceptionConfirmeePar: extra.idAuteur } : {}),
        // Le bon ne sert plus : on l'efface, pour qu'un second scan ne trouve rien.
        jetonRemiseHash: null, codeRemiseHash: null,
        // EF-10-10 : la position du livreur ne sert plus.
        ...EFFACER_POSITION_LIVREUR,
      },
    });
    if (majCourse.count !== 1) throw new ConflictError('La course a change avant la confirmation');
    const majCommande = await tx.commande.updateMany({
      where: { id: course.commande.id, statut: StatutCommande.RETIREE },
      data: { statut: StatutCommande.CLOTUREE, clotureeLe: maintenant },
    });
    if (majCommande.count !== 1) throw new ConflictError('La commande ne peut pas etre cloturee dans son etat actuel');
  });
}

async function pharmaciensDe(idPharmacie: string | null): Promise<string[]> {
  if (!idPharmacie) return [];
  const agents = await prisma.utilisateur.findMany({
    where: { idStructure: idPharmacie, role: Role.PHARMACIEN, estActif: true },
    select: { id: true },
  });
  return agents.map((a) => a.id);
}

async function prevenirReception(course: CourseAConfirmer & { idLivreurUtilisateur: string | null }, par: string) {
  const heure = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Conakry' });
  const destinataires = [...(await pharmaciensDe(course.commande.idPharmacie))];
  await Promise.all(destinataires.map((id) => notifierSansBloquer({
    idUtilisateur: id,
    type: 'COMMANDE_RECUE',
    titre: 'Commande livree',
    contenu: par === 'PHARMACIE'
      ? `La commande ${course.commande.numero} est close : remise confirmee par la pharmacie, a ${heure}.`
      : `Le client a confirme la reception de la commande ${course.commande.numero}, a ${heure}.`,
    lienAction: '/pharmacien/commandes',
    metadonnees: { idCourse: course.id, idCommande: course.commande.id, par },
  })));
  if (course.idLivreurUtilisateur) {
    await notifierSansBloquer({
      idUtilisateur: course.idLivreurUtilisateur,
      type: 'COMMANDE_RECUE',
      titre: 'Livraison confirmee',
      contenu: `La course ${course.numero} est terminee : le client a bien recu sa commande.`,
      lienAction: '/livreur/courses',
      metadonnees: { idCourse: course.id },
    });
  }
}

/**
 * Le patient confirme la reception : par le QR code du bon (jeton), ou par
 * le code a six chiffres (avec la course). « Tout recu » clot ; « probleme »
 * previent la pharmacie et ne clot rien.
 */
export async function confirmerReception(user: JwtPayload, dto: ConfirmerReceptionDto): Promise<ReceptionView> {
  if (user.role !== Role.PATIENT) throw new ForbiddenError('Reserve au patient de la commande');

  let course: Awaited<ReturnType<typeof lireCourse>>;
  let par: 'QR' | 'CODE';
  if (dto.jeton) {
    par = 'QR';
    course = await lireCourse({ jetonRemiseHash: empreinte(jetonDe(dto.jeton)) });
    // Un jeton inconnu ne dit rien de plus : ni s'il a existe, ni pour qui.
    if (!course) throw new ValidationError('Ce QR code n est pas, ou plus, valable. Demandez a la pharmacie de reimprimer le bon.');
  } else if (dto.idCourse && dto.code) {
    par = 'CODE';
    course = await lireCourse({ id: dto.idCourse });
    if (!course) throw new NotFoundError('Course non trouvee');
  } else {
    throw new ValidationError('Scannez le QR code du bon, ou tapez son code a six chiffres');
  }

  // **Le compte du patient de la commande, et lui seul.**
  if (course.commande.idPatientUtilisateur !== user.userId) {
    throw new ForbiddenError('Cette livraison ne vous est pas destinee');
  }
  if (course.statut === StatutCourse.LIVREE) {
    return { idCourse: course.id, statut: 'LIVREE', numeroCommande: course.commande.numero, dejaConfirmee: true };
  }
  if (course.statut !== StatutCourse.EN_COURS) {
    throw new ValidationError('Le colis n a pas encore ete remis au livreur');
  }

  if (par === 'CODE') {
    if (!course.codeRemiseHash) throw new ValidationError('Aucun bon de remise n a ete imprime pour cette livraison');
    if (course.tentativesCodeRemise >= TENTATIVES_CODE_MAX) {
      throw new ForbiddenError('Trop d essais : scannez le QR code du bon, ou demandez a la pharmacie de confirmer.');
    }
    if (empreinteCode(course.id, String(dto.code).trim()) !== course.codeRemiseHash) {
      await prisma.course.update({ where: { id: course.id }, data: { tentativesCodeRemise: { increment: 1 } } });
      const restants = TENTATIVES_CODE_MAX - course.tentativesCodeRemise - 1;
      throw new ValidationError(`Code incorrect. ${restants} essai(s) restant(s).`);
    }
  }

  if (dto.resultat === 'PROBLEME') {
    const detail = (dto.detail ?? '').trim();
    if (detail.length < 5) throw new ValidationError('Dites en quelques mots ce qui ne va pas');
    await prisma.course.update({
      where: { id: course.id },
      data: { problemeReception: detail, problemeSignaleLe: new Date() },
    });
    const pharmaciens = await pharmaciensDe(course.commande.idPharmacie);
    await Promise.all(pharmaciens.map((id) => notifierSansBloquer({
      idUtilisateur: id,
      type: 'RECEPTION_PROBLEME',
      titre: 'Probleme a la livraison',
      contenu: `Commande ${course!.commande.numero} : ${detail}`,
      lienAction: '/pharmacien/commandes',
      metadonnees: { idCourse: course!.id, idCommande: course!.commande.id },
    })));
    logger.info('[REMISE] probleme signale a la reception', { idCourse: course.id });
    return { idCourse: course.id, statut: 'EN_COURS', numeroCommande: course.commande.numero, problemeSignale: true };
  }

  await clore(course, par);
  await prevenirReception(course, par);
  logger.info('[REMISE] reception confirmee', { idCourse: course.id, par });
  return { idCourse: course.id, statut: 'LIVREE', numeroCommande: course.commande.numero };
}

/**
 * La pharmacie confirme a la place du client : il n'a pu ni scanner ni taper
 * le code (telephone eteint, pas d'internet). Le motif est exige.
 */
export async function confirmerReceptionParPharmacie(user: JwtPayload, idCourse: string, motif: string): Promise<ReceptionView> {
  const propre = (motif ?? '').trim();
  if (propre.length < MOTIF_MIN) {
    throw new ValidationError(`Le motif doit faire au moins ${MOTIF_MIN} caracteres`);
  }
  await pharmacienDeLaCourse(user, idCourse);
  const course = await lireCourse({ id: idCourse });
  if (!course) throw new NotFoundError('Course non trouvee');
  if (course.statut !== StatutCourse.EN_COURS) {
    throw new ValidationError('Seule une livraison en cours peut etre confirmee');
  }
  await clore(course, 'PHARMACIE', { motif: propre, idAuteur: user.userId });
  await prevenirReception(course, 'PHARMACIE');
  logger.info('[REMISE] reception confirmee par la pharmacie', { idCourse, parQui: user.userId });
  return { idCourse, statut: 'LIVREE', numeroCommande: course.commande.numero };
}
