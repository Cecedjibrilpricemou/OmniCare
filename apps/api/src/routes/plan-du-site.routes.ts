import { Router, Request, Response } from 'express';

import { planDuSite } from '../services/plan-du-site.service';
import { espaceDeLaDemande } from '../utils/espace';

/**
 * Le plan du site du front-office (2026-12-28). nginx sert /sitemap.xml
 * depuis cette route.
 *
 * Public, sans compte : c'est ce que lit Google. Il ne contient que des pages
 * deja publiques (voir plan-du-site.service).
 *
 * **Seulement pour le front-office et la V1.** L'espace professionnel et le
 * back-office n'ont rien a proposer aux moteurs : la meme adresse chez eux
 * repond 404.
 */
const router = Router();

router.get('/', async (req: Request, res: Response) => {
  const espace = espaceDeLaDemande(req.headers);
  if (espace === 'pro' || espace === 'admin') {
    res.status(404).json({ success: false, error: 'Route non trouvee' });
    return;
  }
  const xml = await planDuSite();
  // Un plan public : les moteurs peuvent le garder une heure (le reste de
  // /api/v1 n'est jamais mis en cache, voir sansCache).
  res.set('Cache-Control', 'public, max-age=3600');
  res.type('application/xml; charset=utf-8').send(xml);
});

export default router;
