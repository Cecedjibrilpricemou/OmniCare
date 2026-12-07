import { Router } from 'express';
import {
    getDashboardGlobalController,
    getChiffresPlateformeController,
    getAudienceController,
    getHeatmapController,
    getAlertesEpidemiquesController,
    getCouvertureVaccinaleController,
    getTendancesController,
    exporterDonneesController,
} from '../controllers/analytics.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';

// **Les statistiques et l'export sont a l'administration de la plateforme
// seule** (decisions du 2026-11-22). Ils portent sur tout le pays, et classent
// les maladies saisies librement par les medecins : ni le directeur d'un
// etablissement, ni les soignants (medecin, sage-femme, superviseur d'ASC) ne
// les recoivent. Aucun ecran ne les y menait ; le serveur, lui, repondait. Le
// tableau de bord du directeur (pilotage) reste celui de son etablissement.

const router = Router();

// ─── Tous les endpoints nécessitent authentification ─────
router.use(authenticate);

// ─── Dashboard global ─────────────────────────────────────
router.get(
    '/dashboard',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    getDashboardGlobalController
);

// ─── La plateforme en chiffres ───────────────────────────
// Combien de personnes et de structures, rien d'autre : ni liste, ni nom.
router.get(
    '/plateforme',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    getChiffresPlateformeController
);

// ─── Les visites de la plateforme ────────────────────────
// Des nombres par jour : ni adresse, ni appareil, ni compte nomme.
router.get(
    '/audience',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    getAudienceController
);

// ─── Heatmap cartographique ───────────────────────────────
router.get(
    '/heatmap',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    getHeatmapController
);

// ─── Alertes épidémiques ──────────────────────────────────
router.get(
    '/alertes',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    getAlertesEpidemiquesController
);

// ─── Couverture vaccinale ─────────────────────────────────
router.get(
    '/vaccinations/couverture',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    getCouvertureVaccinaleController
);

// ─── Tendances temporelles ────────────────────────────────
router.get(
    '/tendances',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    getTendancesController
);

// ─── Export DHIS2 / CSV ───────────────────────────────────
router.get(
    '/export',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    exporterDonneesController
);

export default router;