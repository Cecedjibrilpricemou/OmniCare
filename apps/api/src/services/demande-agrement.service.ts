// Les demandes d'agrement : la porte par laquelle un etablissement demande
// son rattachement a la plateforme.
//
// **Ce que cette porte change.** Jusqu'ici, une structure n'entrait que par
// `POST /admin-structure/structures`, reservee a l'administration : un
// pharmacien devait trouver quelqu'un au ministere pour exister sur la
// plateforme. Ici il depose lui-meme son dossier, sans compte, et attend une
// decision.
//
// **Pourquoi aucun compte n'est cree au depot.** Un compte ouvert sur un
// dossier que personne n'a lu offrirait la plateforme a quiconque sait
// remplir un formulaire. Le compte nait de la validation.
//
// Ce service ne verifie pas qu'un agrement est authentique : personne ne peut
// le faire depuis une application. Il verifie que les pieces existent, sont
// lisibles, sont de vrais PDF, et que les references obligatoires du type
// demande sont presentes. Le reste est le travail de l'administration, et
// c'est precisement pour cela que l'ecran d'examen existe.
import { randomUUID } from 'crypto';

import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { hashPassword } from '../utils/password.utils';
import { genererMotDePasseTemp } from './admin-structure.service';
import { champEnDoublon, conflitCode } from './assurance.service';
import {
  envoyerAccuseDemandeAgrement,
  envoyerRefusDemandeAgrement,
  envoyerSuiviDemandeAgrement,
  envoyerSuiviPharmacieHospitaliere,
  envoyerValidationDemandeAgrement,
} from './email.service';
import {
  ecrireFichiers,
  estStructurePublique,
  libellePiece,
  PIECES_REQUISES,
  piecesRequisesPour,
  SOUS_AUTORISATION_DU_PARENT,
  supprimerFichiers,
  validerIdentifiants,
  validerPieces,
  type FichierRecu,
} from './piece-agrement.service';
import { estStructureHospitaliere, estStructureOfficinale, roleDuResponsable } from '../utils/officine.util';
import type { JwtPayload } from '../types/auth.types';
import {
  ActionDemandeAgrement,
  ModeEchangeAssureur,
  Role,
  RoleOfficine,
  StatutDemandeAgrement,
  TypePieceAgrement,
  TypeStructure,
} from '../config/generated/client/client';

/**
 * Les types qu'une demande peut porter.
 *
 * `POSTE` et `CENTRE` n'y sont pas : ce sont des structures publiques creees
 * par l'administration, qui n'ont personne a qui adresser une demande.
 *
 * `ASSURANCE` y est depuis le 2026-11-20. Une compagnie releve de la Banque
 * Centrale et non du ministere de la Sante, mais rien n'obligeait pour autant
 * a passer par quelqu'un de l'administration pour exister sur la plateforme :
 * elle depose son dossier comme une officine - son agrement BCRG, son extrait
 * RCCM, l'identite et la residence de son responsable - et propose son code.
 */
export const TYPES_DEMANDE: readonly TypeStructure[] = [
  TypeStructure.PHARMACIE,
  TypeStructure.CLINIQUE,
  TypeStructure.LABORATOIRE,
  TypeStructure.HOPITAL_PREF,
  TypeStructure.HOPITAL_REG,
  TypeStructure.CHU,
  TypeStructure.ASSURANCE,
];

/** Le code d'une compagnie, une fois mis en majuscules : celui des cartes. */
const FORME_CODE = /^[A-Z0-9-]{2,16}$/;

/** Le motif d'une action : dix caracteres au moins, comme le schema de la route. */
const MOTIF_MINIMUM = 10;

/**
 * Vrai pour les trois hopitaux publics - les seuls types publics qui se
 * demandent ici, un poste ou un centre etant cree par l'administration
 * elle-meme.
 *
 * La regle de fond - ni registre du commerce ni arrete d'exploitation pour
 * une structure nee d'un acte de l'Etat - vit dans le service des pieces, qui
 * la tient pour les trois portes de creation. La garder en double ici, c'etait
 * la laisser diverger au premier changement.
 */
export function estHopitalPublic(type: TypeStructure | string): boolean {
  return estStructurePublique(type);
}

/**
 * Ce que le formulaire doit reclamer pour ce type.
 *
 * **La liste vient de la table partagee**, celle qu'appliquent aussi les
 * portes de creation administrative : une demande et une creation par
 * l'administration exigent desormais les memes pieces. Deux listes qui ne
 * disent pas la meme chose finissent par servir de contournement l'une a
 * l'autre - on depose la ou l'on exige le moins.
 */
export function piecesDemandeesPour(type: TypeStructure | string): readonly TypePieceAgrement[] {
  return piecesRequisesPour(type);
}

/**
 * Les pieces qu'exige **cette** demande.
 *
 * Une pharmacie hospitaliere n'en produit aucune : elle opere sous
 * l'autorisation de son hopital, comme a la creation par l'administration.
 * Lui reclamer les quatre pieces d'une officine rendrait toute demande
 * « incomplete » et impossible a valider.
 */
function piecesExigees(type: TypeStructure | string, idStructureParente: string | null): readonly TypePieceAgrement[] {
  return piecesDemandeesPour(idStructureParente ? SOUS_AUTORISATION_DU_PARENT : type);
}

/** Reexportes pour l'ecran : le libelle et le caractere public viennent du serveur. */
export { estStructurePublique, libellePiece };

/**
 * Tous les types qui produisent un dossier, dans l'ordre de la table.
 *
 * Sert la route des pieces attendues, que lisent **les deux ecrans** : le
 * formulaire public et la creation par l'administration. Celle-ci cree aussi
 * des postes et des centres, absents des types demandables.
 */
export const TYPES_AVEC_DOSSIER = Object.keys(PIECES_REQUISES) as TypeStructure[];

/** Ce que le candidat envoie. Les champs vides sont deja ecartes par zod. */
export interface DemandeRecue {
  type: string;
  nom: string;
  prefecture: string;
  commune?: string | undefined;
  quartier?: string | undefined;
  adresse?: string | undefined;
  telephone: string;
  rccm?: string | undefined;
  numeroAgrementCreation?: string | undefined;
  numeroAgrementExploitation?: string | undefined;
  lieuAutorise?: string | undefined;
  /** Assurance seulement : le code propose pour les cartes des assures. */
  codeAssureur?: string | undefined;
  modeEchange?: 'MANUEL' | 'PORTAIL' | 'API' | undefined;
  responsable: {
    prenom: string;
    nom: string;
    telephone: string;
    email: string;
  };
}

/**
 * Le prochain numero de l'annee, de la forme `DA-2026-0001`.
 *
 * Le tri par ordre alphabetique donne bien le dernier numero parce que les
 * compteurs sont completes a quatre chiffres : `DA-2026-0009` precede
 * `DA-2026-0010`, et au-dela de neuf mille neuf cent quatre-vingt-dix-neuf,
 * `DA-2026-09999` precede encore `DA-2026-10000`.
 *
 * Deux depots simultanes peuvent viser le meme numero : l'unicite en base
 * refuse le second, et l'appelant recommence. Compter dans une transaction
 * serialisable aurait coute un verrou a chaque depot pour un cas qui se
 * produit quelques fois par an.
 */
async function prochainNumero(annee: number): Promise<string> {
  const prefixe = `DA-${annee}-`;
  const dernier = await prisma.demandeAgrement.findFirst({
    where: { numero: { startsWith: prefixe } },
    orderBy: { numero: 'desc' },
    select: { numero: true },
  });
  const rang = dernier ? Number(dernier.numero.slice(prefixe.length)) + 1 : 1;
  return `${prefixe}${String(rang).padStart(4, '0')}`;
}

/** Vrai quand Prisma refuse une ecriture pour cause de doublon. */
function estCollision(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002';
}

type DonneesDemande = Omit<Parameters<typeof prisma.demandeAgrement.create>[0]['data'], 'numero'>;

/**
 * Enregistrer une demande sous le prochain numero de l'annee.
 *
 * Trois tentatives : une collision de numero suppose deux depots dans la meme
 * fraction de seconde, trois de suite releveraient d'autre chose.
 */
async function enregistrerAvecNumero(data: DonneesDemande) {
  for (let essai = 0; ; essai += 1) {
    const numero = await prochainNumero(new Date().getFullYear());
    try {
      return await prisma.demandeAgrement.create({
        data: { ...data, numero } as Parameters<typeof prisma.demandeAgrement.create>[0]['data'],
        select: { id: true, numero: true, deposeLe: true },
      });
    } catch (e) {
      if (!estCollision(e) || essai === 2) throw e;
      logger.warn('[AGREMENT] numero de dossier deja pris, nouvelle tentative', { numero });
    }
  }
}

/**
 * Deposer une demande.
 *
 * L'ordre des controles n'est pas indifferent : **tout ce qui peut refuser le
 * dossier passe avant la premiere ecriture.** Un dossier incomplet ne doit
 * laisser derriere lui ni fichier sur le disque, ni ligne en base, ni numero
 * consomme.
 */
export async function deposer(
  dto: DemandeRecue,
  fichiers: readonly FichierRecu[],
  libelles: Readonly<Record<string, string | undefined>> = {},
) {
  if (!TYPES_DEMANDE.includes(dto.type as TypeStructure)) {
    throw new ValidationError("Ce type d'établissement ne se demande pas ici.");
  }
  const type = dto.type as TypeStructure;

  // `validerIdentifiants` applique seule la regle des structures publiques :
  // elle efface le RCCM et l'arrete d'exploitation d'un hopital, et exige la
  // reference de l'acte qui le cree. La repeter ici l'aurait laissee diverger.
  const identifiants = validerIdentifiants(type, dto);

  // Une piece complementaire n'a pas sa place dans une demande, et ce n'est
  // pas un choix de confort : `corpsJsonMultipart` remplace le corps de la
  // requete par le contenu du champ `donnees`, si bien que les champs texte
  // qui portaient les libelles ont disparu avant d'arriver ici. Une piece
  // `AUTRE` echouerait donc sur un message parlant de libelle manquant, que
  // le candidat ne pourrait pas corriger. On le dit franchement, et avant
  // tout le reste : une demande recoit les pieces exigees, qui sont toutes
  // obligatoires, et rien d'autre.
  if (fichiers.some((f) => f.fieldname === TypePieceAgrement.AUTRE)) {
    throw new ValidationError(
      'Une demande ne reçoit que les pièces exigées pour son type : les pièces complémentaires ne sont pas acceptées ici.',
    );
  }

  // `SOUS_AUTORISATION_DU_PARENT` n'exige aucune piece : on garde de
  // `validerPieces` la verification des octets, des noms de champ et des
  // doublons, et on nomme nous-memes ce qui manque - avec les libelles que le
  // candidat reconnait.
  const validees = validerPieces(SOUS_AUTORISATION_DU_PARENT, fichiers, libelles);
  const presentes = new Set(validees.map((p) => p.type));
  const manquantes = piecesDemandeesPour(type).filter((p) => !presentes.has(p));
  if (manquantes.length > 0) {
    throw new ValidationError(
      `Dossier incomplet : il manque ${manquantes.map((p) => libellePiece(type, p)).join(', ')}.`,
    );
  }

  // **Le code d'une compagnie, verifie des le depot.** Il figurera sur les
  // cartes de ses assures : deja pris par une compagnie, ou propose par une
  // autre demande en cours, il ferait refuser le dossier au moment de la
  // decision, quand le candidat a deja tout fourni. Il sera reverifie a la
  // validation.
  const assurance = type === TypeStructure.ASSURANCE;
  const codeAssureur = assurance ? (dto.codeAssureur ?? '').trim().toUpperCase() : null;
  if (codeAssureur !== null) {
    if (!FORME_CODE.test(codeAssureur)) {
      throw new ValidationError(
        'Proposez le code de la compagnie : 2 à 16 lettres, chiffres ou tirets. Il figurera sur les cartes des assurés.',
      );
    }
    const pris = await prisma.assureur.findUnique({ where: { code: codeAssureur }, select: { id: true } });
    if (pris) throw conflitCode(codeAssureur);
    const propose = await prisma.demandeAgrement.findFirst({
      where: {
        codeAssureur,
        statut: { in: [StatutDemandeAgrement.RECUE, StatutDemandeAgrement.EN_ANALYSE] },
      },
      select: { numero: true },
    });
    if (propose) {
      throw new ConflictError(
        `Le code ${codeAssureur} est déjà proposé par une autre demande en cours d'examen : choisissez-en un autre.`,
      );
    }
  }

  // Un meme etablissement qui redepose pendant l'examen ferait deux dossiers
  // a instruire pour une seule officine. Son numero de telephone est ce qui
  // l'identifie le plus surement avant qu'il n'existe en base.
  const enCours = await prisma.demandeAgrement.findFirst({
    where: {
      telephone: dto.telephone,
      statut: { in: [StatutDemandeAgrement.RECUE, StatutDemandeAgrement.EN_ANALYSE] },
    },
    select: { numero: true },
  });
  if (enCours) {
    throw new ConflictError(
      `Une demande est déjà en cours d'examen pour ce numéro de téléphone (dossier ${enCours.numero}).`,
    );
  }

  // Le compte du responsable naitra de la validation. Verifier des maintenant
  // que son telephone est libre evite de refuser le dossier au moment de la
  // decision, quand le candidat a deja tout fourni. La verification sera
  // refaite a la validation : des mois peuvent passer.
  const telPris = await prisma.utilisateur.findUnique({
    where: { telephone: dto.responsable.telephone },
    select: { id: true },
  });
  if (telPris) {
    throw new ConflictError('Ce numéro de téléphone du responsable est déjà utilisé par un compte.');
  }
  const emailPris = await prisma.utilisateur.findUnique({
    where: { email: dto.responsable.email },
    select: { id: true },
  });
  if (emailPris) {
    throw new ConflictError('Cette adresse email du responsable est déjà utilisée par un compte.');
  }

  const fichiersEcrits = await ecrireFichiers(validees);

  const donnees = {
    type,
    nom: dto.nom.trim(),
    prefecture: dto.prefecture.trim(),
    commune: dto.commune?.trim() || null,
    quartier: dto.quartier?.trim() || null,
    adresse: dto.adresse?.trim() || null,
    telephone: dto.telephone,
    ...identifiants,
    responsablePrenom: dto.responsable.prenom.trim(),
    responsableNom: dto.responsable.nom.trim(),
    responsableTelephone: dto.responsable.telephone,
    responsableEmail: dto.responsable.email.trim().toLowerCase(),
    codeAssureur,
    modeEchange: assurance && dto.modeEchange ? (dto.modeEchange as ModeEchangeAssureur) : null,
  };

  let demande: { id: string; numero: string; deposeLe: Date } | null = null;
  try {
    demande = await enregistrerAvecNumero({
      ...donnees,
      pieces: {
        create: fichiersEcrits.map((p) => ({
          type: p.type,
          fichier: p.fichier,
          taille: p.taille,
          libelle: p.libelle,
        })),
      },
    });
  } catch (e) {
    // La demande n'existe pas : ses fichiers ne doivent pas survivre.
    await supprimerFichiers(fichiersEcrits.map((p) => p.fichier));
    throw e;
  }

  logger.info('[AGREMENT] demande deposee', {
    numero: demande!.numero,
    type,
    pieces: fichiersEcrits.length,
  });

  // L'accuse part apres l'enregistrement, et son echec ne le defait pas : le
  // dossier est recu, meme si le courriel ne part pas. Le candidat verra son
  // numero a l'ecran de toute facon.
  try {
    await envoyerAccuseDemandeAgrement({
      destinataire: donnees.responsableEmail,
      prenomNom: `${donnees.responsablePrenom} ${donnees.responsableNom}`,
      nomStructure: donnees.nom,
      numero: demande!.numero,
    });
  } catch (e) {
    logger.error("[AGREMENT] accuse de reception non envoye", {
      numero: demande!.numero,
      erreur: e instanceof Error ? e.message : String(e),
    });
  }

  return {
    numero: demande!.numero,
    statut: StatutDemandeAgrement.RECUE,
    deposeLe: demande!.deposeLe.toISOString(),
  };
}

// ── La pharmacie d'un hopital, demandee par son administrateur ────

/** Ce que l'administrateur d'un hopital envoie pour ouvrir sa pharmacie. */
export interface DemandePharmacieRecue {
  nom: string;
  prefecture: string;
  commune?: string | undefined;
  quartier?: string | undefined;
  adresse?: string | undefined;
  telephone?: string | undefined;
  pharmacien: { prenom: string; nom: string; telephone: string; email: string };
}

/** Les demandes encore a l'examen : ni validees, ni refusees. */
const STATUTS_OUVERTS = [StatutDemandeAgrement.RECUE, StatutDemandeAgrement.EN_ANALYSE];

/** L'hopital de l'administrateur, s'il peut ouvrir une pharmacie. */
async function hopitalDe(auteur: JwtPayload) {
  const admin = await prisma.utilisateur.findUnique({
    where: { id: auteur.userId },
    select: {
      prenom: true, nom: true, email: true,
      structure: { select: { id: true, nom: true, type: true, commune: true, quartier: true, telephone: true } },
    },
  });
  if (!admin?.structure || !estStructureHospitaliere(admin.structure.type)) {
    throw new ForbiddenError('Seul un administrateur hospitalier peut demander une pharmacie hospitalière.');
  }
  return { admin, hopital: admin.structure };
}

/**
 * Demander l'ouverture d'une pharmacie au sein de son hopital.
 *
 * **Une demande, et non plus une creation.** L'administrateur d'un hopital
 * ouvrait seul une pharmacie et le compte de son titulaire : une officine
 * apparaissait sur la plateforme, prenait des ordonnances et vendait, sans que
 * l'administration l'ait jamais vue passer. La demande suit desormais le
 * circuit des agrements - recue, en cours d'analyse, validee ou refusee, avec
 * un motif a chaque etape - et c'est la validation qui fait naitre la
 * pharmacie et le compte.
 *
 * Aucune piece n'est demandee : la pharmacie opere sous l'autorisation de son
 * hopital. Aucun mot de passe n'est recu ni garde : celui du titulaire nait a
 * la validation et part a sa propre adresse, d'ou l'adresse obligatoire.
 */
export async function deposerPharmacieHospitaliere(auteur: JwtPayload, dto: DemandePharmacieRecue) {
  const { admin, hopital } = await hopitalDe(auteur);
  const nom = dto.nom.trim();

  // Deux demandes pour la meme pharmacie feraient deux dossiers a instruire.
  const enCours = await prisma.demandeAgrement.findFirst({
    where: {
      idStructureParente: hopital.id,
      nom: { equals: nom, mode: 'insensitive' },
      statut: { in: STATUTS_OUVERTS },
    },
    select: { numero: true },
  });
  if (enCours) {
    throw new ConflictError(`Une demande est déjà en cours d'examen pour la pharmacie « ${nom} » (dossier ${enCours.numero}).`);
  }

  // Le compte du titulaire naitra de la validation : verifier des maintenant
  // que son telephone et son adresse sont libres evite un refus tardif. Les
  // deux le seront de nouveau a la validation.
  const email = dto.pharmacien.email.trim().toLowerCase();
  if (await prisma.utilisateur.findUnique({ where: { telephone: dto.pharmacien.telephone }, select: { id: true } })) {
    throw new ConflictError('Ce numéro de téléphone du pharmacien est déjà utilisé par un compte.');
  }
  if (await prisma.utilisateur.findUnique({ where: { email }, select: { id: true } })) {
    throw new ConflictError('Cette adresse email du pharmacien est déjà utilisée par un compte.');
  }

  const demande = await enregistrerAvecNumero({
    type: TypeStructure.PHARMACIE,
    nom,
    prefecture: dto.prefecture.trim(),
    // Ce que l'administrateur ne precise pas est celui de son hopital : la
    // pharmacie est dans ses murs. « Inconnue » se dit null, pas chaine vide.
    commune: dto.commune?.trim() || hopital.commune || null,
    quartier: dto.quartier?.trim() || hopital.quartier || null,
    adresse: dto.adresse?.trim() || null,
    telephone: dto.telephone?.trim() || hopital.telephone || dto.pharmacien.telephone,
    responsablePrenom: dto.pharmacien.prenom.trim(),
    responsableNom: dto.pharmacien.nom.trim(),
    responsableTelephone: dto.pharmacien.telephone,
    responsableEmail: email,
    idStructureParente: hopital.id,
    idDeposePar: auteur.userId,
  });

  logger.info('[AGREMENT] pharmacie hospitaliere demandee', {
    numero: demande.numero,
    idStructureParente: hopital.id,
    parQui: auteur.userId,
  });

  if (admin.email) {
    try {
      await envoyerSuiviPharmacieHospitaliere({
        destinataire: admin.email,
        prenomNom: `${admin.prenom} ${admin.nom}`,
        nomPharmacie: nom,
        nomHopital: hopital.nom,
        numero: demande.numero,
        etape: 'RECUE',
      });
    } catch (e) {
      logger.error('[AGREMENT] accuse de la demande de pharmacie non envoye', {
        numero: demande.numero,
        erreur: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return {
    numero: demande.numero,
    statut: StatutDemandeAgrement.RECUE,
    deposeLe: demande.deposeLe.toISOString(),
  };
}

/**
 * Les demandes de pharmacie de l'hopital, pour que son administrateur les
 * suive : ou en est chacune, et le dernier motif de l'administration.
 */
export async function listerDemandesPharmacie(auteur: JwtPayload) {
  const { hopital } = await hopitalDe(auteur);
  const demandes = await prisma.demandeAgrement.findMany({
    where: { idStructureParente: hopital.id },
    orderBy: { deposeLe: 'desc' },
    select: {
      id: true, numero: true, statut: true, nom: true, deposeLe: true, examineLe: true,
      responsablePrenom: true, responsableNom: true,
      evenements: { select: { motif: true }, orderBy: { creeLe: 'desc' }, take: 1 },
    },
  });
  return demandes.map((d) => ({
    id: d.id,
    numero: d.numero,
    statut: d.statut,
    nom: d.nom,
    titulaire: `${d.responsablePrenom} ${d.responsableNom}`,
    dernierMotif: d.evenements[0]?.motif ?? null,
    deposeLe: d.deposeLe.toISOString(),
    examineLe: d.examineLe?.toISOString() ?? null,
  }));
}

// ── L'examen, cote administration ────────────────────────────────

/**
 * Le filtre de la liste. `EN_COURS` : ce qui attend encore une decision
 * (recue ou en analyse), ce que l'agent ouvre d'abord. Un etat inconnu ne
 * part pas tel quel a la base : il vaut « tout ».
 */
function filtreAgrement(statut?: string) {
  if (statut === 'EN_COURS') {
    return { where: { statut: { in: [StatutDemandeAgrement.RECUE, StatutDemandeAgrement.EN_ANALYSE] } } };
  }
  if (statut && (Object.values(StatutDemandeAgrement) as string[]).includes(statut)) {
    return { where: { statut: statut as StatutDemandeAgrement } };
  }
  return {};
}

/** Ce que la liste affiche : de quoi trier, pas de quoi instruire. */
export async function lister(statut?: string) {
  const demandes = await prisma.demandeAgrement.findMany({
    ...filtreAgrement(statut),
    orderBy: { deposeLe: 'desc' },
    select: {
      id: true, numero: true, statut: true, type: true, nom: true,
      prefecture: true, commune: true, quartier: true, telephone: true,
      deposeLe: true,
      responsablePrenom: true, responsableNom: true,
      structureParente: { select: { nom: true } },
      _count: { select: { pieces: true } },
    },
  });

  return demandes.map((d) => ({
    id: d.id,
    numero: d.numero,
    statut: d.statut,
    type: d.type,
    nom: d.nom,
    prefecture: d.prefecture,
    commune: d.commune,
    quartier: d.quartier,
    telephone: d.telephone,
    deposeLe: d.deposeLe.toISOString(),
    responsable: `${d.responsablePrenom} ${d.responsableNom}`,
    nombrePieces: d._count.pieces,
    structureParente: d.structureParente?.nom ?? null,
  }));
}

/**
 * Le dossier complet, tel que l'agent doit le voir pour decider.
 *
 * `manquantes` est recalculee a la lecture et non figee au depot : si la liste
 * des pieces exigees change, un dossier ancien doit se montrer incomplet
 * plutot que de paraitre conforme a une regle disparue.
 */
export async function detail(id: string) {
  const d = await prisma.demandeAgrement.findUnique({
    where: { id },
    select: {
      id: true, numero: true, statut: true, type: true, nom: true,
      prefecture: true, commune: true, quartier: true, adresse: true,
      telephone: true, rccm: true,
      numeroAgrementCreation: true, numeroAgrementExploitation: true,
      lieuAutorise: true,
      responsablePrenom: true, responsableNom: true,
      responsableTelephone: true, responsableEmail: true,
      motifRefus: true, examineLe: true, idStructureCreee: true,
      codeAssureur: true, modeEchange: true,
      deposeLe: true,
      examinePar: { select: { prenom: true, nom: true } },
      idStructureParente: true,
      structureParente: { select: { id: true, nom: true } },
      deposePar: { select: { prenom: true, nom: true } },
      pieces: {
        select: { id: true, type: true, taille: true, libelle: true, deposeLe: true },
        orderBy: { deposeLe: 'asc' },
      },
      evenements: {
        select: {
          id: true, action: true, motif: true, emailEnvoye: true, creeLe: true,
          auteur: { select: { prenom: true, nom: true } },
        },
        orderBy: { creeLe: 'asc' },
      },
    },
  });
  if (!d) throw new NotFoundError('Demande introuvable');

  const presentes = new Set(d.pieces.map((p) => p.type));
  const manquantes = piecesExigees(d.type, d.idStructureParente).filter((p) => !presentes.has(p));

  return {
    id: d.id,
    numero: d.numero,
    statut: d.statut,
    type: d.type,
    nom: d.nom,
    prefecture: d.prefecture,
    commune: d.commune,
    quartier: d.quartier,
    adresse: d.adresse,
    telephone: d.telephone,
    rccm: d.rccm,
    numeroAgrementCreation: d.numeroAgrementCreation,
    numeroAgrementExploitation: d.numeroAgrementExploitation,
    lieuAutorise: d.lieuAutorise,
    estHopitalPublic: estHopitalPublic(d.type),
    responsable: {
      prenom: d.responsablePrenom,
      nom: d.responsableNom,
      telephone: d.responsableTelephone,
      email: d.responsableEmail,
    },
    pieces: d.pieces.map((p) => ({
      id: p.id,
      type: p.type,
      libelle: p.libelle ?? libellePiece(d.type, p.type),
      taille: p.taille,
      deposeLe: p.deposeLe.toISOString(),
    })),
    manquantes: manquantes.map((p) => ({ type: p, libelle: libellePiece(d.type, p) })),
    complet: manquantes.length === 0,
    motifRefus: d.motifRefus,
    examineLe: d.examineLe?.toISOString() ?? null,
    examinePar: d.examinePar ? `${d.examinePar.prenom} ${d.examinePar.nom}` : null,
    idStructureCreee: d.idStructureCreee,
    codeAssureur: d.codeAssureur,
    modeEchange: d.modeEchange,
    // Une pharmacie hospitaliere : l'hopital qui l'ouvre, et qui l'a demandee.
    structureParente: d.structureParente,
    deposePar: d.deposePar ? `${d.deposePar.prenom} ${d.deposePar.nom}` : null,
    // Chaque action, son motif, et si le courriel est **parti** : l'agent qui
    // reprend le dossier sait ce qui a deja ete dit au candidat.
    historique: d.evenements.map((e) => ({
      id: e.id,
      action: e.action,
      motif: e.motif,
      emailEnvoye: e.emailEnvoye,
      auteur: e.auteur ? `${e.auteur.prenom} ${e.auteur.nom}` : null,
      creeLe: e.creeLe.toISOString(),
    })),
    deposeLe: d.deposeLe.toISOString(),
  };
}

/**
 * La demande, si elle peut encore etre decidee.
 *
 * **Une decision ne se reprend pas.** Revalider une demande refusee creerait
 * une structure sans que le candidat ait rien redepose ; refuser une demande
 * validee laisserait une structure vivante rattachee a un dossier refuse.
 * Dans les deux cas, l'etat visible mentirait sur la realite.
 */
async function demandeOuverte(id: string) {
  const d = await prisma.demandeAgrement.findUnique({
    where: { id },
    select: { id: true, numero: true, statut: true, type: true, nom: true },
  });
  if (!d) throw new NotFoundError('Demande introuvable');
  if (d.statut === StatutDemandeAgrement.VALIDEE) {
    throw new ConflictError(`Le dossier ${d.numero} a déjà été validé.`);
  }
  if (d.statut === StatutDemandeAgrement.REFUSEE) {
    throw new ConflictError(`Le dossier ${d.numero} a déjà été refusé.`);
  }
  return d;
}

/** Le motif d'une action : il part tel quel au candidat, il doit lui dire quelque chose. */
function verifierMotif(motif: string | undefined): string {
  const net = (motif ?? '').trim();
  if (net.length < MOTIF_MINIMUM) {
    throw new ValidationError(
      'Le motif doit être explicite : au moins dix caractères, pour que le candidat sache où en est son dossier.',
    );
  }
  return net;
}

/** Une ligne d'historique, creee dans la meme ecriture que le changement d'etat. */
function evenement(idEvenement: string, action: ActionDemandeAgrement, motif: string, user: JwtPayload) {
  return { id: idEvenement, action, motif, idAuteur: user.userId };
}

/**
 * Noter que le courriel est **parti**.
 *
 * Apres l'envoi, jamais avant : l'historique doit dire ce qui s'est passe.
 * Un echec ici ne defait pas la decision, deja enregistree.
 */
async function marquerEmailEnvoye(idEvenement: string, numero: string): Promise<void> {
  try {
    await prisma.evenementDemandeAgrement.update({ where: { id: idEvenement }, data: { emailEnvoye: true } });
  } catch (e) {
    logger.error("[AGREMENT] envoi du courriel non note dans l'historique", {
      numero,
      erreur: e instanceof Error ? e.message : String(e),
    });
  }
}

/** Les coordonnees du candidat, pour lui ecrire. */
async function candidat(id: string) {
  return prisma.demandeAgrement.findUniqueOrThrow({
    where: { id },
    select: {
      numero: true, nom: true,
      responsablePrenom: true, responsableNom: true, responsableEmail: true,
      structureParente: { select: { nom: true } },
      deposePar: { select: { prenom: true, nom: true, email: true } },
    },
  });
}

type Candidat = Awaited<ReturnType<typeof candidat>>;

/**
 * Une pharmacie hospitaliere : le suivi va a l'administrateur qui l'a
 * demandee, et non au pharmacien, qui n'a rien depose.
 *
 * Renvoie `null` pour une demande ordinaire - l'appelant ecrit alors au
 * candidat -, sinon si un courriel est parti : un administrateur sans adresse
 * n'en recoit pas, il suit sa demande a l'ecran.
 */
async function suiviHospitalier(
  c: Candidat,
  etape: 'EN_ANALYSE' | 'VALIDEE' | 'REFUSEE',
  motif: string,
): Promise<boolean | null> {
  if (!c.structureParente) return null;
  if (!c.deposePar?.email) return false;
  await envoyerSuiviPharmacieHospitaliere({
    destinataire: c.deposePar.email,
    prenomNom: `${c.deposePar.prenom} ${c.deposePar.nom}`,
    nomPharmacie: c.nom,
    nomHopital: c.structureParente.nom,
    numero: c.numero,
    etape,
    motif,
  });
  return true;
}

/**
 * Mettre un dossier en cours de verification, avec un motif envoye au
 * candidat.
 *
 * **Le geste se repete.** Une piece illisible, puis une reference a confirmer
 * aupres de la Banque Centrale : chaque fois, le candidat doit savoir ce qu'on
 * attend de lui, et l'historique garde chaque motif. Le dossier reste en
 * verification tant qu'aucune decision n'est prise.
 */
export async function mettreEnAnalyse(user: JwtPayload, id: string, motif: string) {
  const motifNet = verifierMotif(motif);
  const d = await demandeOuverte(id);
  const idEvenement = randomUUID();

  await prisma.demandeAgrement.update({
    where: { id },
    data: {
      statut: StatutDemandeAgrement.EN_ANALYSE,
      idExaminePar: user.userId,
      evenements: { create: evenement(idEvenement, ActionDemandeAgrement.MISE_EN_VERIFICATION, motifNet, user) },
    },
  });
  logger.info('[AGREMENT] dossier mis en verification', { numero: d.numero, parQui: user.userId });

  const c = await candidat(id);
  try {
    const hospitalier = await suiviHospitalier(c, 'EN_ANALYSE', motifNet);
    if (hospitalier !== null) {
      if (hospitalier) await marquerEmailEnvoye(idEvenement, c.numero);
      return detail(id);
    }
    await envoyerSuiviDemandeAgrement({
      destinataire: c.responsableEmail,
      prenomNom: `${c.responsablePrenom} ${c.responsableNom}`,
      nomStructure: c.nom,
      numero: c.numero,
      motif: motifNet,
    });
    await marquerEmailEnvoye(idEvenement, c.numero);
  } catch (e) {
    logger.error('[AGREMENT] mise en verification non notifiee', {
      numero: c.numero,
      erreur: e instanceof Error ? e.message : String(e),
    });
  }

  return detail(id);
}

/**
 * Valider : faire naitre la structure et le compte de son responsable.
 *
 * Trois ecritures qui doivent tenir ensemble - la structure, le rattachement
 * des pieces, le compte - donc une transaction. Les pieces ne sont pas
 * recopiees : elles recoivent l'identifiant de la structure et gardent celui
 * de la demande, si bien qu'aucun fichier ne bouge sur le disque et que
 * l'origine du dossier reste lisible.
 *
 * Le mot de passe temporaire ne sort **ni dans la reponse, ni dans les
 * journaux** : il part par courriel au responsable, et lui seul le voit. Il
 * est a changer des la premiere connexion.
 */
export async function valider(
  user: JwtPayload,
  id: string,
  motif: string,
  codeCorrige?: string | undefined,
) {
  const motifNet = verifierMotif(motif);
  const ouverte = await demandeOuverte(id);
  const d = await prisma.demandeAgrement.findUniqueOrThrow({
    where: { id },
    select: {
      numero: true, type: true, nom: true, prefecture: true, commune: true,
      quartier: true, adresse: true, telephone: true, rccm: true,
      numeroAgrementCreation: true, numeroAgrementExploitation: true,
      lieuAutorise: true,
      responsablePrenom: true, responsableNom: true,
      responsableTelephone: true, responsableEmail: true,
      codeAssureur: true, modeEchange: true,
      idStructureParente: true,
      structureParente: { select: { estActive: true } },
    },
  });
  const assurance = d.type === TypeStructure.ASSURANCE;

  // Une pharmacie ne s'ouvre pas dans un hopital desactive entre-temps.
  if (d.idStructureParente && !d.structureParente?.estActive) {
    throw new ConflictError("L'établissement qui demande cette pharmacie n'est plus actif : la demande ne peut pas être validée.");
  }

  // Le dossier doit encore etre complet : la liste des pieces exigees peut
  // avoir change depuis le depot.
  const pieces = await prisma.pieceAgrement.findMany({
    where: { idDemande: id },
    select: { type: true },
  });
  const presentes = new Set(pieces.map((p) => p.type));
  const manquantes = piecesExigees(d.type, d.idStructureParente).filter((p) => !presentes.has(p));
  if (manquantes.length > 0) {
    throw new ValidationError(
      `Dossier incomplet : il manque ${manquantes.map((p) => libellePiece(d.type, p)).join(', ')}.`,
    );
  }

  // Refait au moment de decider : des mois ont pu passer depuis le depot, et
  // le telephone du responsable a pu servir entretemps.
  const telPris = await prisma.utilisateur.findUnique({
    where: { telephone: d.responsableTelephone },
    select: { id: true },
  });
  if (telPris) {
    throw new ConflictError(
      'Le numéro de téléphone du responsable est désormais utilisé par un autre compte : la demande ne peut pas être validée en l’état.',
    );
  }
  const emailPris = await prisma.utilisateur.findUnique({
    where: { email: d.responsableEmail },
    select: { id: true },
  });
  if (emailPris) {
    throw new ConflictError(
      'L’adresse email du responsable est désormais utilisée par un autre compte : la demande ne peut pas être validée en l’état.',
    );
  }

  // **Le code de la compagnie, verifie au moment de decider.** Le candidat
  // l'a propose ; l'administration peut le corriger, et il a pu etre pris par
  // une autre compagnie depuis le depot. Il doit etre libre maintenant.
  let codeAssureur: string | null = null;
  if (assurance) {
    codeAssureur = (codeCorrige ?? d.codeAssureur ?? '').trim().toUpperCase();
    if (!FORME_CODE.test(codeAssureur)) {
      throw new ValidationError(
        'Renseignez le code de la compagnie : 2 à 16 lettres, chiffres ou tirets. Il figurera sur les cartes des assurés.',
      );
    }
    const pris = await prisma.assureur.findUnique({ where: { code: codeAssureur }, select: { id: true } });
    if (pris) throw conflitCode(codeAssureur);
  }

  const motDePasseTemp = genererMotDePasseTemp();
  const motDePasseHash = await hashPassword(motDePasseTemp);
  const idEvenement = randomUUID();

  let resultat;
  try {
    resultat = await prisma.$transaction(async (tx) => {
      const structure = await tx.structureSante.create({
        data: {
          nom: d.nom,
          type: d.type,
          idStructureParente: d.idStructureParente,
          prefecture: d.prefecture,
          commune: d.commune,
          quartier: d.quartier,
          adresse: d.adresse,
          telephone: d.telephone,
          rccm: d.rccm,
          numeroAgrementCreation: d.numeroAgrementCreation,
          numeroAgrementExploitation: d.numeroAgrementExploitation,
          lieuAutorise: d.lieuAutorise,
          estActive: true,
          // **Partenaire des la validation.** Une officine qui a produit son
          // agrement, son diplome et son inscription a l'ordre, et dont le
          // dossier a ete examine, a franchi une barriere autrement plus haute
          // qu'une convention commerciale. La laisser hors du circuit des
          // commandes - sans qu'aucun ecran ne puisse l'y faire entrer - revenait
          // a valider un dossier pour rien.
          //
          // Une assurance ne recoit pas de commandes : elle nait comme par la
          // creation directe de l'onglet Assurances, sans ce drapeau.
          ...(assurance ? {} : { estPartenaire: true, partenaireDepuis: new Date() }),
        },
        select: { id: true },
      });

      // La compagnie nait avec sa structure, comme par la creation directe :
      // l'une sans l'autre laissait un responsable devant « Cette structure
      // n'est rattachee a aucune compagnie d'assurance ».
      if (codeAssureur) {
        await tx.assureur.create({
          data: {
            nom: d.nom,
            code: codeAssureur,
            telephone: d.telephone,
            modeEchange: d.modeEchange ?? ModeEchangeAssureur.MANUEL,
            idStructure: structure.id,
          },
          select: { id: true },
        });
      }

      await tx.pieceAgrement.updateMany({
        where: { idDemande: id },
        data: { idStructure: structure.id },
      });

      /**
       * **Le role depend du type, et c'est tout l'enjeu de ce bloc.**
       *
       * Une officine validee donnait un `ADMIN_STRUCTURE`, comme les autres.
       * Son titulaire arrivait alors sur un tableau de bord qui compte des
       * consultations et des patients rattaches - qu'une pharmacie n'a pas -,
       * et l'espace officine lui etait ferme : ni stock, ni commande, ni
       * caisse, ni ordonnance recue. Il ne pouvait litteralement rien faire.
       *
       * La creation par l'administration, elle, faisait deja un `PHARMACIEN`
       * titulaire. Deux portes, deux resultats pour le meme metier : c'est la
       * porte la plus recente qui avait tort.
       */
      // La correspondance entre le type de structure et le role de son
      // responsable n'est ecrite qu'a un seul endroit : les portes de creation
      // la lisent, elles ne la redecident pas.
      const officine = estStructureOfficinale(d.type);

      const compte = await tx.utilisateur.create({
        data: {
          telephone: d.responsableTelephone,
          email: d.responsableEmail,
          motDePasseHash,
          prenom: d.responsablePrenom,
          nom: d.responsableNom,
          role: roleDuResponsable(d.type),
          idStructure: structure.id,
          doitChangerMotDePasse: true,
        },
        select: { id: true },
      });

      // Le profil d'officine porte ce que le role ne dit pas : **titulaire**, et
      // responsable. C'est lui qui distingue le patron de son caissier, qui
      // porte pourtant le meme role.
      if (officine) {
        await tx.pharmacienProfile.create({
          data: {
            idUtilisateur: compte.id,
            idStructure: structure.id,
            estResponsable: true,
            roleOfficine: RoleOfficine.TITULAIRE,
          },
        });
      }

      await tx.demandeAgrement.update({
        where: { id },
        data: {
          statut: StatutDemandeAgrement.VALIDEE,
          idStructureCreee: structure.id,
          idExaminePar: user.userId,
          examineLe: new Date(),
          motifRefus: null,
          // Le code retenu, s'il a ete corrige : le dossier dit ce qui a ete cree.
          ...(codeAssureur ? { codeAssureur } : {}),
          evenements: { create: evenement(idEvenement, ActionDemandeAgrement.VALIDATION, motifNet, user) },
        },
      });

      return structure;
    });
  } catch (e) {
    // Deux agents valident deux compagnies au meme code a la meme seconde :
    // le controle passe pour les deux, la base refuse la seconde.
    if (codeAssureur && champEnDoublon(e) === 'code') throw conflitCode(codeAssureur);
    throw e;
  }

  logger.info('[AGREMENT] demande validee', {
    numero: ouverte.numero,
    type: d.type,
    idStructure: resultat.id,
    parQui: user.userId,
  });

  // Le courriel part apres le commit : la structure existe, le compte aussi.
  // Son echec n'annule rien - mais il laisse le responsable sans ses
  // identifiants : il est journalise comme une erreur, et l'historique le
  // montre a l'administration, qui doit le rappeler.
  try {
    await envoyerValidationDemandeAgrement({
      destinataire: d.responsableEmail,
      prenomNom: `${d.responsablePrenom} ${d.responsableNom}`,
      nomStructure: d.nom,
      numero: ouverte.numero,
      motif: motifNet,
      telephone: d.responsableTelephone,
      motDePasseTemporaire: motDePasseTemp,
      codeAssureur,
    });
    await marquerEmailEnvoye(idEvenement, ouverte.numero);
  } catch (e) {
    logger.error('[AGREMENT] identifiants non envoyes apres validation', {
      numero: ouverte.numero,
      erreur: e instanceof Error ? e.message : String(e),
    });
  }

  // Une pharmacie hospitaliere : l'administrateur qui l'a demandee l'apprend
  // aussi - sans mot de passe, celui-ci n'appartient qu'au titulaire.
  try {
    await suiviHospitalier(await candidat(id), 'VALIDEE', motifNet);
  } catch (e) {
    logger.error("[AGREMENT] validation de la pharmacie non notifiee a l'hopital", {
      numero: ouverte.numero,
      erreur: e instanceof Error ? e.message : String(e),
    });
  }

  return detail(id);
}

/**
 * Refuser, avec un motif.
 *
 * Le motif est **obligatoire ici et non dans le schema** : une base ne sait
 * pas conditionner une colonne a la valeur d'une autre. Sans motif, le
 * candidat redepose un dossier identique et l'administration reexamine la
 * meme chose.
 *
 * Les pieces ne sont pas detruites : elles sont la preuve de ce sur quoi la
 * decision a porte.
 */
export async function refuser(user: JwtPayload, id: string, motif: string) {
  const motifNet = verifierMotif(motif);
  const d = await demandeOuverte(id);
  const idEvenement = randomUUID();

  await prisma.demandeAgrement.update({
    where: { id },
    data: {
      statut: StatutDemandeAgrement.REFUSEE,
      motifRefus: motifNet,
      idExaminePar: user.userId,
      examineLe: new Date(),
      evenements: { create: evenement(idEvenement, ActionDemandeAgrement.REFUS, motifNet, user) },
    },
  });

  logger.info('[AGREMENT] demande refusee', {
    numero: d.numero,
    type: d.type,
    parQui: user.userId,
  });

  const complet = await candidat(id);

  try {
    const hospitalier = await suiviHospitalier(complet, 'REFUSEE', motifNet);
    if (hospitalier !== null) {
      if (hospitalier) await marquerEmailEnvoye(idEvenement, complet.numero);
      return detail(id);
    }
    await envoyerRefusDemandeAgrement({
      destinataire: complet.responsableEmail,
      prenomNom: `${complet.responsablePrenom} ${complet.responsableNom}`,
      nomStructure: complet.nom,
      numero: complet.numero,
      motif: motifNet,
    });
    await marquerEmailEnvoye(idEvenement, complet.numero);
  } catch (e) {
    logger.error('[AGREMENT] refus non notifie', {
      numero: complet.numero,
      erreur: e instanceof Error ? e.message : String(e),
    });
  }

  return detail(id);
}
