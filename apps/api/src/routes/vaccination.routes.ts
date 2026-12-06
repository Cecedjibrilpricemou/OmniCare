import { Router } from 'express';
import {
  administrerVaccinController,
  getCarnetVaccinalController,
  getMonCarnetVaccinalController,
  updateVaccinationController,
  getStatsVaccinationController,
} from '../controllers/vaccination.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import { createVaccinationSchema, updateVaccinationSchema } from '../validators/api.schemas';

const router = Router();

// ─── Tous les endpoints nécessitent authentification ─────
router.use(authenticate);

// ─── Routes Patient ───────────────────────────────────────
router.get(
  '/me',
  requireRole('PATIENT'),
  getMonCarnetVaccinalController
);

// ─── Routes ASC / Médecin ─────────────────────────────────
router.post(
  '/',
  requireRole('ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME', 'INFIRMIER'),
  validateBody(createVaccinationSchema),
  administrerVaccinController
);

// S2 : plus de liste des rappels de vaccination. Elle rendait a tout
// soignant les patients du pays entier, nom et telephone compris, sans
// regarder ni sa structure ni le consentement. Aucun ecran ne s'en servait.

router.get(
  '/stats',
  requireRole('ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME', 'ADMIN_STRUCTURE', 'ADMIN_REGIONAL', 'ADMIN_NATIONAL'),
  getStatsVaccinationController
);

router.get(
  '/patient/:id',
  requireRole('ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME', 'INFIRMIER'),
  getCarnetVaccinalController
);

router.put(
  '/:id',
  requireRole('ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME', 'INFIRMIER'),
  validateBody(updateVaccinationSchema),
  updateVaccinationController
);

export default router;