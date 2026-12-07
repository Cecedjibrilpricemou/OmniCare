import { Router } from 'express';
import {
  getConsultationFhirController,
  getPatientBundleFhirController,
  getPatientFhirController,
} from '../controllers/fhir.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';

const router = Router();

router.use(authenticate);
// L'export emporte tout le dossier : il reste au patient et a ceux qui le
// soignent. Ni l'administration d'une structure ni celle de la plateforme
// (decision du 2026-12-07 : l'administration ne lit aucun contenu medical).
router.use(requireRole('PATIENT', 'ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME'));

router.get('/patients/:id', getPatientFhirController);
router.get('/patients/:id/bundle', getPatientBundleFhirController);
router.get('/consultations/:id', getConsultationFhirController);

export default router;
