import { Router } from 'express';
import { noterVisiteController } from '../controllers/visites.controller';

// Le compteur de visites (decision du 2026-12-07) : public, puisqu'il compte
// aussi les visiteurs sans compte. Il n'accepte rien et ne rend rien.
const router = Router();

router.post('/', noterVisiteController);

export default router;
