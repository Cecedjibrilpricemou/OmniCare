// routes/suggestions-recherche.routes.ts
// Les propositions de la recherche publique, pendant la frappe (2026-12-26).
//
// Sans compte, comme la recherche de produits, et pas journalisee pour la meme
// raison. Montee avant la limite generale de l'API, avec la sienne (index.ts) :
// une lettre tapee est une demande, et une recherche ne doit pas manger le
// quota des requetes utiles.
import { Router, type Request, type Response } from 'express';
import type { PorteeSuggestions, SuggestionsRechercheView } from '@baobaoheath/shared-types';
import { validateQuery } from '../middlewares/validate.middleware';
import { suggestionsRechercheSchema } from '../validators/api.schemas';
import { suggererRecherche } from '../services/suggestions-recherche.service';

const router = Router();

router.get('/', validateQuery(suggestionsRechercheSchema), async (req: Request, res: Response) => {
  const { q, portee } = req.query as unknown as { q: string; portee: PorteeSuggestions };
  const data: SuggestionsRechercheView = await suggererRecherche(q, portee);
  res.json({ success: true, data });
});

export default router;
