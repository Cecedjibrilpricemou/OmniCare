// routes/qr.routes.ts — la page ouverte par un QR code, sans connexion
// (2026-12-04). Limitee par adresse dans index.ts : on ne devine pas des codes
// en boucle.
import { Router, type Request, type Response } from 'express';
import { estTypeQr, verifierQr } from '../services/qr-public.service';

const router = Router();

router.get('/:type/:code', async (req: Request, res: Response) => {
  const type = String(req.params['type']);
  if (!estTypeQr(type)) {
    res.status(404).json({ success: false, error: 'Type de code inconnu' });
    return;
  }
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: await verifierQr(type, String(req.params['code'])) });
});

export default router;
