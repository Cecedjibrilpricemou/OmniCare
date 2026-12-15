// Le reçu d'une vente au comptoir (2026-11-24), au format des tickets de caisse
// des officines de Conakry : 80 mm de large, en-tete de la pharmacie et de son
// titulaire, numero et date, une ligne par produit (quantite, designation,
// total), le total en gras, le mode de paiement, « Merci de votre visite,
// meilleure sante » et le numero en code-barres.
//
// Le controle d'acces est celui de `getVente` : la pharmacie de la vente, et
// pour un agent autre que le titulaire, ses propres ventes du jour.
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import type { VenteComptoirView } from '@baobaoheath/shared-types';
import { getVente, officineDe } from './vente.service';
import { echapper } from './hopital.service';
import { codeBarresSvg } from '../utils/code-barres';

const MOIS = ['JAN', 'FEV', 'MARS', 'AVR', 'MAI', 'JUIN', 'JUIL', 'AOUT', 'SEPT', 'OCT', 'NOV', 'DEC'];

/** « 23 NOV 26 - 12:02 », a l'heure de Conakry (UTC, toute l'annee). */
export function dateDuTicket(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())} ${MOIS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)} - ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** « 130 000 » : espaces fines comme sur les tickets, sans decimales. */
export function montant(v: number): string {
  return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** « MSD » : les initiales du vendeur, comme sur les tickets. */
export function initiales(prenom: string, nom: string): string {
  return `${prenom} ${nom}`.split(/[\s-]+/).filter(Boolean).map((m) => m[0]!.toUpperCase()).join('').slice(0, 4);
}

/** « IBUPROFENE 400 MG COMPRIME » : le libelle, et ce qu'il ne dit pas deja. */
export function designation(m: { libelle: string; dosage?: string | null; forme?: string | null }): string {
  const bas = m.libelle.toLowerCase();
  const sup = [m.dosage, m.forme].filter((x): x is string => !!x && !bas.includes(x.toLowerCase()));
  return [m.libelle, ...sup].join(' ').toUpperCase();
}

const MODE: Record<string, string> = {
  ESPECES: 'ESPÈCES REÇU',
  ORANGE_MONEY: 'ORANGE MONEY',
  MTN_MOMO: 'MTN MOBILE MONEY',
};

/** Le numero du payeur ne s'imprime pas en clair : les deux derniers chiffres. */
function numeroMasque(n: string | null | undefined): string {
  const chiffres = (n ?? '').replace(/\D/g, '');
  return chiffres.length >= 4 ? `•••• ${chiffres.slice(-2)}` : '';
}

export async function documentRecuVente(user: JwtPayload, idVente: string): Promise<string> {
  const vente = await getVente(user, idVente);
  const idStructure = await officineDe(user.userId);
  const [officine, titulaire] = await Promise.all([
    prisma.structureSante.findUnique({
      where: { id: idStructure },
      select: {
        nom: true, adresse: true, quartier: true, commune: true, prefecture: true, telephone: true,
        enteteDocuments: { select: { ligneSousNom: true, mentionPied: true } },
      },
    }),
    prisma.utilisateur.findFirst({
      where: { idStructure, estActif: true, pharmacienProfile: { roleOfficine: 'TITULAIRE' } },
      select: { prenom: true, nom: true },
      orderBy: { creeLe: 'asc' },
    }),
  ]);
  return rendreRecuVente(vente, officine, titulaire);
}

export function rendreRecuVente(
  v: VenteComptoirView,
  officine: {
    nom: string; adresse?: string | null; quartier?: string | null; commune?: string | null; prefecture?: string | null; telephone?: string | null;
    /** Lot C des parametres (2026-12-15) : les deux mentions du titulaire. */
    enteteDocuments?: { ligneSousNom: string | null; mentionPied: string | null } | null;
  } | null,
  titulaire: { prenom: string; nom: string } | null,
): string {
  const e = echapper;
  const lignes = v.lignes ?? [];
  const articles = lignes.reduce((n, l) => n + l.quantite, 0);
  const adresse = [officine?.adresse, officine?.quartier].filter(Boolean).join(', ');
  const ville = officine?.prefecture ?? '';
  const ligneSousNom = (officine?.enteteDocuments?.ligneSousNom ?? '').trim();
  const mentionPied = (officine?.enteteDocuments?.mentionPied ?? '').trim();

  const enTete = [
    `<div class="nom">${e((officine?.nom ?? 'PHARMACIE').toUpperCase())}</div>`,
    ligneSousNom ? `<div>${e(ligneSousNom.toUpperCase())}</div>` : '',
    titulaire ? `<div>DR ${e(`${titulaire.nom} ${titulaire.prenom}`.toUpperCase())}</div>` : '',
    adresse ? `<div>${e(adresse.toUpperCase())}</div>` : '',
    officine?.commune ? `<div>COMM. DE ${e(officine.commune.toUpperCase())}</div>` : '',
    ville && ville.toLowerCase() !== (officine?.commune ?? '').toLowerCase() ? `<div>${e(ville.toUpperCase())}</div>` : '',
    officine?.telephone ? `<div>TÉL. : ${e(officine.telephone)}</div>` : '',
  ].join('');

  const avis = v.statut === 'ANNULEE'
    ? `<div class="avis">VENTE ANNULÉE${v.motifAnnulation ? ` — ${e(v.motifAnnulation)}` : ''}</div>`
    : v.statut === 'EN_ATTENTE'
      ? '<div class="avis">PAIEMENT EN ATTENTE — CE TICKET N’EST PAS UN REÇU</div>'
      : '';

  const corps = lignes.map((l) => `<tr><td class="q">${l.quantite}</td><td>${e(designation(l.medicament))}</td><td class="m">${montant(l.montantGnf)}</td></tr>`).join('');

  const assurance = v.montantAssureGnf > 0
    ? `<tr><td colspan="2">PART ASSURANCE${v.assureur ? ` (${e(v.assureur.nom.toUpperCase())})` : ''}</td><td class="m">-${montant(v.montantAssureGnf)}</td></tr>
       <tr class="apayer"><td colspan="2">À PAYER</td><td class="m">${montant(v.montantPatientGnf)}</td></tr>`
    : '';

  // EF-08-07 : ce qui a ete rendu au client, et ce qu'il a finalement paye.
  const rembourse = v.montantRembourseGnf ?? 0;
  const remboursements = rembourse > 0
    ? `${(v.remboursements ?? []).map((r) => `<tr><td colspan="2">REMBOURSÉ ${e(new Date(r.creeLe).toLocaleDateString('fr-FR'))}</td><td class="m">-${montant(r.montantGnf)}</td></tr>`).join('')}
       <tr class="apayer"><td colspan="2">PAYÉ, NET DES REMBOURSEMENTS</td><td class="m">${montant(v.montantPatientGnf - rembourse)}</td></tr>`
    : '';

  const paiement = [MODE[v.modePaiement] ?? v.modePaiement, numeroMasque(v.numeroOperateur)].filter(Boolean).join(' ');

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reçu ${e(v.numero)}</title>
<style>
@page{size:80mm auto;margin:3mm}
*{box-sizing:border-box}
body{margin:0 auto;padding:4mm 3mm;width:80mm;font-family:"Courier New",Courier,monospace;font-size:12px;line-height:1.35;color:#000;background:#fff}
.centre{text-align:center}
.nom{font-weight:700;font-size:15px;letter-spacing:.02em}
.sep{border-top:1px dashed #000;margin:6px 0}
.ref{display:grid;grid-template-columns:auto 1fr;column-gap:8px;margin:6px 0}
table{width:100%;border-collapse:collapse}
th{font-weight:700;text-align:left;padding:2px 0}
td{vertical-align:top;padding:2px 0}
.q{width:3.2em}
.m{text-align:right;white-space:nowrap;padding-left:6px}
th.m{text-align:right}
.total td{font-weight:700;font-size:14px;padding-top:6px}
.apayer td{font-weight:700}
.avis{border:2px solid #000;padding:4px;margin:6px 0;text-align:center;font-weight:700}
.merci{margin-top:10px;text-align:center;font-weight:700}
.code{margin-top:8px;text-align:center}
.code svg{max-width:100%;height:auto}
.code div{font-size:11px;letter-spacing:.08em}
@media screen{body{margin:16px auto;box-shadow:0 1px 6px rgba(0,0,0,.25)}}
</style></head>
<body>
<div class="centre">${enTete}</div>
<div class="sep"></div>
<div class="ref"><span>REÇU :</span><span>${e(v.numero)}&nbsp;&nbsp;${e(initiales(v.vendeur.prenom, v.vendeur.nom))}</span>
<span>DATE :</span><span>${dateDuTicket(new Date(v.creeLe))}</span>
${v.numeroOrdonnance ? `<span>ORD. :</span><span>${e(v.numeroOrdonnance)}</span>` : ''}</div>
${avis}
<table>
<thead><tr><th class="q">QTE</th><th>DÉSIGNATION</th><th class="m">TOTAL</th></tr></thead>
<tbody>${corps}</tbody>
<tfoot>
<tr class="total"><td colspan="2">TOTAL</td><td class="m">${montant(v.montantNetGnf)} GNF</td></tr>
${assurance}
${remboursements}
<tr><td colspan="3">${articles} ARTICLE(S) REÇU(S)</td></tr>
</tfoot>
</table>
<div class="sep"></div>
<div>${e(paiement)}</div>
<div class="merci">MERCI DE VOTRE VISITE<br>MEILLEURE SANTÉ</div>
${mentionPied ? `<div class="centre">${e(mentionPied.toUpperCase())}</div>` : ''}
<div class="code">${codeBarresSvg(v.numero)}<div>${e(v.numero)}</div></div>
</body></html>`;
}
