import express, { Request, Response, Router } from 'express';
import { logger } from '../config/logger';
import * as chapchap from '../services/chapchap.service';
import { appliquerStatutEncaissement } from '../services/caisse-clinique.service';
import { appliquerStatutPasserelle } from '../services/paiement.service';
import { appliquerPaiementParOperation } from '../services/vente.service';

/**
 * Le rappel de Chap Chap Pay (EF-08).
 *
 * **Monte avant `express.json()`, et c'est indispensable.** La signature est
 * calculee sur les octets exacts du corps HTTP ; l'analyseur global remplace
 * ces octets par un objet, et re-serialiser produirait une autre chaine — un
 * espace, un ordre de cles — dont la signature ne correspondrait plus. Cette
 * route lit donc le corps brut, et ne le decode qu'une fois la signature
 * verifiee.
 *
 * **Aucune authentification de plateforme ici.** ChapChap ne porte ni jeton ni
 * cookie : c'est la signature qui fait foi, et elle seule.
 *
 * **Toute reponse HTTP met fin aux reprises de ChapChap**, y compris un 500 —
 * seule une absence de reponse est retentee. Un rappel perdu n'est donc pas
 * rattrape tout seul : c'est la relecture du statut
 * (`verifierStatutPaiement`) qui ferme le trou, et le tableau de bord de
 * ChapChap permet de renvoyer la notification a la main.
 */
const router = Router();

router.post(
  '/chapchap',
  express.raw({ type: ['application/json', 'text/plain'], limit: '256kb' }),
  async (req: Request, res: Response) => {
    const signature = req.header('CCP-HMAC-Signature') ?? '';
    const brut: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body ?? ''));

    if (!chapchap.verifierSignature(brut, signature)) {
      // 401 et non 200 : ce n'est pas ChapChap, et rien ne doit etre rejoue.
      logger.warn('[CHAPCHAP] rappel refuse : signature invalide', {
        taille: brut.length, avecSignature: signature.length > 0,
      });
      res.status(401).json({ success: false, error: 'Signature invalide' });
      return;
    }

    // Deux formes de rappel (reference ChapChap, « Webhooks ») : E-Commerce
    // (`operation_id`, `status.code`, `transaction`) et paiement direct PULL
    // (`request_id`, `status` en chaine, `request_data.order_id`,
    // `payment_transaction`).
    let charge: {
      order_id?: string;
      operation_id?: string;
      amount?: number;
      status?: { code?: string } | string;
      transaction?: { payment_reference?: string; payment_method?: string } | null;
      request_id?: string;
      request_data?: { order_id?: string | null } | null;
      payment_transaction?: { payment_reference?: string; payment_method?: string } | null;
    };
    try {
      charge = JSON.parse(brut.toString('utf8'));
    } catch {
      logger.warn('[CHAPCHAP] rappel signe mais illisible');
      res.status(400).json({ success: false, error: 'Corps illisible' });
      return;
    }

    const estDirect = typeof charge.request_id === 'string' && charge.request_id.length > 0;
    const operationId = estDirect ? chapchap.PREFIXE_PULL + charge.request_id : charge.operation_id;
    const commande = estDirect ? (charge.request_data?.order_id ?? undefined) : charge.order_id;
    const statut = estDirect
      ? chapchap.statutDemandePull(typeof charge.status === 'string' ? charge.status : undefined)
      : (typeof charge.status === 'object' ? charge.status?.code : undefined);
    const transaction = estDirect ? charge.payment_transaction : charge.transaction;
    logger.info('[CHAPCHAP] rappel recu', {
      commande, operationId, statut,
    });

    if (!commande || !statut) {
      // Signe, donc authentique, mais inexploitable : rien a rejouer.
      res.status(200).json({ success: true, message: 'Rappel sans commande ni statut' });
      return;
    }

    // **Le prefixe dit ce que le rappel vise.** `VNT-` une vente de
    // pharmacie, `FAC-` la facture d'une consultation. Chercher dans les deux
    // tables a l'aveugle marcherait tant que les identifiants ne se croisent
    // pas — ce qu'aucune contrainte ne garantit.
    // `FVI-` : un paiement de facture de visite (lot 3b, 2026-12-03), par
    // telephone depuis la caisse ou en ligne par le patient.
    if (commande.startsWith('FVI-')) {
      try {
        const issue = await appliquerStatutEncaissement(commande.slice(4), statut, { referenceTransaction: transaction?.payment_reference ?? null });
        res.status(200).json({ success: true, message: issue.dejaPayee ? 'Deja reglee' : 'Statut applique' });
      } catch (e) {
        if (/non trouve/i.test((e as Error).message)) {
          logger.warn('[CHAPCHAP] rappel pour un paiement de visite inconnu', { commande });
          res.status(200).json({ success: true, message: 'Operation inconnue, rappel acquitte' });
          return;
        }
        logger.error('[CHAPCHAP] rappel de visite non traite', { commande, statut, erreur: (e as Error).message });
        res.status(500).json({ success: false, error: 'Traitement impossible' });
      }
      return;
    }

    const vente = commande.startsWith('VNT-');
    const idCible = commande.replace(/^(VNT|FAC)-/, '');

    // Une vente se retrouve par son **operation**, pas par la commande :
    // l'operation est ouverte avant que la vente n'existe, et le `order_id`
    // ne peut donc pas porter son identifiant.
    if (vente && !operationId) {
      logger.warn('[CHAPCHAP] rappel de vente sans operation', { commande });
      res.status(200).json({ success: true, message: 'Rappel sans operation, acquitte' });
      return;
    }

    try {
      const issue = vente
        ? await appliquerPaiementParOperation(operationId!, statut, {
            referenceTransaction: transaction?.payment_reference ?? null,
          })
        : await appliquerStatutPasserelle(idCible, statut, {
            referenceTransaction: transaction?.payment_reference ?? null,
            moyenPaiement: transaction?.payment_method ?? null,
          });
      // Un rappel rejoue sur une facture deja payee est le cas normal, pas une
      // erreur : plusieurs notifications peuvent porter la meme operation.
      res.status(200).json({
        success: true,
        message: issue.dejaPayee ? 'Deja reglee' : 'Statut applique',
      });
    } catch (e) {
      // Une facture inconnue n'est pas une panne : un rappel peut viser une
      // operation creee hors de cette base (un autre environnement partageant
      // le meme compte marchand). On l'acquitte pour ne pas le faire rejouer.
      const message = (e as Error).message;
      if (/non trouvee/i.test(message)) {
        logger.warn('[CHAPCHAP] rappel pour une operation inconnue', { commande });
        res.status(200).json({ success: true, message: 'Operation inconnue, rappel acquitte' });
        return;
      }
      logger.error('[CHAPCHAP] rappel non traite', { commande, statut, erreur: message });
      res.status(500).json({ success: false, error: 'Traitement impossible' });
    }
  }
);

export default router;
