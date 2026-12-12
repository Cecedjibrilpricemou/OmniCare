import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import * as referentiel from '../services/referentiel.service';
import * as distance from '../services/prescription-distance.service';
import {
  definirReglementeSchema, importerReferentielSchema, motifAdministrationSchema, rechercheProduitDistanceSchema,
} from '../validators/api.schemas';
import { ValidationError } from '../utils/app-error';
import type {
  ColonnesReferentielView,
  RapportImportView,
  TypeReferentiel,
} from '@baobaoheath/shared-types';

/**
 * Import des referentiels (EF-12-03).
 *
 * Reserve a l'administration nationale : un referentiel vaut pour toute la
 * plateforme, et une regle d'interaction erronee se traduirait en alerte
 * fausse — ou absente — chez chaque prescripteur.
 */
const router = Router();

const TYPES: TypeReferentiel[] = ['examens', 'interactions', 'medicaments'];

function typeValide(brut: string): TypeReferentiel {
  if (!TYPES.includes(brut as TypeReferentiel)) {
    throw new ValidationError(`Referentiel « ${brut} » inconnu. Attendu : ${TYPES.join(', ')}`);
  }
  return brut as TypeReferentiel;
}

router.use(authenticate);
router.use(requireRole('ADMIN_NATIONAL', 'SUPER_ADMIN'));

/**
 * Les colonnes a preparer. Declaree avant `/:type/import` pour rester
 * lisible, et parce qu'un operateur la consulte avant d'importer.
 */
/** L'etat du catalogue national : combien de produits, d'AMM, d'essentiels. */
router.get('/medicaments/etat', async (_req: AuthRequest, res: Response) => {
  const data = await referentiel.etatCatalogue();
  res.json({ success: true, data });
});

// ── Lot T5 : la prescription a distance ─────────────────────────────
// La liste nationale des medicaments interdits en consultation en ligne
// (vide au depart) et la case « reglemente ». Chaque geste est motive et va
// au journal d'audit.

router.get('/medicaments/interdits-distance', async (req: AuthRequest, res: Response) => {
  const data = await distance.listerInterdits(req.user!);
  res.json({ success: true, data });
});

router.get('/medicaments/prescription-distance', validateQuery(rechercheProduitDistanceSchema), async (req: AuthRequest, res: Response) => {
  const data = await distance.rechercherProduits(req.user!, String(req.query['q'] ?? ''));
  res.json({ success: true, data });
});

router.post('/medicaments/:id/interdit-distance', validateBody(motifAdministrationSchema), async (req: AuthRequest, res: Response) => {
  const data = await distance.ajouterInterdit(req.user!, req.params['id'] as string, req.body.motif);
  res.json({ success: true, data });
});

router.post('/medicaments/:id/interdit-distance/retirer', validateBody(motifAdministrationSchema), async (req: AuthRequest, res: Response) => {
  const data = await distance.retirerInterdit(req.user!, req.params['id'] as string, req.body.motif);
  res.json({ success: true, data });
});

router.put('/medicaments/:id/reglemente', validateBody(definirReglementeSchema), async (req: AuthRequest, res: Response) => {
  const data = await distance.definirReglemente(req.user!, req.params['id'] as string, req.body.reglemente, req.body.motif);
  res.json({ success: true, data });
});

router.get('/:type/colonnes', async (req: AuthRequest, res: Response) => {
  const type = typeValide(req.params['type'] as string);
  const { obligatoires, facultatives } = referentiel.colonnesAttendues(type);
  const data: ColonnesReferentielView = { type, obligatoires, facultatives };
  res.json({ success: true, data });
});

/**
 * Importe un CSV.
 *
 * `simulation: true` valide tout et n'ecrit rien — c'est ce qu'on lance avant
 * un import reel. La reponse porte **une ligne par ligne du fichier**, avec
 * son verdict : un import qui echoue en silence sur trois lignes est pire que
 * pas d'import.
 */
router.post('/:type/import', validateBody(importerReferentielSchema), async (req: AuthRequest, res: Response) => {
  const type = typeValide(req.params['type'] as string);
  const data: RapportImportView = await referentiel.importerReferentiel(
    type,
    req.body.contenu,
    req.body.simulation === true,
    req.user!.userId,
  );
  const resume = data.simulation
    ? `Simulation : ${data.creees} a creer, ${data.misesAJour} a mettre a jour, ${data.refusees} refusee(s)`
    : `${data.creees} creee(s), ${data.misesAJour} mise(s) a jour, ${data.refusees} refusee(s)`;
  res.json({ success: true, data, message: resume });
});

export default router;
