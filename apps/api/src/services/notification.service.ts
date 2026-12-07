import {
  motInterditDans,
  neutraliser,
} from './message-sortant.service';
import { randomBytes } from 'crypto';
import { Prisma } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { masquerNumero } from '../utils/erreur-journal';
import { NotFoundError, ValidationError } from '../utils/app-error';
import { emitToUser } from '../realtime/socket.server';
import {
    SendSmsDto,
    SendNotificationDto,
    NotificationFilters,
    TypeNotification,
} from '../types/notification.types';
import type { NotificationView, PaginatedData } from '@baobaoheath/shared-types';
import { journaliserEnvoi } from './registre-envois.service';

// ─── Notifications in-app ──────────────────────────────────
// Persistees en base (table notifications) et poussees en temps reel sur la
// room Socket.IO de l'utilisateur (evenement `notification:new`). La cloche
// des layouts web lit la liste au chargement puis ecoute l'evenement.

export interface CreerNotificationDto {
    idUtilisateur: string;
    type: TypeNotification;
    titre: string;
    contenu: string;
    /** Route web vers laquelle un clic sur la notification renvoie. */
    lienAction?: string;
    metadonnees?: Record<string, unknown>;
}

const NOTIFICATION_SELECT = {
    id: true,
    type: true,
    titre: true,
    contenu: true,
    lienAction: true,
    metadonnees: true,
    luLe: true,
    creeLe: true,
} as const;

function versVue(n: {
    id: string; type: TypeNotification; titre: string; contenu: string;
    lienAction: string | null; metadonnees: unknown; luLe: Date | null; creeLe: Date;
}): NotificationView {
    return {
        ...n,
        metadonnees: (n.metadonnees ?? null) as NotificationView['metadonnees'],
    };
}

export async function creerNotification(dto: CreerNotificationDto): Promise<NotificationView> {
    const notification = await prisma.notification.create({
        data: {
            idUtilisateur: dto.idUtilisateur,
            type: dto.type,
            titre: dto.titre,
            contenu: dto.contenu,
            lienAction: dto.lienAction,
            metadonnees: dto.metadonnees as Prisma.InputJsonValue | undefined,
        },
        select: NOTIFICATION_SELECT,
    });

    const vue = versVue(notification);
    emitToUser(dto.idUtilisateur, 'notification:new', vue);
    return vue;
}

/**
 * Variante « best effort » pour les points d'accroche metier (message envoye,
 * referencement traite, ordonnance signee...) : l'echec de la notification ne
 * doit jamais faire echouer l'operation qui la declenche.
 */
export async function notifierSansBloquer(dto: CreerNotificationDto): Promise<void> {
    try {
        await creerNotification(dto);
    } catch (e: unknown) {
        logger.warn('[NOTIF] creation in-app echouee', {
            type: dto.type,
            idUtilisateur: dto.idUtilisateur,
            erreur: e instanceof Error ? e.message : String(e),
        });
    }
}

export async function getMesNotifications(
    userId: string,
    filters: NotificationFilters,
): Promise<PaginatedData<NotificationView>> {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const where = {
        idUtilisateur: userId,
        ...(filters.lu === true && { luLe: { not: null } }),
        ...(filters.lu === false && { luLe: null }),
        ...(filters.type && { type: filters.type }),
    };

    const [items, total] = await Promise.all([
        prisma.notification.findMany({
            where,
            select: NOTIFICATION_SELECT,
            orderBy: { creeLe: 'desc' },
            skip: (page - 1) * limit,
            take: limit,
        }),
        prisma.notification.count({ where }),
    ]);

    return {
        items: items.map(versVue),
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
    };
}

export async function compterNonLues(userId: string): Promise<number> {
    return prisma.notification.count({ where: { idUtilisateur: userId, luLe: null } });
}

export async function marquerLue(userId: string, id: string): Promise<NotificationView> {
    // Filtre sur idUtilisateur : un utilisateur ne peut pas marquer la
    // notification d'un autre (404 plutot que 403, l'existence n'est pas revelee).
    const existante = await prisma.notification.findFirst({
        where: { id, idUtilisateur: userId },
        select: { id: true, luLe: true },
    });
    if (!existante) throw new NotFoundError('Notification non trouvée');

    const notification = await prisma.notification.update({
        where: { id },
        data: { luLe: existante.luLe ?? new Date() },
        select: NOTIFICATION_SELECT,
    });
    return versVue(notification);
}

export async function toutMarquerLu(userId: string): Promise<number> {
    const { count } = await prisma.notification.updateMany({
        where: { idUtilisateur: userId, luLe: null },
        data: { luLe: new Date() },
    });
    return count;
}

// ─── MOCK — Simuler envoi SMS Africa's Talking ───────────
/**
 * L'envoi simule seul, sans registre : la relance du registre passe par ici.
 *
 * **Le controle de neutralite y reste** (EF-11-02) : un renvoi est un SMS
 * comme un autre, il ne doit pas fuir davantage.
 */
export async function expedierSms(
    telephone: string,
    message: string
): Promise<{ messageId: string; statut: string }> {
    const neutre = neutraliser(message);

    await new Promise((r) => setTimeout(r, 300));
    logger.debug(`[SMS MOCK] -> ${masquerNumero(telephone)}: ${neutre}`);
    return {
        messageId: `AT-${Date.now()}-${randomBytes(2).readUInt16BE(0)}`,
        statut: 'ENVOYE',
    };
}

/**
 * `sensible` : code ou identifiants, rien n'en est garde (registre P9).
 * `obligatoire` : securite ou alerte critique, part meme si la personne a
 * coupe les SMS. Un message sensible est toujours obligatoire.
 */
export type OptionsSms = { sensible?: boolean; obligatoire?: boolean };

async function mockSendSms(
    telephone: string,
    message: string,
    options: OptionsSms = {}
): Promise<{ messageId: string; statut: string }> {
    // **Le point de sortie unique de tout SMS**, donc le bon endroit pour le
    // controle de neutralite (EF-11-02). Le poser a chaque appel aurait laisse
    // passer le prochain site ajoute ; ici, un appel oublie ne peut pas fuir.
    // Le registre (P9) garde le texte neutralise, jamais l'original.
    const neutre = neutraliser(message);
    // P9 : la personne a coupe les SMS. Rien ne part, rien n'est journalise :
    // ce n'est pas un echec, c'est son choix. L'application la previent deja.
    if (!options.sensible && !options.obligatoire && !(await accepteLesSms(telephone))) {
        logger.debug('[SMS] non envoye : SMS coupes par la personne');
        return { messageId: '', statut: 'COUPE_PAR_LA_PERSONNE' };
    }
    return journaliserEnvoi(
        { canal: 'SMS', destinataire: telephone, contenu: neutre, sensible: options.sensible },
        () => expedierSms(telephone, neutre)
    );
}

/**
 * Un numero inconnu de la plateforme recoit le message : le choix n'existe
 * que pour un compte. Une erreur de lecture ne coupe rien.
 */
async function accepteLesSms(telephone: string): Promise<boolean> {
    try {
        const u = await prisma.utilisateur.findUnique({ where: { telephone }, select: { notifSms: true } });
        return u?.notifSms !== false;
    } catch {
        return true;
    }
}

/**
 * SMS "fire and forget" pour les autres services (hopital, commandes...) :
 * une panne de l'operateur ne doit jamais faire echouer l'action metier.
 * Aucune information medicale dans le message (EF-11-02).
 */
export async function envoyerSmsSimule(telephone: string, message: string, options: OptionsSms = {}): Promise<void> {
    // Le controle de neutralite est **hors** du try : son refus doit remonter.
    // A l'interieur, le catch ci-dessous — qui existe pour qu'une panne
    // d'operateur ne fasse pas echouer un parcours de soin — l'avalerait en
    // simple avertissement, et le garde-fou ne garderait plus rien hors
    // production (EF-11-02).
    const neutre = neutraliser(message);
    try {
        await mockSendSms(telephone, neutre, options);
    } catch (e: unknown) {
        logger.warn('[SMS] envoi echoue', { telephone, erreur: e instanceof Error ? e.message : String(e) });
    }
}

// ─── Envoyer un SMS ───────────────────────────────────────
//
// Ici le message est **tape par un administrateur**. Un contenu medical est
// donc une erreur de saisie, pas une faute de programmation : elle merite un
// 400 qui explique la regle, pas une erreur serveur. Le filet de
// `mockSendSms` leverait bien, mais en 500 — et l'administrateur ne saurait
// pas quoi corriger.
export async function envoyerSms(dto: SendSmsDto, options: OptionsSms = {}) {
    refuserSiNonNeutre(dto.message);
    const result = await mockSendSms(dto.telephone, dto.message, options);
    return result;
}

/**
 * Pour les messages saisis a la main : refuse en 400 avec le mot fautif.
 *
 * EF-11-02 ne distingue pas l'origine du message — un SMS reste un SMS. Mais
 * la facon de le refuser change : ce qu'un humain a tape, on le lui explique.
 */
function refuserSiNonNeutre(message: string): void {
    const interdit = motInterditDans(message);
    if (interdit) {
        throw new ValidationError(
            `Un message sortant ne peut pas contenir « ${interdit} » : aucun contenu medical ne doit ` +
                `partir par SMS (EF-11-02). Invitez le destinataire a consulter son espace.`
        );
    }
}

// ─── Envoyer SMS personnalisé (Admin) ─────────────────────
export async function envoyerSmsMasse(
    prefecture: string,
    message: string
) {
    // Saisi a la main, et destine a toute une prefecture : la verification
    // vient avant la requete, pour ne pas charger des milliers de patients
    // avant de refuser.
    refuserSiNonNeutre(message);

    const patients = await prisma.patientProfile.findMany({
        where: { prefecture },
        include: {
            utilisateur: {
                select: { telephone: true, prenom: true },
            },
        },
    });

    // Le message vient de l'appelant (alerte epidemique saisie a la main) :
    // il n'y a pas de constructeur a imposer. Le filet de `mockSendSms` le
    // controle quand meme, et un envoi de masse non neutre echoue hors
    // production plutot que de partir a toute une prefecture.
    const resultats = await Promise.allSettled(
        patients.map((p) =>
            mockSendSms(p.utilisateur.telephone, message)
        )
    );

    const envoyes = resultats.filter((r) => r.status === 'fulfilled').length;
    const echoues = resultats.filter((r) => r.status === 'rejected').length;

    return {
        total: patients.length,
        envoyes,
        echoues,
        prefecture,
    };
}

// ─── Vérifier les rappels à envoyer (CRON) ───────────────
export async function verifierRappelsAEnvoyer() {
    const demain = new Date();
    demain.setDate(demain.getDate() + 1);
    demain.setHours(0, 0, 0, 0);

    const apresdemain = new Date();
    apresdemain.setDate(apresdemain.getDate() + 2);
    apresdemain.setHours(0, 0, 0, 0);

    // Rendez-vous demain non rappelés
    const rdvsARappeler = await prisma.rendezVous.findMany({
        where: {
            prevuLe: { gte: demain, lt: apresdemain },
            rappel24h: false,
            statut: 'PLANIFIE',
        },
        select: { id: true },
    });

    // Vaccinations dues dans 7 jours
    const dansSetJours = new Date();
    dansSetJours.setDate(dansSetJours.getDate() + 7);

    const vaccinationsARappeler = await prisma.vaccination.findMany({
        where: {
            dateProchaineD: {
                gte: new Date(),
                lte: dansSetJours,
            },
        },
        select: { id: true },
    });

    return {
        rendezVousARappeler: rdvsARappeler.length,
        vaccinationsARappeler: vaccinationsARappeler.length,
        ids: {
            rendezVous: rdvsARappeler.map((r) => r.id),
            vaccinations: vaccinationsARappeler.map((v) => v.id),
        },
    };
}
