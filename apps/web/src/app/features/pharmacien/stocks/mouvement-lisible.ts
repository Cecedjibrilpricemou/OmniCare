// L'historique des mouvements, lisible par tout le monde (2026-11-24).
//
// Le constat du proprietaire : « -1 » et « +1000 », le titulaire les comprend ;
// un nouveau pharmacien, non. L'ecran dit maintenant deux choses seulement :
// **Entree** (ce qui arrive dans la pharmacie) ou **Sortie** (ce qui en part),
// la quantite avec son unite, sans signe, et la raison en clair.
//
// Le serveur enregistre la raison en texte technique (« Vente VE-2026-000002 »,
// « Delivrance ordonnance <id> », « Annulation vente <id>: motif ») : on la
// reconnait ici et on la redit en phrase. Un mouvement inconnu garde son texte.
import type { MouvementStockView } from '@baobaoheath/shared-types';

export type SensMouvement = 'ENTREE' | 'SORTIE';

export interface MouvementLisible {
  sens: SensMouvement;
  /** La quantite, sans signe : le sens la porte. */
  quantite: number;
  /** La raison : une cle de traduction et ses valeurs. */
  raison: string;
  valeurs: Record<string, string>;
}

const PREFIXE = 'PHARMACIEN.STOCKS.MVT.';

export function mouvementLisible(m: Pick<MouvementStockView, 'type' | 'quantite' | 'motif' | 'reference'>): MouvementLisible {
  const sens: SensMouvement = m.quantite >= 0 ? 'ENTREE' : 'SORTIE';
  const quantite = Math.abs(m.quantite);
  const motif = (m.motif ?? '').trim();
  const lisible = (raison: string, valeurs: Record<string, string> = {}): MouvementLisible =>
    ({ sens, quantite, raison: PREFIXE + raison, valeurs });

  let r: RegExpMatchArray | null;
  if (m.type === 'SORTIE' && (r = motif.match(/^Vente\s+(\S+)/))) return lisible('VENTE', { numero: r[1]! });
  if (m.type === 'SORTIE' && /^Delivrance ordonnance/i.test(motif)) return lisible('ORDONNANCE');
  if (m.type === 'ENTREE' && (r = motif.match(/^Approvisionnement\s+(\S+)/))) return lisible('LIVRAISON', { numero: r[1]! });
  if (m.type === 'ENTREE' && /^Reapprovisionnement rapide$/i.test(motif)) return lisible('REAPPRO_RAPIDE');
  if (m.type === 'CORRECTION' && /^Annulation vente/i.test(motif)) {
    return lisible('VENTE_ANNULEE', { motif: motif.replace(/^Annulation vente[^:]*:\s*/i, '') });
  }
  if (m.type === 'AJUSTEMENT') return lisible('INVENTAIRE', { motif });
  return lisible('AUTRE', { motif: motif || m.reference || '' });
}
