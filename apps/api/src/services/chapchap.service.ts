// Chap Chap Pay : la passerelle de paiement (Guinee).
//
// Elle remplace la simulation de `payment-provider.service.ts`, qui fabriquait
// une reference et n'appelait personne.
//
// **Trois choses commandent la forme de ce module.**
//
// 1. *Le rappel ne fait pas foi a lui seul.* ChapChap previent par webhook,
//    mais l'URL doit etre publique et en HTTPS — en developpement, aucun rappel
//    n'atteint `localhost`. On sait donc toujours relire le statut
//    (`lireOperation`), et c'est cette lecture qui tranche. Un paiement dont on
//    dependrait d'un rappel qui peut ne jamais venir, c'est un patient qui a
//    paye et qu'on fait payer deux fois.
//
// 2. *La signature se verifie sur les octets exacts du corps.* Re-serialiser
//    le JSON produit d'autres octets et invalide la signature : la
//    verification doit precede toute lecture du contenu.
//
// 3. *`success` est definitif et n'arrive qu'une fois.* Plusieurs rappels
//    peuvent se succeder pour une meme operation, dans n'importe quel ordre —
//    la documentation donne l'exemple d'un `canceled` suivi d'un `success`.
//    Rien ne doit redescendre un paiement acquis.
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { logger } from '../config/logger';
import { AppError, ValidationError } from '../utils/app-error';
import { PREFIXE_REFERENCE_DEMO } from '../utils/reference-demo.util';

/** Les statuts que ChapChap peut rendre, pour une operation E-Commerce. */
export type StatutChapChap =
  | 'new' | 'pending' | 'success' | 'canceled' | 'failed' | 'error' | 'expired';

export interface OperationChapChap {
  operationId: string;
  orderId?: string | null;
  montantGnf: number;
  urlPaiement: string;
  /** Absent a la creation : le payeur n'a pas encore choisi. */
  statut?: StatutChapChap;
  /** Le moyen retenu par le payeur : `orange_money`, `mtn_momo`, `paycard`... */
  moyenPaiement?: string | null;
  referenceTransaction?: string | null;
}

/**
 * La configuration, lue a l'appel et non au chargement du module : un test
 * doit pouvoir la changer, et une cle absente doit se dire au moment ou on
 * s'en sert, pas faire echouer le demarrage du serveur entier.
 */
export function configurationChapChap() {
  return {
    baseUrl: process.env['CHAPCHAP_BASE_URL'] ?? 'https://chapchappay.com/api',
    cleApi: process.env['CHAPCHAP_API_KEY'] ?? '',
    cleHmac: process.env['CHAPCHAP_HMAC_KEY'] ?? '',
    urlRappel: process.env['CHAPCHAP_CALLBACK_URL'] ?? '',
    /**
     * Le code d'acces (6 chiffres) de l'Agent API autorise a encaisser par
     * PULL : la demande part directement sur le telephone du client. Sans
     * lui, on reste sur le lien de paiement E-Commerce.
     */
    codeAgent: (process.env['CHAPCHAP_AGENT_CODE'] ?? '').trim(),
    /**
     * `deduct` : la commission est retiree de ce que la structure recoit.
     * `add` : elle s'ajoute a ce que le patient paie.
     *
     * **`deduct` par defaut, et c'est un choix.** Un patient a qui l'on
     * annonce « consultation : 25 000 » et que la passerelle debite de 25 800
     * conteste au guichet, avec raison.
     */
    fraisPortesPar: (process.env['CHAPCHAP_FEE_HANDLING'] ?? 'deduct') as 'deduct' | 'add',
  };
}

export function chapchapEstConfigure(): boolean {
  return configurationChapChap().cleApi.length > 0;
}

/** Vrai quand la demande peut partir directement sur le telephone du client. */
export function pullEstConfigure(): boolean {
  const { cleApi, codeAgent } = configurationChapChap();
  return cleApi.length > 0 && /^\d{4,8}$/.test(codeAgent);
}

/** Ce que ChapChap renvoie en erreur : `message`, parfois `error`. */
function messageDErreur(corps: unknown, defaut: string): string {
  const c = corps as { message?: string; error?: string; errors?: Record<string, string> };
  if (c?.errors) {
    const premier = Object.values(c.errors)[0];
    if (premier) return premier;
  }
  return c?.message ?? c?.error ?? defaut;
}

/** HMAC-SHA256 d'un corps, en hexadecimal minuscule : le format de ChapChap. */
export function signerCorps(corps: string | Buffer, cle: string): string {
  return createHmac('sha256', cle).update(corps).digest('hex');
}

async function appeler(
  chemin: string,
  options: { methode: 'GET' | 'POST'; corps?: unknown },
): Promise<unknown> {
  const { baseUrl, cleApi, cleHmac } = configurationChapChap();
  if (!cleApi) {
    throw new AppError('Passerelle de paiement non configuree', 503);
  }

  // Un operateur mobile qui ne repond pas doit rendre la main : sans delai,
  // la requete du patient resterait ouverte jusqu'au timeout du navigateur.
  const horloge = AbortSignal.timeout(20_000);

  // **La signature porte sur le texte exact envoye** (reference ChapChap,
  // « Signature HMAC ») : HMAC-SHA256 avec la cle d'encryptage, en hexadecimal
  // minuscule. On serialise donc une seule fois, et on signe puis envoie
  // cette meme chaine. La reference l'exige pour toute requete POST ; sans
  // cle d'encryptage configuree, on envoie sans signature, comme avant.
  const texte = options.corps !== undefined ? JSON.stringify(options.corps) : undefined;
  const signature = texte !== undefined && cleHmac ? signerCorps(texte, cleHmac) : undefined;

  let reponse: Response;
  try {
    reponse = await fetch(baseUrl + chemin, {
      method: options.methode,
      headers: {
        'CCP-Api-Key': cleApi,
        ...(texte !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(signature ? { 'CCP-HMAC-Signature': signature } : {}),
      },
      ...(texte !== undefined ? { body: texte } : {}),
      signal: horloge,
    });
  } catch (e) {
    logger.error('[CHAPCHAP] injoignable', { chemin, erreur: (e as Error).message });
    throw new AppError('La passerelle de paiement est injoignable', 503);
  }

  const corps = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    logger.warn('[CHAPCHAP] refus', { chemin, statut: reponse.status, corps });
    // 401 cote ChapChap est une erreur de configuration **chez nous** : la
    // renvoyer telle quelle ferait croire au patient qu'il n'est pas connecte.
    if (reponse.status === 401 || reponse.status >= 500) {
      throw new AppError('La passerelle de paiement a refuse la demande', 502);
    }
    throw new ValidationError(messageDErreur(corps, 'Demande de paiement refusee'));
  }
  return corps;
}

/**
 * Cree le lien de paiement vers lequel envoyer le patient.
 *
 * `orderId` est **notre** identifiant de facture : il permet de relire le
 * statut sans avoir garde l'identifiant de ChapChap, et de retrouver la
 * facture quand un rappel arrive.
 */
export async function creerOperation(dto: {
  montantGnf: number;
  orderId: string;
  description?: string;
  urlRetour?: string;
  urlAnnulation?: string;
}): Promise<OperationChapChap> {
  const { urlRappel, fraisPortesPar } = configurationChapChap();

  const brut = (await appeler('/ecommerce/create', {
    methode: 'POST',
    corps: {
      amount: dto.montantGnf,
      order_id: dto.orderId,
      fee_handling: fraisPortesPar,
      ...(dto.description ? { description: dto.description } : {}),
      // Sans URL de rappel, ChapChap n'envoie rien : on relira le statut.
      ...(urlRappel ? { callback_url: urlRappel } : {}),
      ...(dto.urlRetour ? { return_url: dto.urlRetour } : {}),
      ...(dto.urlAnnulation ? { cancel_url: dto.urlAnnulation } : {}),
    },
  })) as {
    operation_id: string; order_id?: string | null;
    amount: number; payment_url: string;
  };

  logger.info('[CHAPCHAP] operation creee', {
    operationId: brut.operation_id, orderId: dto.orderId, montantGnf: dto.montantGnf,
  });

  return {
    operationId: brut.operation_id,
    orderId: brut.order_id ?? dto.orderId,
    montantGnf: Math.round(brut.amount),
    urlPaiement: brut.payment_url,
  };
}

/**
 * Relit le statut d'une operation.
 *
 * **C'est la source de verite.** Le webhook accelere, cette lecture tranche :
 * elle fonctionne meme quand aucun rappel n'est jamais arrive.
 */
export async function lireOperation(operationId: string): Promise<OperationChapChap> {
  const brut = (await appeler(`/ecommerce/${encodeURIComponent(operationId)}`, {
    methode: 'GET',
  })) as {
    operation_id: string; order_id?: string | null; amount: number; payment_url: string;
    status?: { code?: string; payment_method?: string | null };
    transaction?: { payment_reference?: string | null; payment_method?: string | null } | null;
  };

  return {
    operationId: brut.operation_id,
    orderId: brut.order_id ?? null,
    montantGnf: Math.round(brut.amount),
    urlPaiement: brut.payment_url,
    statut: (brut.status?.code as StatutChapChap | undefined) ?? undefined,
    moyenPaiement: brut.transaction?.payment_method ?? brut.status?.payment_method ?? null,
    referenceTransaction: brut.transaction?.payment_reference ?? null,
  };
}

/**
 * Verifie la signature d'un rappel.
 *
 * **Sur les octets exacts du corps HTTP, avant toute lecture du JSON.**
 * Re-serialiser le contenu produit d'autres octets — un espace, un ordre de
 * cles — et la signature ne correspondrait plus.
 *
 * La comparaison est a temps constant : une comparaison ordinaire s'arrete au
 * premier octet different, et ce temps de reponse laisse deviner la signature
 * attendue, octet par octet.
 */
export function verifierSignature(corpsBrut: Buffer | string, signatureRecue: string): boolean {
  const { cleHmac } = configurationChapChap();
  if (!cleHmac || !signatureRecue) return false;

  const attendue = signerCorps(corpsBrut, cleHmac);

  // Une signature de longueur differente, ou non hexadecimale, ferait lever
  // `timingSafeEqual` : on la refuse avant.
  if (!/^[0-9a-f]+$/i.test(signatureRecue)) return false;
  const a = Buffer.from(attendue, 'hex');
  const b = Buffer.from(signatureRecue.toLowerCase(), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Ce qu'un statut ChapChap veut dire pour une facture.
 *
 * **Seul `success` change l'etat d'une facture.** Un paiement annule, echoue
 * ou expire laisse la facture payable : le patient recommence. La marquer
 * annulee l'obligerait a repasser par le guichet pour un simple code mal
 * saisi.
 */
export function estPaye(statut: StatutChapChap | string | undefined): boolean {
  return statut === 'success';
}

/** Vrai tant que l'issue n'est pas connue : rien a decider encore. */
export function estEnCours(statut: StatutChapChap | string | undefined): boolean {
  return statut === 'new' || statut === 'pending';
}

// ── Le paiement direct sur le telephone du client (API PULL) ──────────────
//
// Le pharmacien demande « vous payez comment ? », choisit Orange Money ou MTN
// et saisit le numero du client ; le patient, chez lui, fait de meme depuis
// son compte. La demande part aussitot sur le telephone : le client confirme
// avec son code secret, par le menu de son operateur (USSD). Ni QR a scanner,
// ni page ou choisir encore un moyen de paiement.
//
// **Une seule cle de suivi, comme pour l'E-Commerce.** L'identifiant de la
// demande est range dans `idOperation`, prefixe de `pull:` : c'est ce prefixe
// qui dit a la relecture, au rappel et au rapprochement quelle adresse
// interroger. Pas de colonne de plus, et les contraintes SQL existantes
// (une vente en attente porte son operation, une vente payee sa preuve)
// valent telles quelles.

export const PREFIXE_PULL = 'pull:';

export function estDemandePull(idOperation: string | null | undefined): boolean {
  return !!idOperation && idOperation.startsWith(PREFIXE_PULL);
}

/** Les deux operateurs que l'on encaisse par le telephone du client. */
export type CanalDirect = 'orange_money' | 'mtn_momo';

export function canalDe(modePaiement: string): CanalDirect | null {
  if (modePaiement === 'ORANGE_MONEY') return 'orange_money';
  if (modePaiement === 'MTN_MOMO') return 'mtn_momo';
  return null;
}

/**
 * Le numero tel que l'operateur l'attend : neuf chiffres, sans indicatif.
 * « +224 622 00 00 00 », « 00224622000000 » et « 622000000 » donnent le meme.
 * Un numero qui n'a pas cette forme est refuse ici, plutot qu'envoye pour un
 * refus moins clair de l'operateur.
 */
export function normaliserNumero(numero: string): string {
  let n = (numero ?? '').replace(/[\s.\-()]/g, '');
  n = n.replace(/^\+/, '').replace(/^00/, '');
  if (n.length === 12 && n.startsWith('224')) n = n.slice(3);
  if (!/^\d{9}$/.test(n)) {
    throw new ValidationError('Numero de telephone invalide : neuf chiffres attendus, par exemple 622 00 00 00');
  }
  return n;
}

/** Les statuts d'une demande PULL, ramenes au vocabulaire commun. */
export function statutDemandePull(brut: string | undefined): StatutChapChap | undefined {
  if (brut === 'initiating' || brut === 'pending') return 'pending';
  if (brut === 'success' || brut === 'error') return brut;
  return undefined;
}

type DemandePullBrute = {
  request_id: string;
  status?: string;
  status_message?: string | null;
  request_data?: { amount?: number; order_id?: string | null; account_number?: string } | null;
  payment_transaction?: { payment_reference?: string | null; payment_method?: string | null } | null;
};

function versOperation(brut: DemandePullBrute, montantDemande?: number): OperationChapChap & { message?: string | null } {
  return {
    operationId: PREFIXE_PULL + brut.request_id,
    orderId: brut.request_data?.order_id ?? null,
    montantGnf: Math.round(Number(brut.request_data?.amount ?? montantDemande ?? 0)),
    urlPaiement: '',
    statut: statutDemandePull(brut.status),
    moyenPaiement: brut.payment_transaction?.payment_method ?? null,
    referenceTransaction: brut.payment_transaction?.payment_reference ?? null,
    message: brut.status_message ?? null,
  };
}

function cheminPull(suite = ''): string {
  const { codeAgent } = configurationChapChap();
  if (!/^\d{4,8}$/.test(codeAgent)) {
    throw new AppError("Paiement direct non configure : le code d'acces de l'agent manque (CHAPCHAP_AGENT_CODE)", 503);
  }
  return `/pull/${codeAgent}/request${suite}`;
}

/**
 * Envoie la demande de paiement sur le telephone du client.
 *
 * Une demande refusee d'emblee (numero inconnu de l'operateur, compte
 * bloque) revient en `error` : on le dit tout de suite au lieu d'ouvrir une
 * attente qui n'aboutira jamais.
 */
export async function demanderPaiementDirect(dto: {
  montantGnf: number;
  modePaiement: string;
  numero: string;
  nomClient?: string;
  orderId: string;
}): Promise<OperationChapChap> {
  const canal = canalDe(dto.modePaiement);
  if (!canal) throw new ValidationError('Le paiement direct se fait par Orange Money ou MTN MoMo');
  const { urlRappel, fraisPortesPar } = configurationChapChap();

  const brut = (await appeler(cheminPull(), {
    methode: 'POST',
    corps: {
      amount: dto.montantGnf,
      payment_channel: canal,
      account_number: normaliserNumero(dto.numero),
      ...(dto.nomClient ? { account_name: dto.nomClient } : {}),
      order_id: dto.orderId,
      fee_handling: fraisPortesPar,
      ...(urlRappel ? { callback_url: urlRappel } : {}),
    },
  })) as DemandePullBrute;

  const operation = versOperation(brut, dto.montantGnf);
  logger.info('[CHAPCHAP] paiement direct demande', {
    operationId: operation.operationId, orderId: dto.orderId, canal, statut: brut.status,
  });
  if (operation.statut === 'error') {
    throw new ValidationError(operation.message || "L'operateur a refuse la demande de paiement");
  }
  return operation;
}

/** Relit une demande PULL par son identifiant (sans le prefixe). */
export async function lireDemandePull(idDemande: string): Promise<OperationChapChap> {
  const brut = (await appeler(cheminPull(`/${encodeURIComponent(idDemande)}`), { methode: 'GET' })) as DemandePullBrute;
  return versOperation(brut);
}

/**
 * Relit l'etat d'un paiement, quelle qu'en soit la voie : lien E-Commerce, ou
 * demande directe sur le telephone (`pull:`). La relecture, le rappel et le
 * rapprochement passent tous par ici.
 */
export async function relireOperation(idOperation: string): Promise<OperationChapChap> {
  if (estOperationDemo(idOperation)) return relireOperationDemo(idOperation);
  return estDemandePull(idOperation)
    ? lireDemandePull(idOperation.slice(PREFIXE_PULL.length))
    : lireOperation(idOperation);
}

// ── Les paiements de demonstration (2026-12-30) ───────────────────────────
//
// Le super admin peut mettre tous les paiements mobiles en mode demo, pour
// tester sans debiter personne (Parametres > Facturation). Une operation demo
// ne quitte jamais le serveur : elle nait payee, avec un identifiant prefixe
// de `demo:` et une reference `DEMO-`, et se relit payee, meme une fois le
// mode eteint. C'est ce prefixe qui la tient a l'ecart du rapprochement.

export const PREFIXE_DEMO = 'demo:';

export function estOperationDemo(idOperation: string | null | undefined): boolean {
  return !!idOperation && idOperation.startsWith(PREFIXE_DEMO);
}

function referenceDemo(idOperation: string): string {
  return PREFIXE_REFERENCE_DEMO + idOperation.slice(PREFIXE_DEMO.length).replace(/-/g, '').slice(0, 12).toUpperCase();
}

/** Une operation payee d'emblee, sans appel a Chap Chap Pay. */
export function operationDemo(montantGnf: number, modePaiement: string, orderId?: string): OperationChapChap {
  const operationId = PREFIXE_DEMO + randomUUID();
  return {
    operationId,
    orderId: orderId ?? null,
    montantGnf,
    urlPaiement: '',
    statut: 'success',
    moyenPaiement: canalDe(modePaiement),
    referenceTransaction: referenceDemo(operationId),
  };
}

function relireOperationDemo(idOperation: string): OperationChapChap {
  return { operationId: idOperation, montantGnf: 0, urlPaiement: '', statut: 'success', referenceTransaction: referenceDemo(idOperation) };
}
