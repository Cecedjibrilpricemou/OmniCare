// Changer de numero de telephone.
//
// **Le numero est la cle du compte.** On s'y connecte, on y recoit les codes,
// on ouvre son dossier par USSD avec lui. Jusqu'ici, la fenetre « Mon profil »
// le changeait sans rien demander : une session laissee ouverte, ou volee,
// suffisait a detourner le compte vers un autre telephone, et le titulaire ne
// pouvait plus rien recuperer.
//
// Desormais, deux preuves :
// 1. le **mot de passe actuel** - c'est bien le titulaire ;
// 2. un **code envoye a l'adresse e-mail du compte** - il a bien acces a sa
//    boite. Jusqu'a A4 (2026-12-14), le code partait par SMS au nouveau
//    numero ; mais aucun SMS ne part (simule), et le changement etait
//    impossible. La faute de frappe est evitee a l'ecran, ou le nouveau
//    numero est saisi deux fois.
// Un avis part ensuite a la meme adresse, et les autres sessions sont
// fermees : si ce n'etait pas lui, il le sait, et l'intrus est deconnecte.
import { randomInt } from 'crypto';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { AppError, ConflictError, NotFoundError, UnauthorizedError, ValidationError } from '../utils/app-error';
import { hashPassword, verifyPassword } from '../utils/password.utils';
import { peutRenvoyerOtpEnClair } from '../utils/otp-developpement';
import { envoyerAvisNumeroChange, envoyerCodeChangementNumero } from './email.service';
import { langueDe } from './message-sortant.service';
import { normaliserTelephone } from './doublon.service';
import { getValeursParametres } from './parametres.service';

export const CODE_VALIDE_MINUTES = 10;
const TENTATIVES_MAX = 5;
/** Trois demandes par heure : assez pour une faute de frappe, trop peu pour bombarder une boite de codes. */
export const DEMANDES_PAR_HEURE = 3;

/** Les deux derniers chiffres suffisent a reconnaitre son numero, pas a le recopier. */
export function masquerTelephone(telephone: string): string {
  const t = telephone.trim();
  return t.length <= 2 ? '••' : '•'.repeat(t.length - 2) + t.slice(-2);
}

/** Assez pour reconnaitre son adresse, pas pour la recopier. */
export function masquerEmail(email: string): string {
  const [local, domaine] = email.split('@');
  if (!local || !domaine) return '•••';
  return `${local[0]}${'•'.repeat(Math.max(2, local.length - 1))}@${domaine}`;
}

export interface DemandeChangementTelephoneView {
  telephoneMasque: string;
  /** L'adresse ou le code est parti (A4). */
  emailMasque: string;
  expireDansMinutes: number;
  /** Developpement seulement (EMAIL_OTP_DEV_FALLBACK=true, jamais en production). */
  codeDeveloppement?: string;
}

export async function demanderChangementTelephone(
  userId: string,
  dto: { nouveauTelephone: string; motDePasse: string },
  maintenant = new Date(),
): Promise<DemandeChangementTelephoneView> {
  const nouveau = dto.nouveauTelephone.trim();
  const utilisateur = await prisma.utilisateur.findUnique({ where: { id: userId } });
  if (!utilisateur || !utilisateur.estActif) throw new NotFoundError('Utilisateur non trouve');

  const valide = await verifyPassword(dto.motDePasse, utilisateur.motDePasseHash);
  if (!valide) throw new UnauthorizedError('Mot de passe incorrect');

  // A4 : le code part par e-mail ; sans adresse, il n'arriverait nulle part.
  const email = utilisateur.email?.trim();
  if (!email) {
    throw new ValidationError("Ajoutez d'abord une adresse e-mail a votre compte : le code y est envoye");
  }

  if (nouveau === utilisateur.telephone) {
    throw new ValidationError("C'est deja le numero de votre compte");
  }
  const pris = await prisma.utilisateur.findFirst({ where: { telephone: nouveau, NOT: { id: userId } }, select: { id: true } });
  if (pris) throw new ConflictError('Ce numero de telephone est deja utilise');

  const depuisUneHeure = new Date(maintenant.getTime() - 60 * 60_000);
  const recentes = await prisma.changementTelephone.count({
    where: { idUtilisateur: userId, creeLe: { gte: depuisUneHeure } },
  });
  if (recentes >= DEMANDES_PAR_HEURE) {
    throw new AppError('Trop de demandes de code. Reessayez dans une heure', 429);
  }

  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  // Une seule demande vivante : un nouveau code annule le precedent.
  await prisma.changementTelephone.updateMany({
    where: { idUtilisateur: userId, utiliseLe: null },
    data: { utiliseLe: maintenant },
  });
  const demande = await prisma.changementTelephone.create({
    data: {
      idUtilisateur: userId,
      nouveauTelephone: nouveau,
      codeHash: await hashPassword(code),
      expireLe: new Date(maintenant.getTime() + CODE_VALIDE_MINUTES * 60_000),
      maxTentatives: TENTATIVES_MAX,
      creeLe: maintenant,
    },
  });

  try {
    await envoyerCodeChangementNumero({
      destinataire: email,
      prenomNom: `${utilisateur.prenom} ${utilisateur.nom}`.trim(),
      code,
      expireDansMinutes: CODE_VALIDE_MINUTES,
      nouveauNumeroMasque: masquerTelephone(nouveau),
      // P9 : dans la langue du compte.
      langue: langueDe(utilisateur),
    });
  } catch (error: unknown) {
    // Un code qu'on n'a pas pu envoyer ne doit pas rester valable.
    await prisma.changementTelephone.update({ where: { id: demande.id }, data: { utiliseLe: maintenant } });
    logger.error('[TELEPHONE] envoi du code echoue', { userId, erreur: error instanceof Error ? error.message : String(error) });
    throw new AppError("Le code n'a pas pu etre envoye a votre adresse e-mail. Reessayez dans quelques minutes", 503);
  }

  return {
    telephoneMasque: masquerTelephone(nouveau),
    emailMasque: masquerEmail(email),
    expireDansMinutes: CODE_VALIDE_MINUTES,
    ...(peutRenvoyerOtpEnClair() ? { codeDeveloppement: code } : {}),
  };
}

export async function confirmerChangementTelephone(
  userId: string,
  sessionId: string,
  dto: { code: string },
  maintenant = new Date(),
): Promise<{ telephone: string }> {
  const demande = await prisma.changementTelephone.findFirst({
    where: { idUtilisateur: userId, utiliseLe: null },
    orderBy: { creeLe: 'desc' },
  });
  if (!demande) throw new ValidationError('Aucune demande en cours. Demandez un nouveau code');

  if (demande.expireLe < maintenant) {
    await prisma.changementTelephone.update({ where: { id: demande.id }, data: { utiliseLe: maintenant } });
    throw new ValidationError('Code expire. Demandez un nouveau code');
  }

  const bon = await verifyPassword(dto.code.trim(), demande.codeHash);
  if (!bon) {
    const tentatives = demande.tentatives + 1;
    await prisma.changementTelephone.update({
      where: { id: demande.id },
      data: { tentatives, ...(tentatives >= demande.maxTentatives ? { utiliseLe: maintenant } : {}) },
    });
    const restantes = demande.maxTentatives - tentatives;
    if (restantes <= 0) throw new ValidationError('Code incorrect. Nombre maximum de tentatives atteint. Demandez un nouveau code');
    throw new ValidationError(`Code incorrect. Il vous reste ${restantes} tentative(s)`);
  }

  const avant = await prisma.utilisateur.findUnique({ where: { id: userId }, select: { telephone: true, langue: true, email: true, prenom: true, nom: true } });
  if (!avant) throw new NotFoundError('Utilisateur non trouve');

  // La fiche d'assure garde le numero sous la forme saisie par l'assureur :
  // les seuls chiffres nationaux.
  const { pays } = await getValeursParametres();
  const telephoneFiche = normaliserTelephone(demande.nouveauTelephone, pays);

  try {
    await prisma.$transaction(async (tx) => {
      // Conditionnelle : un double envoi du meme code ne change rien deux fois.
      const consommee = await tx.changementTelephone.updateMany({
        where: { id: demande.id, utiliseLe: null },
        data: { utiliseLe: maintenant },
      });
      if (consommee.count !== 1) throw new ValidationError('Ce code a deja ete utilise. Demandez un nouveau code');
      await tx.utilisateur.update({ where: { id: userId }, data: { telephone: demande.nouveauTelephone } });
      // La fiche d'assure recopie le numero du patient : elle suit, chez
      // chaque assureur, dans la meme transaction. Rien ne change a moitie.
      await tx.personneAssuree.updateMany({
        where: { patient: { idUtilisateur: userId } },
        data: { telephone: telephoneFiche },
      });
      // Si ce n'etait pas le titulaire, l'intrus perd ses autres sessions.
      await tx.session.deleteMany({ where: { idUtilisateur: userId, NOT: { id: sessionId } } });
    });
  } catch (error: unknown) {
    // Le numero a ete pris entre la demande et la confirmation (unicite en base).
    if ((error as { code?: string })?.code === 'P2002') throw new ConflictError('Ce numero de telephone est deja utilise');
    throw error;
  }

  // Hors transaction, et sans faire echouer le changement : le titulaire est
  // prevenu par e-mail. Si ce n'etait pas lui, il sait qu'il doit reagir.
  if (avant.email) {
    try {
      await envoyerAvisNumeroChange({
        destinataire: avant.email,
        prenomNom: `${avant.prenom} ${avant.nom}`.trim(),
        nouveauNumeroMasque: masquerTelephone(demande.nouveauTelephone),
        langue: langueDe(avant),
      });
    } catch (error: unknown) {
      logger.warn('[TELEPHONE] avis de changement non envoye', { userId, erreur: error instanceof Error ? error.message : String(error) });
    }
  }
  return { telephone: demande.nouveauTelephone };
}
