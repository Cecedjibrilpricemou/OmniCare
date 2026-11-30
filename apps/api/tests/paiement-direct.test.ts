// Le paiement direct sur le telephone du client (API PULL, 2026-11-30).
//
// Le pharmacien demande « vous payez comment ? », choisit Orange Money ou MTN
// et saisit le numero ; le patient, chez lui, fait de meme. La demande part
// sur le telephone, le client confirme par le menu de son operateur.
//
// Reference ChapChap : POST /pull/{access_code}/request, signe ; GET
// /pull/{access_code}/request/{request_id} ; statuts initiating, pending,
// success, error.
import { createHmac } from 'crypto';
import {
  demanderPaiementDirect, normaliserNumero, pullEstConfigure, relireOperation, statutDemandePull,
} from '../src/services/chapchap.service';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

const CLE = 'cle-d-encryptage-de-test';
const signer = (corps: string) => createHmac('sha256', CLE).update(corps).digest('hex');

const fetchOrigine = global.fetch;
let appels: { url: string; init: RequestInit }[];
let reponse: Record<string, unknown>;

beforeEach(() => {
  process.env['CHAPCHAP_API_KEY'] = 'a'.repeat(64);
  process.env['CHAPCHAP_HMAC_KEY'] = CLE;
  process.env['CHAPCHAP_AGENT_CODE'] = '111222';
  process.env['CHAPCHAP_CALLBACK_URL'] = 'https://exemple.test/api/v1/webhooks/chapchap';
  appels = [];
  reponse = { request_id: 'req-1', status: 'pending', request_data: { amount: 20000, order_id: 'VNT-1' } };
  global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(reponse), { status: 201, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
});
afterEach(() => {
  delete process.env['CHAPCHAP_AGENT_CODE'];
  delete process.env['CHAPCHAP_CALLBACK_URL'];
});
afterAll(() => { global.fetch = fetchOrigine; });

describe('le paiement direct (PULL)', () => {
  it('n est disponible qu avec le code d acces de l agent', () => {
    expect(pullEstConfigure()).toBe(true);
    process.env['CHAPCHAP_AGENT_CODE'] = '';
    expect(pullEstConfigure()).toBe(false);
  });

  it('envoie la demande sur le telephone, signee, le numero ramene a neuf chiffres', async () => {
    const op = await demanderPaiementDirect({
      montantGnf: 20000, modePaiement: 'ORANGE_MONEY', numero: '+224 622 00 00 00', nomClient: 'Awa Camara', orderId: 'VNT-1',
    });

    const { url, init } = appels[0];
    expect(url).toBe('https://chapchappay.com/api/pull/111222/request');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['CCP-HMAC-Signature']).toBe(signer(init.body as string));
    expect(JSON.parse(init.body as string)).toEqual({
      amount: 20000, payment_channel: 'orange_money', account_number: '622000000', account_name: 'Awa Camara',
      order_id: 'VNT-1', fee_handling: 'deduct', callback_url: 'https://exemple.test/api/v1/webhooks/chapchap',
    });
    expect(op).toMatchObject({ operationId: 'pull:req-1', statut: 'pending', urlPaiement: '', montantGnf: 20000 });
  });

  it('MTN MoMo part sur le canal mtn_momo ; les especes ne passent pas par ici', async () => {
    await demanderPaiementDirect({ montantGnf: 5000, modePaiement: 'MTN_MOMO', numero: '660000001', orderId: 'FAC-1' });
    expect(JSON.parse(appels[0].init.body as string).payment_channel).toBe('mtn_momo');
    await expect(demanderPaiementDirect({ montantGnf: 5000, modePaiement: 'ESPECES', numero: '660000001', orderId: 'FAC-1' }))
      .rejects.toThrow(/Orange Money ou MTN/);
  });

  it('une demande refusee d emblee par l operateur le dit tout de suite', async () => {
    reponse = { request_id: 'req-2', status: 'error', status_message: 'Numero inconnu de l operateur' };
    await expect(demanderPaiementDirect({ montantGnf: 5000, modePaiement: 'ORANGE_MONEY', numero: '620000002', orderId: 'VNT-2' }))
      .rejects.toThrow(/Numero inconnu/);
  });

  it('sans code d agent, rien ne part', async () => {
    process.env['CHAPCHAP_AGENT_CODE'] = '';
    await expect(demanderPaiementDirect({ montantGnf: 5000, modePaiement: 'ORANGE_MONEY', numero: '620000001', orderId: 'VNT-3' }))
      .rejects.toThrow(/CHAPCHAP_AGENT_CODE/);
    expect(appels).toHaveLength(0);
  });

  it('ramene les numeros a neuf chiffres, et refuse les autres avant tout appel', () => {
    expect(normaliserNumero('00224 620 00 00 01')).toBe('620000001');
    expect(normaliserNumero('620-00-00-01')).toBe('620000001');
    expect(normaliserNumero('224620000001')).toBe('620000001');
    expect(() => normaliserNumero('62000')).toThrow(/neuf chiffres/);
  });

  it('la relecture aiguille : pull: vers la demande, le reste vers l E-Commerce', async () => {
    reponse = {
      request_id: 'req-1', status: 'success', request_data: { amount: 20000, order_id: 'VNT-1' },
      payment_transaction: { payment_reference: 'PULL-OM-1', payment_method: 'orange_money' },
    };
    const op = await relireOperation('pull:req-1');
    expect(appels[0].url).toBe('https://chapchappay.com/api/pull/111222/request/req-1');
    expect(appels[0].init.method).toBe('GET');
    expect(op).toMatchObject({ statut: 'success', referenceTransaction: 'PULL-OM-1', montantGnf: 20000 });

    reponse = { operation_id: 'op-9', amount: 3000, payment_url: 'https://x', status: { code: 'pending' } };
    await relireOperation('op-9');
    expect(appels[1].url).toBe('https://chapchappay.com/api/ecommerce/op-9');
  });

  it('les statuts d une demande se lisent comme ceux de l E-Commerce', () => {
    expect(statutDemandePull('initiating')).toBe('pending');
    expect(statutDemandePull('pending')).toBe('pending');
    expect(statutDemandePull('success')).toBe('success');
    expect(statutDemandePull('error')).toBe('error');
    expect(statutDemandePull('autre')).toBeUndefined();
  });
});
