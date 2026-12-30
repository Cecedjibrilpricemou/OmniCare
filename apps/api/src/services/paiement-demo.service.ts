// Les paiements en mode demo (2026-12-30).
//
// L'interrupteur du super admin (Parametres > Facturation). Allume, aucun
// paiement mobile ne passe par Chap Chap Pay : il est confirme tout de suite,
// sans debit, pour que les tests puissent continuer.
//
// **Illisible veut dire eteint.** Si les parametres ne se lisent pas, on reste
// sur le vrai paiement : un paiement gratuit par accident serait pire qu'un
// paiement qui echoue.
import { logger } from '../config/logger';
import { getValeursParametres } from './parametres.service';

export async function paiementsDemoActifs(): Promise<boolean> {
  try {
    const { facturation } = await getValeursParametres();
    return facturation?.modeDemo === true;
  } catch (e) {
    logger.warn('[PAIEMENT] mode demo illisible : paiement reel', { erreur: (e as Error).message });
    return false;
  }
}
