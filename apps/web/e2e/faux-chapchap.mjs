// Faux Chap Chap Pay pour les tests end-to-end : seul le paiement direct
// (PULL) est imite, celui que l'API emploie quand CHAPCHAP_AGENT_CODE est
// renseigne.
//
//   POST /pull/:code/request      -> la demande part « sur le telephone »
//   GET  /pull/:code/request/:id  -> relecture de son statut
//
// Une seconde apres la demande, le client « confirme sur son telephone » : le
// faux envoie le rappel signe (HMAC-SHA256 du corps exact, en-tete
// CCP-HMAC-Signature), comme la vraie passerelle. C'est ce rappel, et lui
// seul, qui fait avancer la commande.
//
// Aucune cle reelle : les valeurs viennent de playwright.config.ts.
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = Number(process.env.FAUX_CHAPCHAP_PORT ?? 3999);
const CLE_API = process.env.CHAPCHAP_API_KEY ?? '';
const CLE_HMAC = process.env.CHAPCHAP_HMAC_KEY ?? '';
const DELAI_CONFIRMATION_MS = 1000;

/** Les demandes recues, par identifiant. */
const demandes = new Map();

const signer = (texte) => createHmac('sha256', CLE_HMAC).update(texte).digest('hex');

function repondre(res, statut, corps) {
  res.writeHead(statut, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(corps));
}

function lireCorps(req) {
  return new Promise((ok, ko) => {
    let texte = '';
    req.setEncoding('utf8');
    req.on('data', (morceau) => { texte += morceau; });
    req.on('end', () => ok(texte));
    req.on('error', ko);
  });
}

async function envoyerRappel(demande) {
  demande.status = 'success';
  const { callback_url: urlRappel, ...charge } = demande;
  const texte = JSON.stringify(charge);
  try {
    const r = await fetch(urlRappel, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CCP-HMAC-Signature': signer(texte) },
      body: texte,
    });
    console.log(`[faux-chapchap] rappel ${demande.request_id} -> ${r.status}`);
  } catch (e) {
    console.error(`[faux-chapchap] rappel impossible : ${e.message}`);
  }
}

const serveur = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/health') return repondre(res, 200, { ok: true });

  if (req.headers['ccp-api-key'] !== CLE_API) {
    return repondre(res, 401, { message: 'Cle API invalide' });
  }

  const lecture = url.pathname.match(/^\/pull\/\d{4,8}\/request\/([\w-]+)$/);
  if (req.method === 'GET' && lecture) {
    const demande = demandes.get(lecture[1]);
    if (!demande) return repondre(res, 404, { message: 'Demande inconnue' });
    const { callback_url: _url, ...vue } = demande;
    return repondre(res, 200, vue);
  }

  if (req.method === 'POST' && /^\/pull\/\d{4,8}\/request$/.test(url.pathname)) {
    const texte = await lireCorps(req);
    // La vraie passerelle refuse une requete POST mal signee.
    if (req.headers['ccp-hmac-signature'] !== signer(texte)) {
      return repondre(res, 401, { message: 'Signature invalide' });
    }
    const corps = JSON.parse(texte);
    if (!corps.callback_url) return repondre(res, 422, { message: 'callback_url manquant' });
    const demande = {
      request_id: randomUUID(),
      status: 'pending',
      request_data: { amount: corps.amount, order_id: corps.order_id, account_number: corps.account_number },
      payment_transaction: { payment_reference: `E2E-${Date.now()}`, payment_method: corps.payment_channel },
      callback_url: corps.callback_url,
    };
    demandes.set(demande.request_id, demande);
    setTimeout(() => void envoyerRappel(demande), DELAI_CONFIRMATION_MS);
    return repondre(res, 200, demande);
  }

  repondre(res, 404, { message: 'Route inconnue' });
});

serveur.listen(PORT, 'localhost', () => {
  console.log(`[faux-chapchap] a l'ecoute sur ${PORT}`);
});
