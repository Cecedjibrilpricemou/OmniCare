import { Response } from 'express';
import type {
  AlerteEpidemiqueView,
  AudienceView,
  ChiffresPlateformeView,
  CouvertureVaccinaleView,
  DashboardAnalyticsView,
  HeatmapPointView,
  TendanceView,
} from '@baobaoheath/shared-types';
import * as analyticsService from '../services/analytics.service';
import { getChiffresPlateforme } from '../services/chiffres-plateforme.service';
import { getAudience } from '../services/audience.service';
import { AuthRequest } from '../middlewares/auth.middleware';

// Les reponses sont annotees avec les vues partagees : c'est ici que se noue
// le contrat avec le front. Renommer un champ dans le service casse desormais
// la compilation de l'API, au lieu de vider un onglet sans aucun signal.

// ─── Dashboard global ─────────────────────────────────────
export async function getDashboardGlobalController(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const filters = {
      prefecture: req.query.prefecture as string | undefined,
      debut: req.query.debut as string | undefined,
      fin: req.query.fin as string | undefined,
    };
    const data: DashboardAnalyticsView = await analyticsService.getDashboardGlobal(filters);
    res.status(200).json({ success: true, data });
}

// ─── La plateforme en chiffres (2026-12-07) ──────────────
export async function getChiffresPlateformeController(
  _req: AuthRequest,
  res: Response
): Promise<void> {
  const data: ChiffresPlateformeView = await getChiffresPlateforme();
  res.status(200).json({ success: true, data });
}

// ─── Les visites de la plateforme (2026-12-07) ───────────
export async function getAudienceController(
  _req: AuthRequest,
  res: Response
): Promise<void> {
  const data: AudienceView = await getAudience();
  res.status(200).json({ success: true, data });
}

// ─── Données heatmap cartographique ──────────────────────
export async function getHeatmapController(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const filters = {
      pathologie: req.query.pathologie as string | undefined,
      debut: req.query.debut as string | undefined,
      fin: req.query.fin as string | undefined,
    };
    const data: HeatmapPointView[] = await analyticsService.getHeatmapData(filters);
    res.status(200).json({ success: true, data });
}

// ─── Alertes épidémiques ──────────────────────────────────
export async function getAlertesEpidemiquesController(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const alertes = await analyticsService.getAlertesEpidemiques();
    // dateDetection circule en ISO sur le fil : on l'expose explicitement
    // plutot que de laisser JSON.stringify convertir un Date en douce.
    const data: AlerteEpidemiqueView[] = alertes.map((alerte) => ({
      ...alerte,
      dateDetection: alerte.dateDetection.toISOString(),
    }));
    res.status(200).json({ success: true, data });
}

// ─── Couverture vaccinale ─────────────────────────────────
export async function getCouvertureVaccinaleController(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const filters = {
      prefecture: req.query.prefecture as string | undefined,
    };
    const data: CouvertureVaccinaleView = await analyticsService.getCouvertureVaccinale(filters);
    res.status(200).json({ success: true, data });
}

// ─── Tendances temporelles ────────────────────────────────
export async function getTendancesController(
  req: AuthRequest,
  res: Response
): Promise<void> {
  const filters = {
      prefecture: req.query.prefecture as string | undefined,
    };
    const data: TendanceView[] = await analyticsService.getTendances(filters);
    res.status(200).json({ success: true, data });
}

// ─── Export données ───────────────────────────────────────
export async function exporterDonneesController(
  req: AuthRequest,
  res: Response
): Promise<void> {
  // L'ecran envoie le format en minuscules et une periode (« 30j ») : le
  // format n'etait jamais reconnu, la periode jamais lue, et l'ecran recevait
  // toujours tout, en JSON.
  const format = String(req.query.format ?? 'JSON').toUpperCase();
  const filters = {
      format: (['JSON', 'CSV', 'DHIS2'].includes(format) ? format : 'JSON') as 'JSON' | 'CSV' | 'DHIS2',
      debut: (req.query.debut as string | undefined) ?? debutDeLaPeriode(req.query.periode as string | undefined),
      fin: req.query.fin as string | undefined,
      prefecture: req.query.prefecture as string | undefined,
    };

    const data = await analyticsService.exporterDonnees(filters);

    if (filters.format === 'CSV') {
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=export-agrege.csv');
      res.status(200).send(data.contenu);
      return;
    }

    res.status(200).json({ success: true, data });
}

/** Le debut d'une periode choisie a l'ecran (7j, 30j, 3m), ou rien pour « tout ». */
export function debutDeLaPeriode(periode: string | undefined, maintenant = new Date()): string | undefined {
  const jours: Record<string, number> = { '7j': 7, '30j': 30, '3m': 91 };
  const n = periode ? jours[periode] : undefined;
  if (!n) return undefined;
  return new Date(maintenant.getTime() - n * 24 * 60 * 60 * 1000).toISOString();
}
