// src/services/admin-structure.service.ts
import { randomInt } from 'crypto';
import { prisma } from '../config/prisma';
import { hashPassword } from '../utils/password.utils';
import { assertMotDePasseConforme } from '../utils/politique-mot-de-passe';
import { EquipeSoins, Role, RoleOfficine, TypeStructure } from '../config/generated/client/client';
import { envoyerEmailAdminStructure, envoyerEmailAgent, envoyerReinitialisationAgent } from './email.service';
import type { SpecialiteMedicale } from '@baobaoheath/shared-types';
import { normaliserSpecialite } from '../utils/specialite.util';
import { estPraticien, ROLES_PRATICIENS } from '../utils/praticien.util';
import { exigerServiceOuvert } from './services-hospitaliers.service';
import { logger } from '../config/logger';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { verifierCoordonnees } from '../utils/coordonnees';
import { estStructureHospitaliere, roleDuResponsable } from '../utils/officine.util';
import {
    ecrireFichiers, exigeDesPieces, SOUS_AUTORISATION_DU_PARENT, supprimerFichiers,
    validerIdentifiants, validerPieces,
    type FichierRecu, type IdentifiantsRecus,
} from './piece-agrement.service';
import { langueDe } from './message-sortant.service';

const ROLES_AUTORISES: Role[] = [Role.ASC, Role.ASC_SUPERVISOR, Role.MEDECIN, Role.SAGE_FEMME, Role.INFIRMIER, Role.AGENT_ACCUEIL, Role.CAISSIER, Role.TECHNICIEN_LABO];

/**
 * Les comptes qu'une structure cree, selon ce qu'elle fait.
 *
 * Un laboratoire n'a pas de medecin traitant ni d'agent communautaire ; un
 * hopital n'a pas d'agents de sante communautaire, qui travaillent depuis les
 * postes et les centres. Les comptes deja crees ne sont pas touches : la
 * regle vaut pour les creations.
 *
 * La sage-femme et l'infirmier exercent partout ou l'on soigne - du poste a
 * l'hopital -, jamais au laboratoire.
 */
export function rolesCreablesPour(type: TypeStructure | null | undefined): Role[] {
    switch (type) {
        case TypeStructure.POSTE:
            return [Role.ASC, Role.ASC_SUPERVISOR, Role.MEDECIN, Role.SAGE_FEMME, Role.INFIRMIER, Role.AGENT_ACCUEIL, Role.CAISSIER];
        case TypeStructure.CENTRE:
            return [Role.ASC, Role.ASC_SUPERVISOR, Role.MEDECIN, Role.SAGE_FEMME, Role.INFIRMIER, Role.AGENT_ACCUEIL, Role.CAISSIER, Role.TECHNICIEN_LABO];
        case TypeStructure.HOPITAL_PREF:
        case TypeStructure.HOPITAL_REG:
        case TypeStructure.CHU:
        case TypeStructure.CLINIQUE:
            return [Role.MEDECIN, Role.SAGE_FEMME, Role.INFIRMIER, Role.AGENT_ACCUEIL, Role.CAISSIER, Role.TECHNICIEN_LABO];
        case TypeStructure.LABORATOIRE:
            // 2026-12-16 : le laboratoire autonome a sa caisse, et peut avoir son caissier.
            return [Role.TECHNICIEN_LABO, Role.CAISSIER];
        default:
            return [];
    }
}

/** Un numero d'ordre saisi : nettoye, ou `null` s'il est vide. */
function numeroOrdreNet(v: string | null | undefined): string | null {
    const n = (v ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
    return n.length ? n : null;
}

// ── Générer un mot de passe temporaire ───────────────────────────
/**
 * Mot de passe temporaire d'un compte professionnel.
 *
 * **Different de celui remis au comptoir a un patient** : celui-la est dicte a
 * voix haute dans un hall bruyant, celui-ci se lit sur un ecran ou dans un
 * courriel. Sans O/0 ni I/l malgre tout : ils se confondent a l'ecrit aussi.
 */
//
// **Seize caracteres aleatoires, en quatre groupes** (« Kq7m-Xw3P-… »),
// soit environ 92 bits. L'ancienne forme — un prefixe fixe et public suivi de
// cinq caracteres — n'en avait que 29 : un mot de passe temporaire reste
// valable tant que l'agent ne l'a pas change, et il ouvre un compte
// professionnel. `randomInt` tire sans biais, la ou `octet % 55` favorisait
// les premiers caracteres de l'alphabet.
export function genererMotDePasseTemp(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const groupes: string[] = [];
    for (let g = 0; g < 4; g++) {
        let groupe = '';
        for (let i = 0; i < 4; i++) groupe += chars[randomInt(chars.length)];
        groupes.push(groupe);
    }
    return groupes.join('-');
}

// ── SUPER_ADMIN : créer structure + admin en une transaction ──────
/**
 * Creer une structure, avec son dossier reglementaire s'il en faut un.
 *
 * **Le dossier bloque.** Une clinique ou un laboratoire prive n'entre pas sans
 * ses quatre pieces et ses identifiants : c'est la decision du 2026-10-28. Les
 * structures publiques, elles, n'ont rien a produire et la creation reste un
 * POST JSON ordinaire — exiger un agrement prive d'un CHU serait un obstacle
 * invente.
 *
 * L'ordre des ecritures n'est pas indifferent : les fichiers partent sur le
 * disque **avant** la transaction. Un echec d'ecriture ne laisse alors aucune
 * structure a demi creee, et un echec de transaction ne laisse que des
 * fichiers orphelins, qu'on supprime.
 */
export async function creerStructureAvecAdmin(dto: {
    nom: string; type: string; prefecture: string; commune: string; quartier?: string;
    adresse?: string; latitude?: number; longitude?: number; telephone?: string;
    telephone2?: string; email?: string;
    admin: { prenom: string; nom: string; telephone: string; email?: string; };
} & IdentifiantsRecus, pieces: readonly FichierRecu[] = [], libelles: Readonly<Record<string, string | undefined>> = {}) {
    const typeValid = Object.values(TypeStructure).includes(dto.type as TypeStructure);
    if (!typeValid) throw new ValidationError(`Type invalide : ${dto.type}`);

    verifierCoordonnees(dto.latitude, dto.longitude);

    // Refuser avant toute ecriture, et avant de consommer un numero de
    // telephone : un dossier incomplet ne doit rien laisser derriere lui.
    const identifiants = validerIdentifiants(dto.type, dto);
    const validees = validerPieces(dto.type, pieces, libelles);

    const existingTel = await prisma.utilisateur.findUnique({ where: { telephone: dto.admin.telephone } });
    if (existingTel) throw new ConflictError('Ce numéro de téléphone est déjà utilisé');

    if (dto.admin.email) {
        const existingEmail = await prisma.utilisateur.findUnique({ where: { email: dto.admin.email } });
        if (existingEmail) throw new ConflictError('Cette adresse email est déjà utilisée');
    }

    const motDePasseTemp = genererMotDePasseTemp();
    const motDePasseHash = await hashPassword(motDePasseTemp);

    const fichiersEcrits = await ecrireFichiers(validees);

    let result;
    try {
    result = await prisma.$transaction(async (tx) => {
        const structure = await tx.structureSante.create({
            data: {
                nom: dto.nom, type: dto.type as TypeStructure,
                prefecture: dto.prefecture, commune: dto.commune.trim(), quartier: dto.quartier?.trim() || null,
                adresse: dto.adresse,
                latitude: dto.latitude, longitude: dto.longitude,
                telephone: dto.telephone, telephone2: dto.telephone2, email: dto.email,
                estActive: true,
                // **Partenaire des la creation.** Le drapeau decide qui recoit
                // les appels de commande du quartier ; sans lui, une officine
                // entree avec son agrement complet n'en recevait aucun, et rien
                // dans l'application ne permettait de le lever. Une structure
                // que l'administration cree elle-meme est partenaire d'office ;
                // le retrait se fait ensuite, a la main, quand elle ne tient
                // plus ses engagements.
                estPartenaire: true, partenaireDepuis: new Date(),
                ...identifiants,
            }
        });

        if (fichiersEcrits.length > 0) {
            await tx.pieceAgrement.createMany({
                data: fichiersEcrits.map((p) => ({ ...p, idStructure: structure.id })),
            });
        }

        // **Le role suit le metier de la structure.** Cette porte cree aussi
        // bien un centre de sante qu'une officine ou une compagnie
        // d'assurance : donner `ADMIN_STRUCTURE` a tous deposait le titulaire
        // d'une pharmacie et le responsable d'un assureur dans un espace ou
        // leur metier n'existe pas.
        const role = roleDuResponsable(dto.type as TypeStructure);

        const admin = await tx.utilisateur.create({
            data: {
                telephone: dto.admin.telephone,
                email: dto.admin.email ?? null,
                motDePasseHash,
                prenom: dto.admin.prenom,
                nom: dto.admin.nom,
                role,
                idStructure: structure.id,
                doitChangerMotDePasse: true
            }
        });

        // Le role seul ne suffit pas a une officine : tous ses agents le
        // portent. C'est le profil qui distingue le titulaire, et c'est lui
        // qui ouvre le dossier reglementaire et la gestion des agents.
        if (role === Role.PHARMACIEN) {
            await tx.pharmacienProfile.create({
                data: {
                    idUtilisateur: admin.id,
                    idStructure: structure.id,
                    estResponsable: true,
                    roleOfficine: RoleOfficine.TITULAIRE,
                },
            });
        }

        return { structure, admin };
    });
    } catch (e) {
        // La structure n'existe pas : ses fichiers ne doivent pas survivre.
        await supprimerFichiers(fichiersEcrits.map((p) => p.fichier));
        throw e;
    }

    if (exigeDesPieces(dto.type)) {
        logger.info('[AGREMENT] structure privee creee avec son dossier', {
            idStructure: result.structure.id, type: dto.type, pieces: fichiersEcrits.length,
        });
    }

    // **Dire si le courriel est parti, et non s'il aurait du partir.** La
    // modale de succes annoncait « identifiants envoyes par email » des
    // qu'une adresse etait saisie, meme quand aucun expediteur n'etait
    // configure : l'administrateur fermait la modale en croyant le
    // responsable servi, et le mot de passe etait perdu.
    let emailEnvoye = false;
    if (dto.admin.email) {
        try {
            await envoyerEmailAdminStructure({
                destinataire: dto.admin.email,
                prenomNom: `${dto.admin.prenom} ${dto.admin.nom}`,
                nomStructure: dto.nom,
                telephone: dto.admin.telephone,
                motDePasseTemporaire: motDePasseTemp
            });
            emailEnvoye = true;
        } catch (emailError) {
            // L'email échoue silencieusement — le compte est quand même créé
            logger.error('Erreur envoi email admin structure', { error: emailError });
        }
    }

    return {
        structure: result.structure,
        admin: {
            id: result.admin.id,
            telephone: result.admin.telephone,
            email: result.admin.email,
            prenom: result.admin.prenom,
            nom: result.admin.nom,
            role: result.admin.role
        },
        motDePasseTemporaire: motDePasseTemp,
        emailEnvoye,
    };
}

/**
 * Creer une pharmacie, avec son dossier reglementaire si c'est une officine.
 *
 * **Reserve a l'administration de la plateforme.** L'administrateur d'un
 * hopital ne cree plus sa pharmacie : il la demande
 * (`deposerPharmacieHospitaliere`), et c'est la validation de la demande qui
 * la fait naitre avec le compte de son titulaire.
 *
 * **Seule l'officine independante produit un dossier.** Une pharmacie
 * hospitaliere n'a pas d'agrement propre : elle opere sous celui de son
 * hopital. Exiger ses quatre pieces bloquerait un hopital qui ouvre sa
 * pharmacie interne, pour une autorisation qui n'existe pas.
 */
export async function creerPharmacieAvecPharmacien(auteur: JwtPayload, dto: {
    nom: string; prefecture: string; commune?: string; quartier?: string;
    idStructureParente?: string;
    adresse?: string; latitude?: number; longitude?: number; telephone?: string;
    telephone2?: string; email?: string;
    pharmacien: { prenom: string; nom: string; telephone: string; email?: string; motDePasse?: string; };
} & IdentifiantsRecus, pieces: readonly FichierRecu[] = [], libelles: Readonly<Record<string, string | undefined>> = {}) {
    const idStructureParente: string | null = dto.idStructureParente ?? null;
    verifierCoordonnees(dto.latitude, dto.longitude);

    if (auteur.role === Role.SUPER_ADMIN) {
        if (idStructureParente) {
            const parent = await prisma.structureSante.findUnique({
                where: { id: idStructureParente },
                select: { id: true, type: true },
            });
            if (!parent) throw new NotFoundError('Structure hospitaliere parente introuvable');
            if (!estStructureHospitaliere(parent.type)) {
                throw new ValidationError('La structure parente doit etre un hopital ou une clinique');
            }
        }
    } else {
        throw new ForbiddenError(
            'Une pharmacie hospitalière se demande : la demande est examinée par l’administration de la plateforme, qui la valide.',
        );
    }

    // Apres la resolution du parent : c'est lui qui dit si un dossier est du.
    // Avant toute ecriture : un dossier incomplet ne laisse rien derriere lui.
    const typeDossier = idStructureParente ? SOUS_AUTORISATION_DU_PARENT : TypeStructure.PHARMACIE;
    const identifiants = validerIdentifiants(typeDossier, dto);
    const validees = validerPieces(typeDossier, pieces, libelles);

    let communeFinale: string | undefined;
    let quartierFinal: string | null | undefined;

    if (idStructureParente) {
        const parent = await prisma.structureSante.findUnique({
            where: { id: idStructureParente },
            select: { commune: true, quartier: true },
        });
        if (!parent) throw new NotFoundError('Structure hospitaliere parente introuvable');
        communeFinale = (dto.commune ?? parent.commune ?? '').trim();
        quartierFinal = (dto.quartier ?? parent.quartier ?? '').trim() || null;
    } else {
        communeFinale = dto.commune?.trim();
        if (!communeFinale) {
            throw new ValidationError('La commune est obligatoire : sans elle, la pharmacie ne recevrait aucune ordonnance');
        }
        quartierFinal = dto.quartier?.trim() || null;
    }

    const existingTel = await prisma.utilisateur.findUnique({ where: { telephone: dto.pharmacien.telephone } });
    if (existingTel) throw new ConflictError('Ce numero de telephone est deja utilise');

    if (dto.pharmacien.email) {
        const existingEmail = await prisma.utilisateur.findUnique({ where: { email: dto.pharmacien.email } });
        if (existingEmail) throw new ConflictError('Cette adresse email est deja utilisee');
    }

    if (dto.pharmacien.motDePasse) assertMotDePasseConforme(dto.pharmacien.motDePasse, Role.PHARMACIEN, dto.pharmacien);
    const motDePasseTemp = dto.pharmacien.motDePasse || genererMotDePasseTemp();
    const motDePasseHash = await hashPassword(motDePasseTemp);
    const isTemporaire = !dto.pharmacien.motDePasse;

    const fichiersEcrits = await ecrireFichiers(validees);

    let result;
    try {
    result = await prisma.$transaction(async (tx) => {
        const structure = await tx.structureSante.create({
            data: {
                nom: dto.nom,
                type: TypeStructure.PHARMACIE,
                idStructureParente,
                prefecture: dto.prefecture,
                // Un hopital sans commune connue : pas de chaine vide, qui
                // ressemblerait a une commune ; « inconnue » se dit null.
                commune: communeFinale || null,
                quartier: quartierFinal ?? null,
                adresse: dto.adresse,
                latitude: dto.latitude,
                longitude: dto.longitude,
                telephone: dto.telephone,
                telephone2: dto.telephone2,
                email: dto.email,
                estActive: true,
                // Partenaire des la creation, comme toute structure que
                // l'administration ouvre elle-meme : sans ce drapeau, l'officine
                // ne recoit aucun appel de commande.
                estPartenaire: true,
                partenaireDepuis: new Date(),
                ...identifiants,
            }
        });

        if (fichiersEcrits.length > 0) {
            await tx.pieceAgrement.createMany({
                data: fichiersEcrits.map((p) => ({ ...p, idStructure: structure.id })),
            });
        }

        const pharmacien = await tx.utilisateur.create({
            data: {
                telephone: dto.pharmacien.telephone,
                email: dto.pharmacien.email ?? null,
                motDePasseHash,
                prenom: dto.pharmacien.prenom,
                nom: dto.pharmacien.nom,
                role: Role.PHARMACIEN,
                idStructure: structure.id,
                doitChangerMotDePasse: isTemporaire
            }
        });

        await tx.pharmacienProfile.create({
            data: {
                idUtilisateur: pharmacien.id,
                idStructure: structure.id,
                estResponsable: true,
                roleOfficine: 'TITULAIRE'
            }
        });

        return { structure, pharmacien };
    });
    } catch (e) {
        await supprimerFichiers(fichiersEcrits.map((p) => p.fichier));
        throw e;
    }

    // **Dire si le courriel est parti, et non s'il aurait du partir.** La
    // modale de succes annoncait « identifiants envoyes par email » des
    // qu'une adresse etait saisie, meme quand aucun expediteur n'etait
    // configure : l'administrateur fermait la modale en croyant le
    // responsable servi, et le mot de passe etait perdu.
    let emailEnvoye = false;
    if (dto.pharmacien.email && isTemporaire) {
        try {
            await envoyerEmailAgent({
                destinataire: dto.pharmacien.email,
                prenomNom: `${dto.pharmacien.prenom} ${dto.pharmacien.nom}`,
                role: Role.PHARMACIEN,
                nomStructure: dto.nom,
                telephone: dto.pharmacien.telephone,
                motDePasseTemporaire: motDePasseTemp
            });
            emailEnvoye = true;
        } catch (emailError) {
            logger.error('Erreur envoi email pharmacien responsable', { error: emailError });
        }
    }

    return {
        structure: result.structure,
        pharmacien: {
            id: result.pharmacien.id,
            telephone: result.pharmacien.telephone,
            email: result.pharmacien.email,
            prenom: result.pharmacien.prenom,
            nom: result.pharmacien.nom,
            role: result.pharmacien.role
        },
        motDePasseTemporaire: isTemporaire ? motDePasseTemp : undefined,
        emailEnvoye,
    };
}

// ── SUPER_ADMIN : lister toutes les structures ────────────────────
/**
 * Liste ouverte, servie sans authentification : elle alimente le choix de
 * structure preferee cote patient.
 *
 * Deux raisons de ne pas reutiliser getStructures() :
 *  - elle renvoie aussi les structures desactivees, que le patient pouvait
 *    donc selectionner avant de se voir refuser par l'API ;
 *  - elle joint le nom et le telephone de l'administrateur de chaque
 *    structure, qui n'ont rien a faire sur un endpoint public.
 */
/**
 * Les structures ou l'on peut etre recu en consultation.
 *
 * **Une pharmacie, un laboratoire et une compagnie d'assurance n'en sont
 * pas.** Ce sont des structures de la plateforme, actives, et la liste les
 * renvoyait donc au patient : son ecran de demande de rendez-vous proposait
 * « Pharmacie Pricemou » et « Pricemou & Frere Assurances » comme lieux de
 * consultation. On ne prend pas rendez-vous chez un pharmacien.
 *
 * A ne pas confondre avec `TYPES_RECEVEURS` de `plateau-technique.service`,
 * qui dit qui recoit une **demande d'analyse** : une pharmacie ne recoit ni
 * l'un ni l'autre, mais un laboratoire independant recoit des analyses sans
 * recevoir de consultation.
 */
const TYPES_DE_SOIN = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'] as const;

export async function getStructuresPubliques() {
    return prisma.structureSante.findMany({
        where: { estActive: true, type: { in: [...TYPES_DE_SOIN] } },
        orderBy: { nom: 'asc' },
        select: {
            id: true,
            nom: true,
            type: true,
            prefecture: true,
            adresse: true,
            telephone: true,
        },
    });
}

// ── SUPER_ADMIN : liste complete, structures desactivees comprises ────
export async function getStructures() {
    return prisma.structureSante.findMany({
        orderBy: { creeLe: 'desc' },
        // L'historique des suppressions dit qui a supprime.
        include: { supprimeePar: { select: { prenom: true, nom: true } } },
    });
}

export async function getPharmaciesStructure(adminId: string) {
    const admin = await prisma.utilisateur.findUnique({
        where: { id: adminId },
        select: { idStructure: true, structure: { select: { type: true } } },
    });
    if (!admin?.idStructure || !admin.structure || !estStructureHospitaliere(admin.structure.type)) {
        throw new ForbiddenError('La gestion des pharmacies est reservee aux structures hospitalieres');
    }

    return prisma.structureSante.findMany({
        where: { idStructureParente: admin.idStructure, type: TypeStructure.PHARMACIE },
        orderBy: { creeLe: 'desc' },
    });
}

// ── SUPER_ADMIN : modifier une structure ──────────────────────────
export async function modifierStructure(id: string, dto: {
    nom?: string; type?: string; prefecture?: string; commune?: string; quartier?: string;
    adresse?: string; latitude?: number; longitude?: number;
    telephone?: string; estActive?: boolean;
}) {
    // Une structure supprimee ne se modifie ni ne se reactive plus : ses
    // comptes ont ete supprimes avec elle (suppression.service.ts).
    const actuelle = await prisma.structureSante.findUnique({ where: { id }, select: { supprimeeLe: true } });
    if (!actuelle) throw new NotFoundError('Structure introuvable');
    if (actuelle.supprimeeLe) throw new ValidationError('Cette structure a été supprimée : elle ne se modifie plus');
    if (dto.latitude !== undefined || dto.longitude !== undefined) {
        verifierCoordonnees(dto.latitude, dto.longitude);
    }
    if (dto.type) {
        const typeValid = Object.values(TypeStructure).includes(dto.type as TypeStructure);
        if (!typeValid) throw new ValidationError(`Type invalide : ${dto.type}`);

        const structure = await prisma.structureSante.findUnique({
            where: { id },
            select: {
                idStructureParente: true,
                _count: { select: { structuresEnfants: true } },
            },
        });
        if (!structure) throw new NotFoundError('Structure introuvable');
        const nouveauType = dto.type as TypeStructure;
        if (structure.idStructureParente && nouveauType !== TypeStructure.PHARMACIE) {
            throw new ValidationError('Une pharmacie hospitaliere doit rester de type PHARMACIE');
        }
        if (structure._count.structuresEnfants > 0 && !estStructureHospitaliere(nouveauType)) {
            throw new ValidationError('Une structure parente de pharmacie doit rester hospitaliere');
        }
    }
    const { type, ...rest } = dto;
    return prisma.structureSante.update({
        where: { id },
        data: { ...rest, ...(type ? { type: type as TypeStructure } : {}) }
    });
}

// ── SUPER_ADMIN : désactiver une structure ────────────────────────
export async function supprimerStructure(id: string) {
    return prisma.structureSante.update({
        where: { id },
        data: { estActive: false }
    });
}

/**
 * Accorder ou retirer le partenariat d'une structure.
 *
 * **Le drapeau n'avait aucune porte.** `estPartenaire` decide qui recoit les
 * appels de commande du quartier, mais rien dans l'application ne le levait :
 * une officine entree avec son dossier complet restait muette, et seule une
 * ecriture directe en base pouvait la reveiller.
 *
 * `partenaireDepuis` retient la date d'entree et s'efface au retrait : une
 * structure ecartee puis reprise redemarre une nouvelle periode, et l'ancienne
 * ne doit pas lui etre comptee.
 */
export async function definirPartenariat(id: string, estPartenaire: boolean) {
    const structure = await prisma.structureSante.findUnique({
        where: { id },
        select: { id: true, estActive: true },
    });
    if (!structure) throw new NotFoundError('Structure introuvable');

    // Une structure fermee ne doit pas rejoindre le circuit des commandes :
    // elle serait sollicitee sans personne pour repondre.
    if (estPartenaire && !structure.estActive) {
        throw new ValidationError('Une structure desactivee ne peut pas devenir partenaire');
    }

    return prisma.structureSante.update({
        where: { id },
        data: { estPartenaire, partenaireDepuis: estPartenaire ? new Date() : null },
    });
}

// ── ADMIN_STRUCTURE : lister ses agents ──────────────────────────
export async function getAgentsStructure(adminId: string) {
    const admin = await prisma.utilisateur.findUnique({
        where: { id: adminId }, include: { structure: true }
    });
    if (!admin?.idStructure) throw new ForbiddenError('Aucune structure assignée');
    if (admin.structure?.type === TypeStructure.PHARMACIE) {
        throw new ForbiddenError('La gestion des comptes de pharmacie est réservée au pharmacien titulaire');
    }

    // Les comptes desactives restent dans la liste, apres les autres : sans
    // eux, un agent desactive par erreur ne pouvait plus etre retrouve.
    const agents = await prisma.utilisateur.findMany({
        // Un compte supprime n'appartient plus a l'equipe : il reste en base pour
        // l'historique, pas dans la liste de travail.
        where: { idStructure: admin.idStructure, role: { in: ROLES_AUTORISES }, supprimeLe: null },
        select: {
            id: true, telephone: true, email: true, prenom: true, nom: true, role: true,
            creeLe: true, derniereConnexion: true, estActif: true,
            numeroOrdre: true, ordreVerifieLe: true,
            // 2026-12-28 : l'application d'authentification, pour la reinitialiser.
            twoFaActive: true,
            // 2026-12-15 : son equipe, jour ou nuit ; null = les deux.
            equipe: true,
            // Lot metiers : le metier propre a la structure, s'il en a un.
            metier: { select: { id: true, nom: true } },
            // Le bureau et la specialite n'existent que pour un medecin.
            medecinProfile: { select: { bureau: true, specialite: true, service: { select: { id: true, nom: true } } } },
        },
        orderBy: [{ estActif: 'desc' }, { creeLe: 'desc' }],
    });

    return agents.map(({ medecinProfile, ordreVerifieLe, twoFaActive, ...a }) => ({
        ...a,
        codeApplicationActif: twoFaActive,
        bureau: medecinProfile?.bureau ?? null,
        // Une specialite saisie a la main avant la liste est rendue sous son code.
        specialite: normaliserSpecialite(medecinProfile?.specialite) as SpecialiteMedicale | null,
        ordreVerifie: ordreVerifieLe !== null,
        service: medecinProfile?.service ?? null,
    }));
}

// ── ADMIN_STRUCTURE : créer un agent avec MDP temporaire ─────────
export async function creerAgent(adminId: string, dto: {
    telephone: string; email?: string; motDePasse?: string;
    prenom: string; nom: string; role: Role;
    /** Facultatif, et seulement pour un medecin. */
    bureau?: string;
    /** Le metier d'un medecin ; generaliste par defaut. */
    specialite?: SpecialiteMedicale;
    numeroOrdre?: string;
    /** Le service ou il exercera : un service ouvert de la structure. */
    idService?: string;
    /** Lot metiers (2026-12-04) : un metier de la structure, sur ce role de base. */
    idMetier?: string;
    /** 2026-12-15 : son equipe, jour ou nuit ; absente ou null = les deux. */
    equipe?: EquipeSoins | null;
}) {
    if (!dto.email?.trim()) {
        throw new ValidationError('Une adresse email professionnelle est obligatoire pour se connecter');
    }

    const admin = await prisma.utilisateur.findUnique({
        where: { id: adminId },
        include: { structure: true }
    });
    if (!admin?.idStructure) throw new ForbiddenError('Aucune structure assignée');
    if (dto.role === Role.PHARMACIEN) {
        throw new ForbiddenError('Creez une pharmacie pour rattacher son administrateur pharmacien');
    }
    if (admin.structure?.type === TypeStructure.PHARMACIE) {
        throw new ForbiddenError('La gestion des comptes de pharmacie est réservée au pharmacien titulaire');
    }

    if (!ROLES_AUTORISES.includes(dto.role)) {
        throw new ForbiddenError(`Vous ne pouvez pas créer un compte de type ${dto.role}`);
    }
    if (!rolesCreablesPour(admin.structure?.type).includes(dto.role)) {
        throw new ForbiddenError("Ce metier n'existe pas dans votre type de structure.");
    }
    // Le medecin et la sage-femme ont un profil de praticien : un numero
    // d'ordre, un service, un bureau. Seul le medecin a une specialite : celle
    // de la sage-femme, c'est son metier.
    // Lot metiers : un metier de cette structure, ouvert, sur ce meme role de base.
    if (dto.idMetier) {
        const metier = await prisma.metierStructure.findFirst({
            where: { id: dto.idMetier, idStructure: admin.idStructure, actif: true },
            select: { roleBase: true },
        });
        if (!metier) throw new ValidationError("Ce metier n'existe pas dans votre structure, ou il est desactive");
        if (metier.roleBase !== dto.role) throw new ValidationError('Le compte prend le metier de base de son metier');
    }
    const estMedecin = estPraticien(dto.role);
    const numeroOrdreSaisi = estMedecin ? numeroOrdreNet(dto.numeroOrdre) : null;
    const idService = estMedecin && dto.idService ? dto.idService : null;
    if (idService) await exigerServiceOuvert(admin.idStructure, idService);

    const existingTel = await prisma.utilisateur.findUnique({ where: { telephone: dto.telephone } });
    if (existingTel) throw new ConflictError('Ce numéro de téléphone est déjà utilisé');

    if (dto.email) {
        const existingEmail = await prisma.utilisateur.findUnique({ where: { email: dto.email } });
        if (existingEmail) throw new ConflictError('Cette adresse email est déjà utilisée');
    }

    if (dto.motDePasse) assertMotDePasseConforme(dto.motDePasse, dto.role, dto);
    const motDePasseTemp = dto.motDePasse || genererMotDePasseTemp();
    const motDePasseHash = await hashPassword(motDePasseTemp);
    const isTemporaire = !dto.motDePasse;

    const user = await prisma.$transaction(async (tx) => {
        const u = await tx.utilisateur.create({
            data: {
                telephone: dto.telephone, email: dto.email ?? null,
                motDePasseHash, prenom: dto.prenom, nom: dto.nom,
                role: dto.role, idStructure: admin.idStructure,
                idMetier: dto.idMetier ?? null,
                equipe: dto.equipe ?? null,
                doitChangerMotDePasse: isTemporaire,
                // Declare, pas verifie : la verification au registre de l'ordre
                // reste a l'administration nationale.
                numeroOrdre: numeroOrdreSaisi,
            }
        });

        if (dto.role === Role.ASC || dto.role === Role.ASC_SUPERVISOR) {
            await tx.ascProfile.create({ data: { idUtilisateur: u.id, idStructure: admin.idStructure } });
        }
        if (estMedecin) {
            await tx.medecinProfile.create({
                data: {
                    idUtilisateur: u.id,
                    idStructure: admin.idStructure,
                    // Facultatif : sans numerotation de bureaux, l'agent accompagne.
                    bureau: dto.bureau?.trim() || null,
                    specialite: dto.role === Role.MEDECIN ? (dto.specialite ?? 'MEDECINE_GENERALE') : null,
                    idService,
                },
            });
        }
        return u;
    });

    // ── Envoi email si adresse disponible ────────────────────────────
    if (dto.email && isTemporaire) {
        try {
            await envoyerEmailAgent({
                destinataire: dto.email,
                prenomNom: `${dto.prenom} ${dto.nom}`,
                role: dto.role,
                nomStructure: admin.structure?.nom ?? 'votre structure',
                telephone: dto.telephone,
                motDePasseTemporaire: motDePasseTemp
            });
        } catch (emailError) {
            logger.error('Erreur envoi email agent', { error: emailError });
        }
    }

    return {
        agent: { id: user.id, telephone: user.telephone, prenom: user.prenom, nom: user.nom, role: user.role },
        motDePasseTemporaire: isTemporaire ? motDePasseTemp : undefined
    };
}

// ── ADMIN_STRUCTURE : désactiver un agent ────────────────────────
export async function desactiverAgent(adminId: string, agentId: string) {
    const admin = await prisma.utilisateur.findUnique({
        where: { id: adminId },
        include: { structure: true },
    });
    if (!admin?.idStructure) throw new ForbiddenError('Aucune structure assignée');
    if (admin.structure?.type === TypeStructure.PHARMACIE) {
        throw new ForbiddenError('La gestion des comptes de pharmacie est réservée au pharmacien titulaire');
    }

    const agent = await prisma.utilisateur.findUnique({ where: { id: agentId } });
    if (!agent || agent.idStructure !== admin.idStructure) {
        throw new ForbiddenError('Cet agent n\'appartient pas à votre structure');
    }

    return prisma.utilisateur.update({ where: { id: agentId }, data: { estActif: false } });
}

/** Un agent de la structure de l'administrateur, ou un refus. */
async function agentDeMaStructure(adminId: string, agentId: string) {
    const admin = await prisma.utilisateur.findUnique({
        where: { id: adminId },
        select: { idStructure: true, structure: { select: { nom: true, type: true } } },
    });
    if (!admin?.idStructure) throw new ForbiddenError('Aucune structure assignée');
    if (admin.structure?.type === TypeStructure.PHARMACIE) {
        throw new ForbiddenError('La gestion des comptes de pharmacie est réservée au pharmacien titulaire');
    }
    const agent = await prisma.utilisateur.findUnique({
        where: { id: agentId },
        select: { id: true, idStructure: true, role: true, prenom: true, nom: true, email: true, numeroOrdre: true, estActif: true, langue: true, supprimeLe: true },
    });
    // Ni un agent d'ailleurs, ni l'administrateur lui-meme, ni un role qu'il ne gere pas.
    if (!agent || agent.idStructure !== admin.idStructure || !ROLES_AUTORISES.includes(agent.role)) {
        throw new ForbiddenError("Cet agent n'appartient pas à votre structure");
    }
    return { admin, agent };
}

/**
 * L'equipe d'un agent (2026-12-15) : jour, nuit, ou les deux (`null`).
 *
 * Elle range le personnel ; l'argent d'une equipe se compte a l'heure du
 * paiement, pas d'apres elle : changer un agent d'equipe ne deplace aucun
 * montant passe. Chaque changement va au journal d'audit, avec l'equipe
 * d'avant et d'apres.
 */
export async function definirEquipeAgent(adminId: string, agentId: string, equipe: EquipeSoins | null) {
    const { agent } = await agentDeMaStructure(adminId, agentId);
    const avant = (await prisma.utilisateur.findUnique({ where: { id: agentId }, select: { equipe: true } }))?.equipe ?? null;
    if (avant !== equipe) {
        await prisma.$transaction([
            prisma.utilisateur.update({ where: { id: agentId }, data: { equipe } }),
            prisma.journalAudit.create({
                data: {
                    action: 'EQUIPE_AGENT_MODIFIEE', ressource: 'utilisateurs', idRessource: agentId, idUtilisateur: adminId,
                    metadonnees: { avant, apres: equipe },
                },
            }),
        ]);
    }
    return { id: agent.id, nomComplet: `${agent.prenom} ${agent.nom}`, equipe };
}

/**
 * Reactiver un compte desactive. Il retrouve son role et ses droits ; ses
 * anciennes sessions ont ete refusees des la desactivation.
 */
export async function reactiverAgent(adminId: string, agentId: string) {
    const { agent } = await agentDeMaStructure(adminId, agentId);
    if (agent.estActif) throw new ConflictError('Ce compte est déjà actif.');
    if (agent.supprimeLe) throw new ConflictError('Ce compte a été supprimé : il ne se réactive pas.');
    await prisma.utilisateur.update({ where: { id: agentId }, data: { estActif: true } });
    logger.info('[AGENTS] compte reactive', { idAgent: agentId, parQui: adminId });
    return { id: agent.id, nomComplet: `${agent.prenom} ${agent.nom}` };
}

/**
 * Le metier d'un medecin : sa specialite, son numero d'ordre.
 *
 * **Changer le numero retire la verification.** Elle attestait qu'un
 * administrateur avait confronte CE numero au registre de l'ordre : elle ne
 * vaut pas pour le suivant.
 */
export async function modifierProfilAgent(adminId: string, agentId: string, dto: {
    specialite?: SpecialiteMedicale;
    numeroOrdre?: string | null;
    /** Le service du medecin ; `null` le detache. */
    idService?: string | null;
}) {
    const { admin, agent } = await agentDeMaStructure(adminId, agentId);
    if (!estPraticien(agent.role)) {
        throw new ValidationError("Seul le profil d'un médecin ou d'une sage-femme porte un numéro d'ordre et un service.");
    }
    if (dto.specialite && agent.role !== Role.MEDECIN) {
        throw new ValidationError("Une sage-femme n'a pas de spécialité : son métier en tient lieu.");
    }
    const donnees: { numeroOrdre?: string | null; ordreVerifieLe?: null; idOrdreVerifiePar?: null } = {};
    if (dto.numeroOrdre !== undefined) {
        const nouveau = numeroOrdreNet(dto.numeroOrdre);
        if (nouveau !== agent.numeroOrdre) {
            donnees.numeroOrdre = nouveau;
            donnees.ordreVerifieLe = null;
            donnees.idOrdreVerifiePar = null;
        }
    }
    if (dto.idService) await exigerServiceOuvert(admin.idStructure!, dto.idService);
    const profil: { specialite?: SpecialiteMedicale; idService?: string | null } = {};
    if (dto.specialite) profil.specialite = dto.specialite;
    if (dto.idService !== undefined) profil.idService = dto.idService;
    await prisma.$transaction(async (tx) => {
        if (Object.keys(donnees).length) await tx.utilisateur.update({ where: { id: agentId }, data: donnees });
        if (Object.keys(profil).length) {
            await tx.medecinProfile.update({ where: { idUtilisateur: agentId }, data: profil });
        }
    });
    logger.info('[AGENTS] profil modifie', { idAgent: agentId, parQui: adminId });
    return { id: agent.id, nomComplet: `${agent.prenom} ${agent.nom}` };
}

/**
 * Reinitialiser le mot de passe d'un agent qui l'a perdu.
 *
 * Un mot de passe temporaire, a changer a la premiere connexion. **Toutes ses
 * sessions sont fermees** : qui que ce soit qui tenait encore son compte
 * ouvert, il en sort. Envoye par courriel s'il a une adresse, et toujours
 * rendu une fois a l'administrateur : un courriel peut se perdre.
 */
/**
 * 2026-12-28 : telephone perdu d'un agent de sa structure. Comme pour le super
 * admin : l'application et les codes de secours sont retires, les sessions
 * fermees, l'agent prevenu ; il refait la mise en place a sa connexion.
 */
export async function reinitialiserCodeApplicationAgent(adminId: string, agentId: string, motif: string): Promise<void> {
    await agentDeMaStructure(adminId, agentId);
    // Charge a la demande : le service du code lit la cle de chiffrement au demarrage.
    const { reinitialiserCodeApplication } = await import('./code-application.service');
    await reinitialiserCodeApplication(agentId, { userId: adminId }, motif);
    logger.info('[AGENTS] code d application reinitialise', { idAgent: agentId, parQui: adminId });
}

export async function reinitialiserMotDePasseAgent(adminId: string, agentId: string) {
    const { admin, agent } = await agentDeMaStructure(adminId, agentId);
    const motDePasseTemporaire = genererMotDePasseTemp();
    const motDePasseHash = await hashPassword(motDePasseTemporaire);
    await prisma.$transaction([
        // S1b : un nouveau mot de passe leve aussi un blocage en cours.
        prisma.utilisateur.update({ where: { id: agentId }, data: { motDePasseHash, doitChangerMotDePasse: true, echecsConnexion: 0, niveauBlocage: 0, bloqueJusquA: null } }),
        prisma.session.deleteMany({ where: { idUtilisateur: agentId } }),
    ]);
    logger.info('[AGENTS] mot de passe reinitialise', { idAgent: agentId, parQui: adminId });

    let emailEnvoye: string | null = null;
    if (agent.email) {
        try {
            await envoyerReinitialisationAgent({
                destinataire: agent.email,
                prenomNom: `${agent.prenom} ${agent.nom}`,
                nomStructure: admin.structure?.nom ?? 'votre structure',
                motDePasseTemporaire,
                langue: langueDe(agent),
            });
            emailEnvoye = agent.email;
        } catch (e) {
            logger.error('[AGENTS] courriel de reinitialisation non envoye', { idAgent: agentId, erreur: e instanceof Error ? e.message : String(e) });
        }
    }
    return { motDePasseTemporaire, emailEnvoye };
}

// ── ADMIN_STRUCTURE : stats de sa structure ──────────────────────
/**
 * La structure de l'administrateur, et si elle est hospitaliere.
 *
 * C'est tout ce dont le menu a besoin. Il le lisait dans `getStatsStructure`,
 * qui compte agents, consultations et patients : quand ce calcul echouait, les
 * entrees Pharmacies et Assurances disparaissaient. Une seule ligne lue ici.
 */
export async function maStructure(adminId: string) {
    const admin = await prisma.utilisateur.findUnique({
        where: { id: adminId },
        select: { idStructure: true, structure: { select: { id: true, nom: true, type: true } } },
    });
    if (!admin?.idStructure || !admin.structure) throw new ForbiddenError('Aucune structure assignée');
    const { id, nom, type } = admin.structure;
    return { id, nom, type, hospitaliere: estStructureHospitaliere(type) };
}

export async function getStatsStructure(adminId: string) {
    const admin = await prisma.utilisateur.findUnique({
        where: { id: adminId }, include: { structure: true }
    });
    if (!admin?.idStructure) throw new ForbiddenError('Aucune structure assignée');

    const [totalAgents, totalConsultations, totalPatients, structure] = await Promise.all([
        // Meme filtre que la liste "Mes agents" : l'admin de structure n'est
        // pas un agent, le compteur affichait un de plus que la liste.
        prisma.utilisateur.count({ where: { idStructure: admin.idStructure, role: { in: ROLES_AUTORISES }, estActif: true } }),
        prisma.consultation.count({ where: { asc: { idStructure: admin.idStructure } } }),
        prisma.patientProfile.count({ where: { idStructurePreferee: admin.idStructure } }),
        prisma.structureSante.findUnique({ where: { id: admin.idStructure } })
    ]);

    return { structure, totalAgents, totalConsultations, totalPatients };
}

/**
 * Definir — ou effacer — le bureau d'un medecin (EF-03).
 *
 * **Un bureau change** : un medecin demenage, un service est redecoupe.
 * Figer la valeur a la creation du compte aurait rendu le champ faux au bout
 * de quelques mois, et un bureau faux est pire que pas de bureau : le patient
 * y va.
 *
 * `null` efface : c'est le cas de l'hopital qui ne numerote pas ses bureaux et
 * ou l'agent accompagne le patient a pied.
 */
export async function definirBureau(
    auteur: JwtPayload,
    idAgent: string,
    bureau: string | null,
): Promise<{ id: string; nomComplet: string; bureau: string | null }> {
    const admin = await prisma.utilisateur.findUnique({
        where: { id: auteur.userId },
        select: { idStructure: true },
    });
    if (!admin?.idStructure) throw new ForbiddenError('Aucune structure rattachee a ce compte');

    // Un administrateur ne touche qu'aux medecins de sa structure.
    //
    // **L'appartenance se lit sur le compte, pas sur le profil.** Les deux
    // portent un `idStructure`, et ils divergent : `creerAgent` renseigne les
    // deux, mais tout ce qui cree un medecin autrement — le jeu de
    // demonstration, les jeux de test — ne remplit que le compte. La liste des
    // agents, l'orientation et `structureDe()` lisent tous le compte ; se
    // fonder sur le profil faisait echouer le garde sur des medecins
    // parfaitement legitimes.
    const medecin = await prisma.utilisateur.findFirst({
        where: { id: idAgent, role: { in: [...ROLES_PRATICIENS] }, idStructure: admin.idStructure },
        select: { prenom: true, nom: true, medecinProfile: { select: { id: true } } },
    });
    if (!medecin) throw new NotFoundError('Medecin introuvable dans cette structure');

    // Un medecin sans profil n'a nulle part ou poser son bureau. Le cas
    // n'arrive que sur des comptes anciens, et le signaler vaut mieux que de
    // laisser l'agent cliquer sans effet.
    const profil = medecin.medecinProfile;
    if (!profil) throw new NotFoundError('Ce compte medecin n a pas de profil ou enregistrer un bureau');

    const valeur = bureau?.trim() || null;
    await prisma.medecinProfile.update({ where: { id: profil.id }, data: { bureau: valeur } });

    return {
        id: idAgent,
        nomComplet: `${medecin.prenom} ${medecin.nom}`,
        bureau: valeur,
    };
}
