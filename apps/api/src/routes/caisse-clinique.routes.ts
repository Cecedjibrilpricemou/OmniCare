// L'argent des cliniques, lot 3 : la caisse (2026-12-02).
//
// Le caissier, ou l'accueil a qui la clinique confie la caisse. Ni le medecin
// ni l'administrateur n'encaissent ; l'administrateur donne son accord par son
// mot de passe, depuis l'ecran du caissier.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import * as caisse from '../services/caisse-clinique.service';
import { exigerPermission } from '../services/metiers.service';
import {
  annulerEncaissementSchema,
  demanderPaiementTelephoneSchema,
  appliquerAssuranceFactureSchema,
  cloturerCaisseCliniqueSchema,
  encaisserFactureSchema,
  ouvrirCaisseCliniqueSchema,
  remiseFactureSchema,
} from '../validators/api.schemas';

const router = Router();
router.use(authenticate);
// 2026-12-16 : au laboratoire autonome, le laborantin et le directeur aussi.
// Le service verifie le type de la structure : a l'hopital, rien ne change.
router.use(requireRole('CAISSIER', 'AGENT_ACCUEIL', 'TECHNICIEN_LABO', 'ADMIN_STRUCTURE'));
// Les metiers de l'etablissement (2026-12-04) : la remise et l'assurance se
// retirent a part ; tout le reste, c'est encaisser.
const ENCAISSER = exigerPermission('CAISSE_ENCAISSER');
const REMISE = exigerPermission('CAISSE_REMISE');
const ASSURANCE = exigerPermission('CAISSE_ASSURANCE');
router.use((req, res, next) => {
  if (/^\/factures\/[^/]+\/remise$/.test(req.path)) return REMISE(req as AuthRequest, res, next);
  if (/^\/factures\/[^/]+\/assurance$/.test(req.path)) return ASSURANCE(req as AuthRequest, res, next);
  return ENCAISSER(req as AuthRequest, res, next);
});

router.get('/session', async (req: AuthRequest, res: Response) => {
  const data = await caisse.maCaisse(req.user!);
  res.json({ success: true, data });
});

router.post('/session', validateBody(ouvrirCaisseCliniqueSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisse.ouvrirCaisse(req.user!, req.body);
  res.status(201).json({ success: true, data });
});

router.post('/session/cloturer', validateBody(cloturerCaisseCliniqueSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisse.cloturerCaisse(req.user!, req.body);
  res.json({ success: true, data });
});

router.get('/factures', async (req: AuthRequest, res: Response) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].slice(0, 80) : undefined;
  const data = await caisse.facturesAEncaisser(req.user!, q);
  res.json({ success: true, data });
});

router.get('/factures/:id', async (req: AuthRequest, res: Response) => {
  const data = await caisse.lireFactureCaisse(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

router.post('/factures/:id/encaisser', validateBody(encaisserFactureSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisse.encaisser(req.user!, String(req.params['id']), req.body);
  res.status(201).json({ success: true, data });
});

router.post('/factures/:id/remise', validateBody(remiseFactureSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisse.accorderRemise(req.user!, String(req.params['id']), req.body);
  res.json({ success: true, data });
});

// Lot 3b : la demande part sur le telephone du patient ; on la verifie, ou l'abandonne.
// Lot 5 (2026-12-03) : la carte d'assurance du patient, appliquee a sa facture, ou retiree.
router.post('/factures/:id/assurance', validateBody(appliquerAssuranceFactureSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisse.appliquerAssurance(req.user!, String(req.params['id']), req.body);
  res.json({ success: true, data });
});

router.delete('/factures/:id/assurance', async (req: AuthRequest, res: Response) => {
  const data = await caisse.retirerAssurance(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

router.post('/factures/:id/telephone', validateBody(demanderPaiementTelephoneSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisse.demanderSurTelephone(req.user!, String(req.params['id']), req.body);
  res.status(201).json({ success: true, data });
});

router.post('/encaissements/:id/verifier', async (req: AuthRequest, res: Response) => {
  const data = await caisse.verifierEncaissement(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

router.post('/encaissements/:id/abandonner', async (req: AuthRequest, res: Response) => {
  const data = await caisse.abandonnerEncaissement(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

router.post('/encaissements/:id/annuler', validateBody(annulerEncaissementSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisse.annulerEncaissement(req.user!, String(req.params['id']), req.body);
  res.json({ success: true, data });
});

router.get('/encaissements/:id/recu', async (req: AuthRequest, res: Response) => {
  const html = await caisse.recuEncaissement(req.user!, String(req.params['id']));
  res.type('html').send(html);
});

// Lot 7c (2026-12-06) : le trop-percu rendu au patient, l'hospitalisation finie.
router.get('/a-rendre', async (req: AuthRequest, res: Response) => {
  const data = await caisse.facturesARendre(req.user!);
  res.json({ success: true, data });
});

router.post('/factures/:id/rendre', async (req: AuthRequest, res: Response) => {
  const data = await caisse.rendreTropPercu(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

router.get('/rendus/:id/recu', async (req: AuthRequest, res: Response) => {
  const html = await caisse.recuRendu(req.user!, String(req.params['id']));
  res.type('html').send(html);
});

export default router;
