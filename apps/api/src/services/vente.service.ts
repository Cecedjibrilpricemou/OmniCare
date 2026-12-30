// src/services/vente.service.ts
//
// Vente au comptoir et tableau de bord d'officine (addendum du 2026-09-28,
// points 1.1 et 1.2).
//
// Pourquoi un modele a part plutot qu'une `Facture` elargie : `Facture` est la
// note d'une consultation. Elle n'a aucune ligne — donc elle ne sait pas dire
// ce qui a ete vendu — elle exige un patient, alors qu'un passant n'a pas de
// dossier, et elle ne porte ni vendeur, ni remise, ni etablissement. Lui
// ajouter tout cela aurait rendu ambigue chaque requete existante.
//
// La sortie de stock passe par `consommerLots` : au plus proche de la
// peremption, lot perime refuse. Ce service ne la reecrit pas.
import { randomUUID } from 'crypto';
import { Prisma, StatutVente } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { seuilsDe } from './seuils-stock-lecture';
import * as chapchap from './chapchap.service';
import { logger } from '../config/logger';
import { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estStructureOfficinale } from '../utils/officine.util';
import { consommerLots, peremptionLaPlusProche } from './approvisionnement.service';
import { chiffrerParCarte, type LigneAChiffrer, type ResultatChiffrage } from './assurance.service';
import { prochainNumero } from './numero.service';
import { motifDeRefus, renouvellementsRestants } from './ordonnance.service';
import { enregistrerMouvementStock } from './mouvement-stock.service';
import { getValeursParametres } from './parametres.service';
import { paiementsDemoActifs } from './paiement-demo.service';
import { chiffresDesGardes } from './chiffre-equipes.service';
import { verifyPassword } from '../utils/password.utils';
import { DELAI_VENTE_EN_ATTENTE_MINUTES } from '@baobaoheath/shared-types';
import type {
  AnnulerVenteDto,
  RembourserVenteDto,
  CreerVenteDto,
  LigneVenteDto,
  ProduitVenduView,
  RuptureStockView,
  TableauDeBordOfficineView,
  VenteComptoirView,
} from '@baobaoheath/shared-types';

/** Seuil d'alerte sur les peremptions, aligne sur `approvisionnement.service`. */

/** Les lots qu'une ligne a consommes, telle qu'ils sont ranges en JSON. */
type LotConsomme = { idLot: string; quantite: number };

const VENTE_INCLUDE = {
  vendeur: { select: { id: true, prenom: true, nom: true } },
  annuleePar: { select: { id: true, prenom: true, nom: true } },
  annulationAutoriseePar: { select: { id: true, prenom: true, nom: true } },
  patient: { select: { id: true, utilisateur: { select: { prenom: true, nom: true } } } },
  ordonnance: { select: { numero: true } },
  contratAssurance: { select: { assureur: { select: { id: true, nom: true, code: true } } } },
  adhesionAssurance: {
    select: { contratCollectif: { select: { assureur: { select: { id: true, nom: true, code: true } } } } },
  },
  remboursements: {
    include: {
      auteur: { select: { id: true, prenom: true, nom: true } },
      autorisePar: { select: { id: true, prenom: true, nom: true } },
    },
    orderBy: { creeLe: 'asc' as const },
  },
  lignes: {
    include: {
      medicament: {
        select: { id: true, libelle: true, categorie: true, dci: true, nomCommercial: true, dosage: true, forme: true },
      },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.VenteComptoirInclude;

type VenteAvecInclude = Prisma.VenteComptoirGetPayload<{ include: typeof VENTE_INCLUDE }>;

/** L'assureur qui paie la part assuree : police individuelle ou contrat collectif. */
function assureurDeLaVente(v: VenteAvecInclude): { id: string; nom: string; code: string } | null {
  const a = v.contratAssurance?.assureur ?? v.adhesionAssurance?.contratCollectif.assureur;
  return a ? { id: a.id, nom: a.nom, code: a.code } : null;
}

function versVue(v: VenteAvecInclude): VenteComptoirView {
  return {
    id: v.id,
    numero: v.numero,
    statut: v.statut,
    montantBrutGnf: v.montantBrutGnf,
    remiseGnf: v.remiseGnf,
    montantNetGnf: v.montantNetGnf,
    montantAssureGnf: v.montantAssureGnf,
    montantPatientGnf: v.montantPatientGnf,
    montantRembourseGnf: v.montantRembourseGnf,
    remboursements: (v.remboursements ?? []).map((r) => ({
      id: r.id, montantGnf: r.montantGnf, modePaiement: r.modePaiement,
      referenceTransaction: r.referenceTransaction, motif: r.motif, creeLe: r.creeLe.toISOString(),
      auteur: r.auteur, autorisePar: r.autorisePar ?? null,
    })),
    assureur: assureurDeLaVente(v),
    modePaiement: v.modePaiement,
    numeroOperateur: v.numeroOperateur,
    // Le lien ne sert plus une fois la vente reglee : le rendre inviterait a
    // repayer.
    urlPaiement: v.statut === StatutVente.EN_ATTENTE ? v.urlPaiement : null,
    statutOperateur: v.statutOperateur,
    referenceTransaction: v.referenceTransaction,
    encaisseParQrMarchand: v.encaisseParQrMarchand,
    idSessionCaisse: v.idSessionCaisse,
    creeLe: v.creeLe.toISOString(),
    annuleeLe: v.annuleeLe ? v.annuleeLe.toISOString() : null,
    motifAnnulation: v.motifAnnulation,
    annulation: v.annuleeLe ? {
      par: v.annuleePar,
      autoriseePar: v.annulationAutoriseePar,
    } : null,
    vendeur: v.vendeur,
    patient: v.patient
      ? { id: v.patient.id, prenom: v.patient.utilisateur.prenom, nom: v.patient.utilisateur.nom }
      : null,
    numeroOrdonnance: v.ordonnance?.numero ?? null,
    lignes: v.lignes.map((l) => ({
      id: l.id,
      quantite: l.quantite,
      prixUnitaireGnf: l.prixUnitaireGnf,
      montantGnf: l.montantGnf,
      medicament: l.medicament,
      // Couverture figee a la vente : relire les regles plus tard donnerait un
      // reste a charge qui change apres coup.
      couvert: l.couvert,
      tauxAppliquePourcent: l.tauxAppliquePourcent,
      montantAssureGnf: l.montantAssureGnf,
      motifExclusion: l.motifExclusion,
    })),
  };
}

/**
 * L'officine du vendeur. On verifie le type de structure : un compte
 * `PHARMACIEN` rattache par erreur a un centre de sante ne doit pas pouvoir
 * ouvrir une caisse.
 */
export async function officineDe(userId: string): Promise<string> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: userId },
    select: {
      idStructure: true,
      structure: { select: { type: true } },
      pharmacienProfile: { select: { roleOfficine: true } },
    },
  });
  if (!u?.idStructure || !u.structure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  if (!estStructureOfficinale(u.structure.type)) {
    throw new ValidationError("La structure rattachee a votre compte n'est pas une pharmacie");
  }
  if (!u.pharmacienProfile) throw new ForbiddenError('Aucune fonction officinale rattachee a votre compte');
  return u.idStructure;
}

async function roleOfficineEffectif(userId: string) {
  const profile = await prisma.pharmacienProfile.findUnique({
    where: { idUtilisateur: userId },
    select: {
      roleOfficine: true,
      roleOfficineTemporaire: true,
      roleOfficineExpireLe: true,
    },
  });
  if (
    profile?.roleOfficineTemporaire
    && profile.roleOfficineExpireLe
    && profile.roleOfficineExpireLe > new Date()
  ) {
    return profile.roleOfficineTemporaire;
  }
  return profile?.roleOfficine ?? null;
}

export async function estTitulaire(userId: string): Promise<boolean> {
  return (await roleOfficineEffectif(userId)) === 'TITULAIRE';
}

/**
 * Fusionne les lignes qui portent le meme produit.
 *
 * Au comptoir, scanner deux fois la meme boite veut dire « quantite 2 », pas
 * « erreur ». Refuser le doublon obligerait le vendeur a corriger une saisie
 * qui est en realite correcte.
 */
export function fusionnerLignes(lignes: LigneVenteDto[]): LigneVenteDto[] {
  const parProduit = new Map<string, number>();
  for (const l of lignes) {
    if (!Number.isInteger(l.quantite) || l.quantite <= 0) {
      throw new ValidationError('Chaque ligne doit porter une quantite entiere superieure a 0');
    }
    parProduit.set(l.idMedicament, (parProduit.get(l.idMedicament) ?? 0) + l.quantite);
  }
  return [...parProduit.entries()].map(([idMedicament, quantite]) => ({ idMedicament, quantite }));
}

/**
 * Les produits du panier qui ne se vendent pas sans ordonnance : les
 * reglementes (EF-05-12, acquis) et ceux dont la categorie est soumise par
 * les parametres (question E de l'addendum, non tranchee).
 */
export function produitsExigeantOrdonnance(
  produits: { libelle: string; estReglemente: boolean; categorie: string }[],
  categoriesSoumises: readonly string[]
): string[] {
  return produits
    .filter((p) => p.estReglemente || categoriesSoumises.includes(p.categorie))
    .map((p) => p.libelle);
}

export async function creerVente(user: JwtPayload, dto: CreerVenteDto): Promise<VenteComptoirView> {
  const idStructure = await officineDe(user.userId);
  const role = await roleOfficineEffectif(user.userId);
  if (!role) throw new ForbiddenError('Aucune fonction officinale attribuee a votre compte');

  const lignes = fusionnerLignes(dto.lignes ?? []);
  if (lignes.length === 0) throw new ValidationError('Le panier est vide');

  // Le QR marchand de la pharmacie (2026-11-30) : le client a paye avec son
  // application, hors de la plateforme. Rien a demander a la passerelle ; la
  // preuve est la reference du SMS, exigee.
  const parQrMarchand = dto.qrMarchand === true;
  if (parQrMarchand && dto.modePaiement === 'ESPECES') {
    throw new ValidationError('Le QR marchand se paie par Orange Money ou MTN MoMo');
  }
  const referenceQr = dto.referenceTransaction?.trim() ?? '';
  if (parQrMarchand && referenceQr.length < 4) {
    throw new ValidationError('Saisissez la reference de la transaction recue par SMS');
  }

  if (dto.modePaiement !== 'ESPECES' && !parQrMarchand && !dto.numeroOperateur?.trim()) {
    throw new ValidationError('Un paiement mobile exige le numero de l abonne');
  }

  const session = await prisma.sessionCaisse.findFirst({
    where: { idStructure, idUtilisateur: user.userId, statut: 'OUVERTE' },
    select: { id: true },
  });
  if (!session) throw new ConflictError('Ouvrez une session de caisse avant d enregistrer une vente');

  /**
   * Les especes n'ont pas de passerelle : l'agent encaisse devant lui, et la
   * vente est payee a l'instant ou elle est saisie. Sans passerelle
   * configuree non plus — on retombe alors sur l'ancien comportement, qui
   * vaut mieux qu'une caisse bloquee.
   */
  // Les paiements en mode demo (2026-12-30) : la vente mobile est reglee tout
  // de suite, sans debit, meme sans passerelle configuree.
  const demo = dto.modePaiement !== 'ESPECES' && !parQrMarchand && (await paiementsDemoActifs());
  const passeParLaPasserelle =
    dto.modePaiement !== 'ESPECES' && !parQrMarchand && (demo || chapchap.chapchapEstConfigure());

  // Le stock de cette officine pour chaque produit du panier. Un produit
  // absent du stock n'est pas vendable ici, meme s'il existe au catalogue.
  const stocks = await prisma.stock.findMany({
    where: { idStructure, idMedicament: { in: lignes.map((l) => l.idMedicament) } },
    include: {
      medicament: {
        select: {
          id: true, libelle: true, categorie: true, estReglemente: true, prixUnitaireGnf: true,
        },
      },
    },
  });
  const parProduit = new Map(stocks.map((s) => [s.idMedicament, s]));

  const manquants = lignes.filter((l) => !parProduit.has(l.idMedicament));
  if (manquants.length > 0) {
    throw new ValidationError(`${manquants.length} produit(s) du panier ne sont pas au stock de cette officine`);
  }

  const { pharmacie } = await getValeursParametres();

  // EF-05-12 : un produit reglemente ne se vend jamais sans ordonnance.
  const exigeants = produitsExigeantOrdonnance(
    lignes.map((l) => parProduit.get(l.idMedicament)!.medicament),
    pharmacie.categoriesExigeantOrdonnance
  );
  if (exigeants.length > 0 && role === 'CAISSIER') {
    throw new ForbiddenError('Un caissier ne peut pas encaisser un produit exigeant une ordonnance');
  }
  if (exigeants.length > 0 && !dto.idOrdonnance) {
    throw new ValidationError(
      `Ordonnance obligatoire pour : ${exigeants.join(', ')}`
    );
  }

  // L'ordonnance presentee doit etre valide : les memes regles qu'au guichet
  // de delivrance, via `motifDeRefus`, pour qu'un papier refuse d'un cote ne
  // passe pas de l'autre.
  if (dto.idOrdonnance) {
    const ordonnance = await prisma.ordonnance.findUnique({
      where: { id: dto.idOrdonnance },
      include: { lignes: { include: { medicament: { select: { estReglemente: true } } } } },
    });
    if (!ordonnance) throw new NotFoundError('Ordonnance non trouvee');

    const motif = motifDeRefus(
      {
        statut: ordonnance.statut,
        signeLe: ordonnance.signeLe,
        valideJusquau: ordonnance.valideJusquau,
        contientProduitReglemente: ordonnance.lignes.some((l) => l.medicament.estReglemente),
        renouvellementsRestants: renouvellementsRestants(ordonnance),
      },
      (await getValeursParametres()).prescription.signatureObligatoire
    );
    if (motif) throw new ValidationError(`Ordonnance refusee : ${motif}`);
  }

  // Prix figes a la vente : tarif de reference plus la marge de l'officine.
  const detail = lignes.map((l) => {
    const stock = parProduit.get(l.idMedicament)!;
    const prixUnitaireGnf = stock.medicament.prixUnitaireGnf + stock.margeGnf;
    return {
      idMedicament: l.idMedicament,
      quantite: l.quantite,
      prixUnitaireGnf,
      montantGnf: prixUnitaireGnf * l.quantite,
      idStock: stock.id,
    };
  });

  const montantBrutGnf = detail.reduce((t, l) => t + l.montantGnf, 0);
  const montantNetGnf = montantBrutGnf;

  // ── Tiers payant (EF-09) ─────────────────────────────────────────
  //
  // Le tiers payant part de la carte scannee : c'est elle qui designe la
  // couverture (police individuelle ou adhesion a un contrat collectif), et
  // le serveur la reverifie ici, au moment d'encaisser. Sans couverture
  // utilisable, on refuse la vente plutot que d'encaisser le patient a son
  // insu alors qu'il presente une carte : il peut repasser en paiement direct.
  let prise: Extract<ResultatChiffrage, { ok: true }>['prise'] | null = null;
  if (dto.avecAssurance) {
    if (!dto.jetonCarteAssurance) {
      throw new ValidationError("Le tiers payant demande la carte d'assurance du patient : scannez-la");
    }
    const lignesAChiffrer: LigneAChiffrer[] = detail.map((l) => {
      const m = parProduit.get(l.idMedicament)!.medicament;
      return { idMedicament: l.idMedicament, libelle: m.libelle, categorie: m.categorie, montantGnf: l.montantGnf };
    });
    const resultat = await chiffrerParCarte(dto.jetonCarteAssurance, lignesAChiffrer, montantNetGnf, idStructure);
    if (!resultat.ok) {
      throw new ValidationError(`Tiers payant refuse : ${resultat.motif}. Encaissez en paiement direct si le patient le souhaite.`);
    }
    // La carte designe le beneficiaire : une vente ne peut pas etre facturee
    // a l'assureur d'une personne et rattachee au dossier d'une autre.
    if (dto.idPatient && dto.idPatient !== resultat.prise.idPatient) {
      throw new ValidationError("La carte d'assurance presentee n'appartient pas au patient selectionne");
    }
    // La photo de la fiche est ce qui empeche une carte d'etre pretee : quand
    // elle existe, la pharmacie doit l'avoir comparee a la personne presente.
    if (resultat.prise.photoAComparer && dto.photoComparee !== true) {
      throw new ValidationError(
        "Comparez la photo de la carte avec la personne au comptoir, puis confirmez-le avant d'appliquer le tiers payant"
      );
    }
    prise = resultat.prise;
  }
  const idPatientVente = prise?.idPatient ?? dto.idPatient ?? null;

  const couvertureParProduit = new Map(
    (prise?.lignes ?? []).map((l) => [l.idMedicament, l])
  );

  /**
   * L'operation de paiement, **avant** d'ecrire quoi que ce soit.
   *
   * Deux raisons de la placer ici plutot qu'apres la transaction :
   *
   *   - une vente inseree `EN_ATTENTE` sans operation viole l'invariant —
   *     rien ne la ferait jamais aboutir et elle bloquerait ses lots. Une
   *     contrainte SQL le refuse, et elle a eu raison du premier essai ;
   *   - un appel reseau **dans** une transaction Postgres la tiendrait
   *     ouverte le temps d'un aller-retour vers un operateur mobile, en
   *     verrouillant les lignes de stock pendant ce temps.
   *
   * Si la passerelle refuse, rien n'a ete ecrit : aucun lot a rendre. Une
   * operation ouverte sans vente expire d'elle-meme au bout de 72 heures,
   * sans qu'un franc ait bouge.
   */
  const montantPatientGnf = montantNetGnf - (prise?.montantAssureGnf ?? 0);
  let operation: Awaited<ReturnType<typeof chapchap.creerOperation>> | null = null;
  if (passeParLaPasserelle) {
    if (montantPatientGnf < MIN_PASSERELLE_GNF) {
      throw new ValidationError(
        `Le paiement mobile demande au moins ${MIN_PASSERELLE_GNF.toLocaleString('fr-FR')} GNF. `
        + `Encaissez ce montant en especes.`,
      );
    }
    const orderId = `VNT-${randomUUID()}`;
    // **La demande part sur le telephone du client** quand l'agent PULL est
    // configure (2026-11-30) : le pharmacien a choisi l'operateur et saisi le
    // numero, le client confirme par le menu d'Orange ou de MTN. A defaut,
    // le lien de paiement en QR, comme avant.
    operation = demo
      ? chapchap.operationDemo(montantPatientGnf, dto.modePaiement, orderId)
      : chapchap.pullEstConfigure()
      ? await chapchap.demanderPaiementDirect({
          // Ce que le client paie vraiment : la part de l'assureur ne passe
          // pas par son telephone.
          montantGnf: montantPatientGnf,
          modePaiement: dto.modePaiement,
          numero: dto.numeroOperateur!,
          orderId,
        })
      : await chapchap.creerOperation({
          montantGnf: montantPatientGnf,
          orderId,
          description: 'Pharmacie — achat au comptoir',
        });
  }

  const cree = await prisma.$transaction(async (tx) => {
    // Le verrou de ligne serialize la vente avec la cloture : une vente ne
    // peut pas passer apres le comptage de fin de session.
    const sessionVerrouillee = await tx.sessionCaisse.updateMany({
      where: { id: session.id, statut: 'OUVERTE' },
      data: { version: { increment: 1 } },
    });
    if (sessionVerrouillee.count !== 1) {
      throw new ConflictError('La session de caisse vient d etre cloturee');
    }
    const numero = await prochainNumero('VE', tx);

    const vente = await tx.venteComptoir.create({
      data: {
        numero,
        montantBrutGnf,
        remiseGnf: 0,
        montantNetGnf,
        montantAssureGnf: prise?.montantAssureGnf ?? 0,
        montantPatientGnf: montantNetGnf - (prise?.montantAssureGnf ?? 0),
        idContratAssurance: prise?.idContratAssurance ?? null,
        idAdhesionAssurance: prise?.idAdhesionAssurance ?? null,
        photoCompareeAuComptoir: Boolean(prise?.photoAComparer && dto.photoComparee),
        modePaiement: dto.modePaiement,
        numeroOperateur: dto.numeroOperateur?.trim() || null,
        // **Une vente mobile naît en attente.** Jusqu'au 2026-10-09 elle
        // naissait payee : le pharmacien cochait « Orange Money » et rien ne
        // verifiait qu'un franc ait bouge. Les lots sont bien consommes des
        // maintenant — on ne vend pas deux fois la derniere boite pendant que
        // le client tape son code — mais les medicaments ne se remettent
        // qu'au « success ».
        statut: operation ? 'EN_ATTENTE' : 'PAYEE',
        idOperation: operation?.operationId ?? null,
        urlPaiement: operation?.urlPaiement || null,
        statutOperateur: operation ? (operation.statut ?? 'new') : null,
        ...(parQrMarchand ? { encaisseParQrMarchand: true, referenceTransaction: referenceQr } : {}),
        idPatient: idPatientVente,
        idOrdonnance: dto.idOrdonnance ?? null,
        idStructure,
        idSessionCaisse: session.id,
        idVendeur: user.userId,
      },
    });

    for (const l of detail) {
      // `consommerLots` refuse si les lots non perimes ne suffisent pas, et
      // sort au plus proche de la date. On garde ce qu'il a consomme : c'est
      // ce qui permet d'annuler a l'identique, et de savoir quel lot est parti
      // chez qui en cas de rappel.
      const lots = await consommerLots(tx, l.idStock, l.quantite);
      await tx.stock.update({ where: { id: l.idStock }, data: { quantite: { decrement: l.quantite } } });
      for (const lot of lots) {
        await enregistrerMouvementStock(tx, {
          type: 'SORTIE',
          quantite: -lot.quantite,
          reference: vente.id,
          motif: `Vente ${vente.numero}`,
          idStructure,
          idMedicament: l.idMedicament,
          idStock: l.idStock,
          idLot: lot.idLot,
          idUtilisateur: user.userId,
        });
      }
      const couverture = couvertureParProduit.get(l.idMedicament);
      await tx.ligneVente.create({
        data: {
          idVente: vente.id,
          idMedicament: l.idMedicament,
          quantite: l.quantite,
          prixUnitaireGnf: l.prixUnitaireGnf,
          montantGnf: l.montantGnf,
          lotsConsommes: lots as unknown as Prisma.InputJsonValue,
          // Le detail est fige : « un reste a charge sans explication se
          // conteste au comptoir » (addendum, point 5.4).
          couvert: couverture?.couvert ?? false,
          tauxAppliquePourcent: couverture?.tauxAppliquePourcent ?? 0,
          montantAssureGnf: couverture?.montantAssureGnf ?? 0,
          motifExclusion: couverture?.motifExclusion ?? null,
        },
      });
    }

    return vente.id;
  });

  // Deja payee (le mode demo) : reglee tout de suite, par le point unique.
  if (operation && chapchap.estPaye(operation.statut)) {
    await appliquerPaiementVente(cree, operation.statut!, { referenceTransaction: operation.referenceTransaction ?? null });
  }

  const vente = await prisma.venteComptoir.findUniqueOrThrow({ where: { id: cree }, include: VENTE_INCLUDE });
  return versVue(vente);
}

/** En dessous, la passerelle refuse (verifie contre son bac a sable). */
const MIN_PASSERELLE_GNF = 3_000;

/**
 * Annule une vente et remet en stock exactement les lots qui en etaient
 * sortis.
 *
 * Ce n'est pas un retour client — EF-07-11 l'interdit — mais la correction
 * d'une erreur de saisie. Sans cette porte, une erreur de caisse ferait
 * deriver le stock de facon permanente, et le chiffre d'affaires avec lui.
 */
/**
 * L'accord du titulaire, donne par son mot de passe au poste d'un agent.
 * Rend son identifiant : il reste attache a l'acte. Partage par
 * l'annulation et le remboursement — une seule regle, un seul endroit.
 */
async function accordDuTitulaire(
  idStructure: string,
  autorisation: { telephone: string; motDePasse: string } | undefined,
  pourQuoi: string,
): Promise<string> {
  if (!autorisation) throw new ForbiddenError(`La validation du titulaire est requise pour ${pourQuoi}`);
  const approbateur = await prisma.utilisateur.findUnique({
    where: { telephone: autorisation.telephone.trim() },
    select: {
      id: true, idStructure: true, role: true, estActif: true, motDePasseHash: true,
      pharmacienProfile: { select: { roleOfficine: true } },
    },
  });
  if (
    !approbateur
    || !approbateur.estActif
    || approbateur.role !== 'PHARMACIEN'
    || approbateur.idStructure !== idStructure
    || approbateur.pharmacienProfile?.roleOfficine !== 'TITULAIRE'
    || !(await verifyPassword(autorisation.motDePasse, approbateur.motDePasseHash))
  ) {
    throw new ForbiddenError('Validation du titulaire refusee');
  }
  return approbateur.id;
}

/**
 * Enregistrer un remboursement fait a la main (EF-08-07, 2026-12-01).
 *
 * Total ou partiel, jamais plus que ce que le client a paye (la base en
 * decide en dernier), motif obligatoire. Le titulaire rembourse seul ; un
 * autre agent avec l'accord du titulaire, donne par son mot de passe. L'argent
 * sort de la session de caisse ouverte de celui qui rembourse : sa cloture en
 * tient compte. Les boites ne reviennent pas en stock (EF-07-11).
 */
export async function rembourserVente(user: JwtPayload, idVente: string, dto: RembourserVenteDto): Promise<VenteComptoirView> {
  const idStructure = await officineDe(user.userId);
  const motif = dto.motif?.trim() ?? '';
  if (motif.length < 5) throw new ValidationError('Le motif du remboursement doit comporter au moins 5 caracteres');
  if (!Number.isInteger(dto.montantGnf) || dto.montantGnf <= 0) throw new ValidationError('Le montant doit etre un entier positif');

  const vente = await prisma.venteComptoir.findUnique({
    where: { id: idVente },
    select: { idStructure: true, statut: true, montantPatientGnf: true, montantRembourseGnf: true },
  });
  if (!vente) throw new NotFoundError('Vente non trouvee');
  if (vente.idStructure !== idStructure) throw new ForbiddenError("Cette vente n'est pas celle de votre officine");
  if (vente.statut !== StatutVente.PAYEE) throw new ValidationError('Seule une vente payee se rembourse');
  const reste = vente.montantPatientGnf - vente.montantRembourseGnf;
  if (dto.montantGnf > reste) {
    throw new ValidationError(`Le remboursement depasse ce que le client a paye : ${reste.toLocaleString('fr-FR')} GNF au plus`);
  }

  const idAutorisePar = (await estTitulaire(user.userId))
    ? null
    : await accordDuTitulaire(idStructure, dto.autorisationTitulaire, 'rembourser cette vente');

  const session = await prisma.sessionCaisse.findFirst({
    where: { idStructure, idUtilisateur: user.userId, statut: 'OUVERTE' },
    select: { id: true },
  });
  if (!session) throw new ConflictError('Ouvrez une session de caisse avant de rembourser');

  try {
    await prisma.$transaction(async (tx) => {
      // La contrainte SQL refuse de depasser le paye : deux remboursements
      // simultanes ne passent pas a eux deux.
      const maj = await tx.venteComptoir.updateMany({
        where: { id: idVente, statut: StatutVente.PAYEE },
        data: { montantRembourseGnf: { increment: dto.montantGnf } },
      });
      if (maj.count !== 1) throw new ConflictError('La vente a change avant le remboursement');
      await tx.remboursementVente.create({
        data: {
          idVente, montantGnf: dto.montantGnf, modePaiement: dto.modePaiement,
          referenceTransaction: dto.referenceTransaction?.trim() || null, motif,
          idAuteur: user.userId, idAutorisePar, idSessionCaisse: session.id, idStructure,
        },
      });
    });
  } catch (e) {
    if (/ventes_comptoir_rembourse_borne/.test(String((e as Error)?.message))) {
      throw new ValidationError('Le remboursement depasse ce que le client a paye');
    }
    throw e;
  }
  logger.info('[VENTE] remboursement enregistre', { idVente, montantGnf: dto.montantGnf, parQui: user.userId, idAutorisePar });

  const apres = await prisma.venteComptoir.findUniqueOrThrow({ where: { id: idVente }, include: VENTE_INCLUDE });
  return versVue(apres);
}

export async function annulerVente(
  user: JwtPayload,
  idVente: string,
  dto: AnnulerVenteDto
): Promise<VenteComptoirView> {
  const idStructure = await officineDe(user.userId);
  const titulaire = await estTitulaire(user.userId);

  const motif = dto.motif?.trim() ?? '';
  if (motif.length < 5) throw new ValidationError("Le motif d'annulation doit comporter au moins 5 caracteres");

  const vente = await prisma.venteComptoir.findUnique({
    where: { id: idVente },
    select: { idStructure: true, statut: true },
  });
  if (!vente) throw new NotFoundError('Vente non trouvee');
  if (vente.idStructure !== idStructure) throw new ForbiddenError("Cette vente n'est pas celle de votre officine");
  if (vente.statut === StatutVente.ANNULEE) throw new ConflictError('Cette vente est deja annulee');

  let idAutoriseePar: string | null = null;
  if (!titulaire) {
    idAutoriseePar = await accordDuTitulaire(idStructure, dto.autorisationTitulaire, 'annuler cette vente');
  }

  await rendreLesLots(idVente, motif, user.userId, idAutoriseePar);

  const apres = await prisma.venteComptoir.findUniqueOrThrow({ where: { id: idVente }, include: VENTE_INCLUDE });
  return versVue(apres);
}

/**
 * Annule une vente et remet exactement les lots qui en etaient sortis.
 *
 * **Extrait pour etre partage.** Deux chemins y menent : l'agent qui corrige
 * une erreur de saisie, et un paiement mobile qui n'aboutit pas. Deux copies
 * de cette logique voudraient dire qu'une correction n'en repare qu'une, et
 * le stock deriverait par l'autre.
 *
 * `EN_ATTENTE` compte autant que `PAYEE` dans la prise atomique : une vente
 * dont le client est parti sans payer doit rendre ses boites, sinon elles
 * resteraient sorties du stock sans que rien ne les y ramene.
 */
async function rendreLesLots(
  idVente: string,
  motif: string,
  idAuteur: string,
  idAutoriseePar: string | null = null,
  options: { parLaPlateforme?: boolean } = {},
): Promise<void> {
  const vente = await prisma.venteComptoir.findUniqueOrThrow({
    where: { id: idVente },
    select: {
      idStructure: true,
      lignes: { select: { quantite: true, idMedicament: true, lotsConsommes: true } },
    },
  });

  await prisma.$transaction(async (tx) => {
    // Prise atomique : deux annulations simultanees donnent une gagnante et
    // une perdante, jamais deux remises en stock.
    //
    // **La plateforme n'annule qu'une vente encore en attente** (A1,
    // 2026-12-13) : un paiement arrive entre la relecture et l'annulation
    // gagne, et la vente reste payee.
    const prise = await tx.venteComptoir.updateMany({
      where: {
        id: idVente,
        statut: options.parLaPlateforme ? StatutVente.EN_ATTENTE : { in: [StatutVente.PAYEE, StatutVente.EN_ATTENTE] },
      },
      data: {
        statut: StatutVente.ANNULEE,
        annuleeLe: new Date(),
        motifAnnulation: motif,
        // Annulee par la plateforme : personne. Le mouvement de stock, lui,
        // exige un auteur : le vendeur, dont c'est la vente.
        idAnnuleePar: options.parLaPlateforme ? null : idAuteur,
        idAutoriseePar,
      },
    });
    if (prise.count === 0) throw new ConflictError('Cette vente vient d etre annulee par quelqu un d autre');

    for (const ligne of vente.lignes) {
      const lots = (ligne.lotsConsommes ?? []) as unknown as LotConsomme[];
      for (const lot of lots) {
        const lotRemis = await tx.lotStock.update({
          where: { id: lot.idLot },
          data: { quantite: { increment: lot.quantite } },
        });
        await enregistrerMouvementStock(tx, {
          type: 'CORRECTION',
          quantite: lot.quantite,
          reference: idVente,
          motif: `Annulation vente ${idVente}: ${motif}`,
          idStructure: vente.idStructure,
          idMedicament: ligne.idMedicament,
          idStock: lotRemis.idStock,
          idLot: lot.idLot,
          idUtilisateur: idAuteur,
        });
      }
      // Le stock total suit la somme de ses lots.
      const remis = lots.reduce((t, l) => t + l.quantite, 0);
      if (remis > 0) {
        await tx.stock.updateMany({
          where: { idStructure: vente.idStructure, idMedicament: ligne.idMedicament },
          data: { quantite: { increment: remis } },
        });
      }
    }
  });
}

/**
 * A1 (2026-12-13) : une vente mobile non payee rend ses boites.
 *
 * Les lots sortent du stock des la creation de la vente : on ne vend pas deux
 * fois la derniere boite pendant que le client tape son code. Mais un client
 * qui ne paie jamais laissait la vente en attente pour toujours, et ses
 * boites hors du stock, tant que personne ne pensait a l'annuler.
 *
 * Passe ce delai, la tache relit le paiement chez l'operateur :
 *   - **paye** : la vente est reglee, comme a la relecture du comptoir ;
 *   - **pas paye** (en cours, refuse, expire) : la vente est annulee et ses
 *     boites reviennent en stock ;
 *   - **illisible** (passerelle injoignable) : on reessaie au passage suivant,
 *     et au-dela du delai maximal on rend les boites quand meme.
 *
 * Un client qui paierait apres l'annulation n'a pas eu ses medicaments (ils
 * ne se remettent qu'au paiement) : le rapprochement de la nuit releve cet
 * argent comme a rendre.
 */
export { DELAI_VENTE_EN_ATTENTE_MINUTES };
export const DELAI_MAX_VENTE_ILLISIBLE_MINUTES = 120;
export const MOTIF_VENTE_EXPIREE =
  `Paiement mobile non abouti en ${DELAI_VENTE_EN_ATTENTE_MINUTES} minutes : vente annulee automatiquement, boites remises en stock`;
const VENTES_EXPIREES_PAR_PASSAGE = 50;

export async function expirerVentesEnAttente(
  maintenant = new Date(),
): Promise<{ payees: number; annulees: number; reportees: number }> {
  const limite = new Date(maintenant.getTime() - DELAI_VENTE_EN_ATTENTE_MINUTES * 60_000);
  const limiteIllisible = new Date(maintenant.getTime() - DELAI_MAX_VENTE_ILLISIBLE_MINUTES * 60_000);
  const ventes = await prisma.venteComptoir.findMany({
    where: { statut: StatutVente.EN_ATTENTE, idOperation: { not: null }, creeLe: { lt: limite } },
    select: { id: true, idOperation: true, idVendeur: true, creeLe: true },
    orderBy: { creeLe: 'asc' },
    take: VENTES_EXPIREES_PAR_PASSAGE,
  });

  const bilan = { payees: 0, annulees: 0, reportees: 0 };
  for (const vente of ventes) {
    let lue = false;
    let statut: string | undefined;
    let referenceTransaction: string | null | undefined;
    try {
      const operation = await chapchap.relireOperation(vente.idOperation!);
      lue = true;
      statut = operation.statut;
      referenceTransaction = operation.referenceTransaction;
    } catch (e) {
      logger.warn('[VENTE] relecture impossible avant expiration', { idVente: vente.id, erreur: (e as Error).message });
    }

    try {
      if (lue && chapchap.estPaye(statut)) {
        const r = await appliquerPaiementVente(vente.id, statut!, { referenceTransaction });
        if (r.changee) bilan.payees++;
        continue;
      }
      if (!lue && vente.creeLe >= limiteIllisible) {
        bilan.reportees++;
        continue;
      }
      await rendreLesLots(vente.id, MOTIF_VENTE_EXPIREE, vente.idVendeur, null, { parLaPlateforme: true });
      bilan.annulees++;
    } catch (e) {
      // Payee ou annulee entre-temps : rien a faire. Une autre erreur ne
      // doit pas empecher de traiter les ventes suivantes.
      if (!(e instanceof ConflictError)) {
        logger.error('[VENTE] expiration impossible', { idVente: vente.id, erreur: (e as Error).message });
      }
    }
  }
  return bilan;
}

/** Les ventes de l'officine, de la plus recente a la plus ancienne. */
export async function listerVentes(user: JwtPayload, limite = 50): Promise<VenteComptoirView[]> {
  const idStructure = await officineDe(user.userId);
  const titulaire = await estTitulaire(user.userId);
  const ventes = await prisma.venteComptoir.findMany({
    where: {
      idStructure,
      ...(!titulaire ? { idVendeur: user.userId, creeLe: { gte: debutDuJour() } } : {}),
    },
    include: VENTE_INCLUDE,
    orderBy: { creeLe: 'desc' },
    take: Math.min(Math.max(limite, 1), 200),
  });
  return ventes.map(versVue);
}

export async function getVente(user: JwtPayload, idVente: string): Promise<VenteComptoirView> {
  const idStructure = await officineDe(user.userId);
  const titulaire = await estTitulaire(user.userId);
  const vente = await prisma.venteComptoir.findUnique({ where: { id: idVente }, include: VENTE_INCLUDE });
  if (!vente) throw new NotFoundError('Vente non trouvee');
  if (vente.idStructure !== idStructure) throw new ForbiddenError("Cette vente n'est pas celle de votre officine");
  if (!titulaire && (
    vente.idVendeur !== user.userId
    || vente.creeLe < debutDuJour()
  )) throw new ForbiddenError("Cette vente n'est pas accessible dans votre session");
  return versVue(vente);
}

/** Minuit du jour courant, au fuseau du serveur. */
function debutDuJour(maintenant = new Date()): Date {
  const d = new Date(maintenant);
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function tableauDeBord(user: JwtPayload, maintenant = new Date()): Promise<TableauDeBordOfficineView> {
  const idStructure = await officineDe(user.userId);
  const titulaire = await estTitulaire(user.userId);
  // Lot B des parametres : le delai de peremption de l'officine.
  const { delaiPeremptionJours } = await seuilsDe(idStructure);
  const jour = debutDuJour(maintenant);
  const ilYATrenteJours = new Date(maintenant.getTime() - 30 * 86_400_000);

  // Les ventes annulees sont exclues partout : une erreur de caisse corrigee
  // ne doit pas gonfler le chiffre d'affaires.
  const duJour = {
    idStructure,
    statut: StatutVente.PAYEE,
    creeLe: { gte: jour },
    ...(!titulaire ? { idVendeur: user.userId } : {}),
  };

  // Ce qui a ete rendu aux clients aujourd'hui sort du chiffre du jour (EF-08-07).
  const rendusDuJour = await prisma.remboursementVente.groupBy({
    by: ['modePaiement'],
    where: { idStructure, creeLe: { gte: jour }, ...(!titulaire ? { idAuteur: user.userId } : {}) },
    _sum: { montantGnf: true },
  });
  const renduDuJour = (mode?: string) => rendusDuJour
    .filter((g) => !mode || g.modePaiement === mode)
    .reduce((total, g) => total + (g._sum.montantGnf ?? 0), 0);

  const [agregatJour, parMode, topLignes, ruptures, lotsAPerimer] = await Promise.all([
    prisma.venteComptoir.aggregate({ where: duJour, _sum: { montantNetGnf: true }, _count: true }),
    prisma.venteComptoir.groupBy({
      by: ['modePaiement'],
      where: duJour,
      _sum: { montantNetGnf: true },
      _count: true,
    }),
    prisma.ligneVente.groupBy({
      by: ['idMedicament'],
      where: {
        vente: {
          idStructure,
          statut: StatutVente.PAYEE,
          creeLe: { gte: titulaire ? ilYATrenteJours : jour },
          ...(!titulaire ? { idVendeur: user.userId } : {}),
        },
      },
      _sum: { quantite: true, montantGnf: true },
      orderBy: { _sum: { quantite: 'desc' } },
      take: 10,
    }),
    prisma.stock.findMany({
      where: { idStructure, quantite: { lte: prisma.stock.fields.seuilAlerte } },
      include: {
        medicament: {
          select: { id: true, libelle: true, categorie: true, dci: true, nomCommercial: true, dosage: true, forme: true },
        },
      },
      orderBy: { quantite: 'asc' },
      take: 20,
    }),
    prisma.lotStock.count({
      where: {
        quantite: { gt: 0 },
        datePeremption: { not: null, lte: new Date(maintenant.getTime() + delaiPeremptionJours * 86_400_000) },
        stock: { idStructure },
      },
    }),
  ]);

  // Equipes jour et nuit (2026-12-05) : la garde en cours et la precedente.
  const gardes = await chiffresDesGardes(idStructure, maintenant, titulaire ? undefined : user.userId);
  const chiffreDuJourGnf = (agregatJour._sum.montantNetGnf ?? 0) - renduDuJour();
  const nombreVentesDuJour = agregatJour._count;

  // Les libelles des produits du classement, en une requete plutot qu'une par
  // ligne.
  const produits = await prisma.medicament.findMany({
    where: { id: { in: topLignes.map((l) => l.idMedicament) } },
    select: { id: true, libelle: true, categorie: true, dci: true, nomCommercial: true, dosage: true, forme: true },
  });
  const parId = new Map(produits.map((p) => [p.id, p]));

  const produitsLesPlusVendus: ProduitVenduView[] = topLignes.flatMap((l) => {
    const medicament = parId.get(l.idMedicament);
    if (!medicament) return [];
    return [{
      medicament,
      quantite: l._sum.quantite ?? 0,
      montantGnf: l._sum.montantGnf ?? 0,
    }];
  });

  const vuesRuptures: RuptureStockView[] = ruptures.map((s) => ({
    medicament: s.medicament,
    quantite: s.quantite,
    seuilAlerte: s.seuilAlerte,
    unite: s.unite,
  }));

  return {
    jour: jour.toISOString(),
    chiffreDuJourGnf,
    nombreVentesDuJour,
    // Division entiere : un panier moyen au franc pres suffit, et il n'y a pas
    // de centime de franc guineen.
    panierMoyenGnf: nombreVentesDuJour > 0 ? Math.round(chiffreDuJourGnf / nombreVentesDuJour) : 0,
    encaissementsParMode: parMode.map((m) => ({
      modePaiement: m.modePaiement,
      montantGnf: (m._sum.montantNetGnf ?? 0) - renduDuJour(m.modePaiement),
      nombre: m._count,
    })),
    produitsLesPlusVendus,
    ruptures: vuesRuptures,
    lotsAPerimer,
    ...gardes,
  };
}

// `peremptionLaPlusProche` est reexporte pour que l'ecran de caisse puisse
// afficher la date du lot qui sortira, sans dupliquer le calcul.
export { peremptionLaPlusProche };

/**
 * Relit le paiement d'une vente en attente, et la regle s'il a abouti.
 *
 * **C'est la relecture qui tranche, pas le rappel.** Un webhook peut ne
 * jamais arriver — URL injoignable, serveur redemarre, developpement en
 * local. Au comptoir, le pharmacien a le client devant lui : il appuie sur
 * « verifier » et doit obtenir une reponse immediate.
 *
 * Point unique avec le rappel : deux chemins qui decideraient separement
 * finiraient par diverger, et c'est de l'argent.
 */
export async function appliquerPaiementVente(
  idVente: string,
  statut: string,
  details?: { referenceTransaction?: string | null },
): Promise<{ changee: boolean; dejaPayee: boolean }> {
  const vente = await prisma.venteComptoir.findUnique({
    where: { id: idVente },
    select: { id: true, statut: true, statutOperateur: true, idOperation: true },
  });
  if (!vente) throw new NotFoundError('Vente non trouvee');

  // Un paiement acquis ne redescend jamais : plusieurs rappels portent la
  // meme operation, et dans n'importe quel ordre.
  if (vente.statut === StatutVente.PAYEE) return { changee: false, dejaPayee: true };
  if (vente.statut === StatutVente.ANNULEE) {
    // De l'argent encaisse sur une vente annulee (par exemple payee apres son
    // delai, A1) : a rendre au client. Le rapprochement de la nuit le releve
    // comme ecart ; le journal le dit des maintenant.
    if (chapchap.estPaye(statut)) logger.error('[VENTE] paiement recu sur une vente annulee : a rendre', { idVente });
    return { changee: false, dejaPayee: false };
  }

  if (!chapchap.estPaye(statut)) {
    if (vente.statutOperateur === statut) return { changee: false, dejaPayee: false };
    await prisma.venteComptoir.update({ where: { id: idVente }, data: { statutOperateur: statut } });
    return { changee: true, dejaPayee: false };
  }

  // La contrainte SQL refuse une vente payee par operation sans reference :
  // a defaut, on garde l'identifiant de l'operation, qui reste opposable.
  const reference = details?.referenceTransaction?.trim() || vente.idOperation;
  const prise = await prisma.venteComptoir.updateMany({
    where: { id: idVente, statut: StatutVente.EN_ATTENTE },
    data: { statut: StatutVente.PAYEE, statutOperateur: statut, referenceTransaction: reference },
  });
  return { changee: prise.count > 0, dejaPayee: prise.count === 0 };
}

/**
 * Applique un statut a la vente portant cette operation.
 *
 * **Le rappel ne connait pas notre identifiant de vente.** L'operation est
 * ouverte avant que la vente n'existe — il le faut, sinon la vente naîtrait
 * en attente sans operation et violerait son invariant. Le `order_id` envoye
 * a la passerelle ne peut donc pas porter l'identifiant de la vente :
 * `idOperation`, unique, est la cle qui les relie.
 */
export async function appliquerPaiementParOperation(
  idOperation: string,
  statut: string,
  details?: { referenceTransaction?: string | null },
): Promise<{ changee: boolean; dejaPayee: boolean }> {
  const vente = await prisma.venteComptoir.findUnique({
    where: { idOperation },
    select: { id: true },
  });
  if (!vente) throw new NotFoundError('Vente non trouvee');
  return appliquerPaiementVente(vente.id, statut, details);
}

/**
 * Ce que la caisse appelle pour savoir ou en est le client.
 *
 * Elle interroge la passerelle quand l'issue n'est pas connue : c'est le
 * geste du pharmacien qui attend, pas une tache de fond.
 */
export async function rafraichirPaiementVente(
  user: JwtPayload,
  idVente: string,
): Promise<VenteComptoirView> {
  const idStructure = await officineDe(user.userId);
  const vente = await prisma.venteComptoir.findUnique({
    where: { id: idVente },
    select: { id: true, idStructure: true, idVendeur: true, creeLe: true, statut: true, idOperation: true },
  });
  if (!vente) throw new NotFoundError('Vente non trouvee');
  if (vente.idStructure !== idStructure) {
    throw new ForbiddenError("Cette vente n'est pas celle de votre officine");
  }
  if (!(await estTitulaire(user.userId)) && (
    vente.idVendeur !== user.userId
    || vente.creeLe < debutDuJour()
  )) {
    throw new ForbiddenError("Cette vente n'est pas accessible dans votre session");
  }

  if (vente.statut === StatutVente.EN_ATTENTE && vente.idOperation) {
    try {
      const operation = await chapchap.relireOperation(vente.idOperation);
      if (operation.statut) {
        await appliquerPaiementVente(idVente, operation.statut, {
          referenceTransaction: operation.referenceTransaction,
        });
      }
    } catch (e) {
      // Une passerelle injoignable ne doit pas empecher de lire la vente :
      // on rend ce qu'on sait, et l'ecran le dira.
      logger.warn('[VENTE] relecture du paiement impossible', {
        idVente, erreur: (e as Error).message,
      });
    }
  }

  const apres = await prisma.venteComptoir.findUniqueOrThrow({
    where: { id: idVente }, include: VENTE_INCLUDE,
  });
  return versVue(apres);
}
