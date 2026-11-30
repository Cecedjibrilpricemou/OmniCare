// Le bon de remise d'une livraison (EF-10-06, 2026-11-30).
//
// La pharmacie l'imprime et le remet au livreur avec le colis. Le client
// scanne le QR code depuis son compte, ou tape le code a six chiffres.
//
// **Rien de medical sur ce papier** : il voyage a moto et peut se perdre. Le
// numero de commande, le prenom, le nombre d'articles ; le nom des
// medicaments reste sur la facture, dans le sachet ferme.
import QRCode from 'qrcode';
import type { BonDeRemiseView } from '@baobaoheath/shared-types';

function echapper(texte: string): string {
  return texte.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** « 123456 » devient « 123 456 » : plus facile a lire a voix haute. */
export function codeLisible(code: string): string {
  return code.replace(/^(\d{3})(\d{3})$/, '$1 $2');
}

/** Le HTML du bon, QR compris. Separe de l'impression pour etre eprouve. */
export async function htmlBonDeRemise(bon: BonDeRemiseView, textes: {
  titre: string; commande: string; pour: string; articles: string; code: string; consigne: string;
}): Promise<string> {
  // Correction d'erreur elevee : le papier sera froisse, tache, plie.
  const qr = await QRCode.toDataURL(bon.lien, { width: 260, margin: 2, errorCorrectionLevel: 'H' });
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>${echapper(textes.titre)} ${echapper(bon.numeroCommande)}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  body { font-family: Arial, sans-serif; color: #000; margin: 0; padding: 8px; text-align: center; }
  h1 { font-size: 18px; margin: 0 0 6px; }
  p { margin: 4px 0; font-size: 14px; }
  .numero { font-size: 16px; font-weight: bold; }
  img { width: 240px; height: 240px; margin: 8px auto; display: block; }
  .code { font-size: 26px; font-weight: bold; letter-spacing: 3px; margin: 6px 0; }
  .consigne { font-size: 12px; border-top: 1px dashed #000; padding-top: 6px; margin-top: 8px; }
</style></head>
<body>
  <h1>${echapper(textes.titre)}</h1>
  <p class="numero">${echapper(textes.commande)} ${echapper(bon.numeroCommande)}</p>
  <p>${echapper(textes.pour)} ${echapper(bon.prenomClient)} · ${bon.nombreArticles} ${echapper(textes.articles)}</p>
  <img src="${qr}" alt="QR">
  <p>${echapper(textes.code)}</p>
  <p class="code">${echapper(codeLisible(bon.code))}</p>
  <p class="consigne">${echapper(textes.consigne)}</p>
</body></html>`;
}

/**
 * Ecrit le bon dans une fenetre ouverte AU CLIC (sans quoi le navigateur la
 * bloquerait, l'appel au serveur ayant pris du temps), puis l'imprime.
 */
export async function imprimerBonDeRemise(
  fenetre: Window,
  bon: BonDeRemiseView,
  textes: Parameters<typeof htmlBonDeRemise>[1],
): Promise<void> {
  const html = await htmlBonDeRemise(bon, textes);
  fenetre.document.open();
  fenetre.document.write(html);
  fenetre.document.close();
  // L'image du QR doit etre chargee avant l'impression.
  setTimeout(() => { fenetre.focus(); fenetre.print(); }, 300);
}
