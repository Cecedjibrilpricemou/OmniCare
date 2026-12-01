import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import * as course from '../services/course.service';
import * as zone from '../services/livreur-zone.service';
import * as remise from '../services/remise-livraison.service';
import * as echec from '../services/echec-livraison.service';
import * as suivi from '../services/suivi-trajet.service';
import {
  choisirOffreCourseSchema,
  confirmerReceptionCourseSchema,
  definirCommunesDesserviesSchema,
  definirEnServiceSchema,
  echecLivraisonSchema,
  positionLivreurSchema,
  proposerOffreCourseSchema,
  receptionBonSchema,
  receptionParPharmacieSchema,
  remettreAuMotardSchema,
  renoncerLivraisonSchema,
} from '../validators/api.schemas';

const router = Router();

router.use(authenticate);

router.get('/ouvertes', requireRole('LIVREUR'), async (req: AuthRequest, res: Response) => {
  const data = await course.coursesOuvertesPour(req.user!);
  res.json({ success: true, data });
});

router.get('/mes-courses', requireRole('LIVREUR'), async (req: AuthRequest, res: Response) => {
  const data = await course.coursesDuLivreur(req.user!);
  res.json({ success: true, data });
});

// M4 : le motard regle lui-meme sa disponibilite et ses communes desservies.
// Declarees avant les routes `/:id/...`.
router.get('/livreur/profil', requireRole('LIVREUR'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await zone.monProfilLivreur(req.user!) });
});

router.put('/livreur/service', requireRole('LIVREUR'), validateBody(definirEnServiceSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await zone.definirEnService(req.user!, req.body.enService) });
});

router.put('/livreur/communes', requireRole('LIVREUR'), validateBody(definirCommunesDesserviesSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await zone.definirCommunesDesservies(req.user!, req.body.communes) });
});

router.get(
  '/commande/:idCommande/offres',
  requireRole('PATIENT'),
  async (req: AuthRequest, res: Response) => {
    const data = await course.offresDeMaCommande(req.user!, String(req.params['idCommande']));
    res.json({ success: true, data });
  },
);

// EF-10-06 : le patient confirme la reception par le bon de remise. Avant
// les routes en /:id, pour que « reception » ne soit pas pris pour un id.
router.post('/reception', requireRole('PATIENT'), validateBody(receptionBonSchema), async (req: AuthRequest, res: Response) => {
  const data = await remise.confirmerReception(req.user!, req.body);
  res.json({ success: true, data });
});

// EF-10-10 : le livreur envoie sa position pendant la livraison.
router.post('/:id/position', requireRole('LIVREUR'), validateBody(positionLivreurSchema), async (req: AuthRequest, res: Response) => {
  const data = await suivi.envoyerPosition(req.user!, String(req.params['id']), req.body);
  res.json({ success: true, data });
});

// EF-10-10 : le patient suit sa livraison sur la carte.
router.get('/:id/suivi', requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data = await suivi.suiviDeLaCourse(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

// EF-10-08 : le livreur n'a pas pu remettre le colis.
router.post('/:id/echec', requireRole('LIVREUR'), validateBody(echecLivraisonSchema), async (req: AuthRequest, res: Response) => {
  const data = await echec.signalerEchec(req.user!, String(req.params['id']), req.body);
  res.json({ success: true, data, message: 'Echec de livraison signale' });
});

// EF-10-08 : la pharmacie relance le meme livreur.
router.post('/:id/nouvelle-tentative', requireRole('PHARMACIEN'), async (req: AuthRequest, res: Response) => {
  const data = await echec.nouvelleTentative(req.user!, String(req.params['id']));
  res.json({ success: true, data, message: 'Nouvelle tentative de livraison' });
});

// EF-10-08 : le colis est revenu ; la commande passe au retrait.
router.post('/:id/retour', requireRole('PHARMACIEN'), async (req: AuthRequest, res: Response) => {
  const data = await echec.retourALaPharmacie(req.user!, String(req.params['id']));
  res.json({ success: true, data, message: 'Colis revenu a la pharmacie' });
});

// EF-10-06 : la pharmacie imprime le bon de remise, a donner au livreur avec le colis.
router.post('/:id/bon-de-remise', requireRole('PHARMACIEN'), async (req: AuthRequest, res: Response) => {
  const data = await remise.emettreBonDeRemise(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

// EF-10-06 : le client n'a pu ni scanner ni taper le code ; la pharmacie confirme, avec un motif.
router.post('/:id/reception-pharmacie', requireRole('PHARMACIEN'), validateBody(receptionParPharmacieSchema), async (req: AuthRequest, res: Response) => {
  const data = await remise.confirmerReceptionParPharmacie(req.user!, String(req.params['id']), req.body.motif);
  res.json({ success: true, data, message: 'Reception confirmee par la pharmacie' });
});

router.post(
  '/:id/offres',
  requireRole('LIVREUR'),
  validateBody(proposerOffreCourseSchema),
  async (req: AuthRequest, res: Response) => {
    const data = await course.proposer(req.user!, String(req.params['id']), req.body);
    res.json({ success: true, data, message: 'Offre enregistree' });
  },
);

router.post(
  '/commande/:idCommande/choisir',
  requireRole('PATIENT'),
  validateBody(choisirOffreCourseSchema),
  async (req: AuthRequest, res: Response) => {
    const data = await course.choisirOffre(
      req.user!,
      String(req.params['idCommande']),
      req.body.idOffre,
    );
    res.json({ success: true, data, message: 'Offre choisie' });
  },
);

router.post(
  '/:id/recu',
  requireRole('PATIENT'),
  validateBody(confirmerReceptionCourseSchema),
  async (req: AuthRequest, res: Response) => {
    const data = await course.declarerRecu(req.user!, String(req.params['id']));
    res.json({ success: true, data, message: 'Reception declaree, commande cloturee' });
  },
);

// R1 : apres le delai final, le patient relance la recherche d'un livreur.
router.post('/:id/relancer', requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data = await course.relancerCourse(req.user!, String(req.params['id']));
  res.json({ success: true, data, message: 'Recherche de livreur relancee' });
});

router.post(
  '/:id/renoncer',
  requireRole('PATIENT'),
  validateBody(renoncerLivraisonSchema),
  async (req: AuthRequest, res: Response) => {
    const data = await course.renoncerALaLivraison(
      req.user!,
      String(req.params['id']),
      req.body.motif,
    );
    res.json({ success: true, data, message: 'Commande repassee au retrait en pharmacie' });
  },
);

router.post(
  '/:id/remettre',
  requireRole('PHARMACIEN'),
  validateBody(remettreAuMotardSchema),
  async (req: AuthRequest, res: Response) => {
    const data = await course.remettreAuMotard(
      req.user!,
      String(req.params['id']),
      req.body.qrCodeScanne,
    );
    res.json({ success: true, data, message: 'Produits remis au motard attribue' });
  },
);

export default router;
