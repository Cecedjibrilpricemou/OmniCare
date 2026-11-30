// Le rappel de Chap Chap Pay, sous ses deux formes (2026-11-30).
//
// E-Commerce : `operation_id`, `status.code`, `transaction`.
// Paiement direct (PULL) : `request_id`, `status` en chaine,
// `request_data.order_id`, `payment_transaction`.
//
// La route est lancee pour de vrai, sur un port local : la signature se
// verifie sur les octets exacts du corps, et c'est cela qu'il faut eprouver.
import { createHmac } from 'crypto';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../src/services/paiement.service', () => ({ appliquerStatutPasserelle: jest.fn() }));
jest.mock('../src/services/vente.service', () => ({ appliquerPaiementParOperation: jest.fn() }));

import webhook from '../src/routes/webhook-chapchap.routes';

type M = jest.Mock;
const { appliquerStatutPasserelle } = jest.requireMock('../src/services/paiement.service') as { appliquerStatutPasserelle: M };
const { appliquerPaiementParOperation } = jest.requireMock('../src/services/vente.service') as { appliquerPaiementParOperation: M };

const CLE = 'cle-d-encryptage-de-test';
let serveur: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use('/webhooks', webhook);
  await new Promise<void>((ok) => { serveur = app.listen(0, '127.0.0.1', () => ok()); });
  base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/webhooks/chapchap`;
});
afterAll(async () => { await new Promise((ok) => serveur.close(ok)); });

beforeEach(() => {
  jest.clearAllMocks();
  process.env['CHAPCHAP_HMAC_KEY'] = CLE;
  appliquerStatutPasserelle.mockResolvedValue({ dejaPayee: false });
  appliquerPaiementParOperation.mockResolvedValue({ dejaPayee: false });
});

async function envoyer(charge: unknown, signature?: string) {
  const corps = JSON.stringify(charge);
  return fetch(base, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'CCP-HMAC-Signature': signature ?? createHmac('sha256', CLE).update(corps).digest('hex'),
    },
    body: corps,
  });
}

const PULL_VENTE = {
  request_id: 'req-1',
  request_data: { account_number: '620000001', amount: 20000, payment_channel: 'orange_money', order_id: 'VNT-abc' },
  payment_transaction: { payment_method: 'orange_money', payment_reference: 'PULL-OM-1' },
  status: 'success',
  status_message: 'Transaction terminee avec succes',
};

describe('le rappel d un paiement direct (PULL)', () => {
  it('regle la vente par sa demande, prefixee pull:', async () => {
    const r = await envoyer(PULL_VENTE);
    expect(r.status).toBe(200);
    expect(appliquerPaiementParOperation).toHaveBeenCalledWith('pull:req-1', 'success', { referenceTransaction: 'PULL-OM-1' });
  });

  it('regle la facture d une commande par son numero FAC-', async () => {
    const r = await envoyer({ ...PULL_VENTE, request_data: { ...PULL_VENTE.request_data, order_id: 'FAC-fac1' } });
    expect(r.status).toBe(200);
    expect(appliquerStatutPasserelle).toHaveBeenCalledWith('fac1', 'success', {
      referenceTransaction: 'PULL-OM-1', moyenPaiement: 'orange_money',
    });
  });

  it('un echec reste un echec, jamais un paiement', async () => {
    await envoyer({ ...PULL_VENTE, status: 'error', payment_transaction: null });
    expect(appliquerPaiementParOperation).toHaveBeenCalledWith('pull:req-1', 'error', { referenceTransaction: null });
  });
});

describe('le rappel E-Commerce, inchange', () => {
  it('regle la facture par son numero', async () => {
    const r = await envoyer({
      order_id: 'FAC-fac2', operation_id: 'op-1', amount: 3000,
      status: { code: 'success', description: 'ok' },
      transaction: { payment_method: 'mtn_momo', payment_reference: 'ECOM-1' },
    });
    expect(r.status).toBe(200);
    expect(appliquerStatutPasserelle).toHaveBeenCalledWith('fac2', 'success', {
      referenceTransaction: 'ECOM-1', moyenPaiement: 'mtn_momo',
    });
  });
});

describe('la signature', () => {
  it('refuse un rappel mal signe, et n applique rien', async () => {
    const r = await envoyer(PULL_VENTE, 'f'.repeat(64));
    expect(r.status).toBe(401);
    expect(appliquerPaiementParOperation).not.toHaveBeenCalled();
  });
});
