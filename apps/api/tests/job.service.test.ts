jest.mock('../src/services/analytics.service', () => ({
  detecterEtPersisterAlertesEpidemiques: jest.fn().mockResolvedValue({ total: 0 }),
}));
jest.mock('../src/services/notification.service', () => ({
  verifierRappelsAEnvoyer: jest.fn().mockResolvedValue({ rendezVousARappeler: 0, vaccinationsARappeler: 0 }),
}));
jest.mock('../src/services/ussd.service', () => ({
  expirerSessionsUssd: jest.fn().mockResolvedValue({ count: 0 }),
}));
jest.mock('../src/services/laboratoire.service', () => ({
  traiterAlertesCritiques: jest.fn().mockResolvedValue({ escaladees: 0, relancees: 0, escaladesLiberation: 0 }),
}));
jest.mock('../src/services/commande.service', () => ({
  elargirCommandesEnAttente: jest.fn().mockResolvedValue({ elargies: 0 }),
  conclureCommandesExpirees: jest.fn().mockResolvedValue({ conclues: 0 }),
  expirerPropositionsPartielles: jest.fn().mockResolvedValue({ expirees: 0 }),
}));
jest.mock('../src/services/course.service', () => ({
  elargirCoursesEnAttente: jest.fn().mockResolvedValue({ elargies: 0 }),
  conclureCoursesExpirees: jest.fn().mockResolvedValue({ conclues: 0 }),
}));
jest.mock('../src/services/parametres.service', () => ({
  getValeursParametres: jest.fn().mockResolvedValue({
    zones: {
      delaiElargissementCommandeMinutes: 7, delaiElargissementCourseMinutes: 13,
      delaiFinalCommandeMinutes: 45, delaiFinalCourseMinutes: 90,
    },
  }),
}));
jest.mock('../src/services/relance-envois.service', () => ({
  relancerEnvois: jest.fn().mockResolvedValue({ partis: 0, echecs: 0 }),
  purgerEnvois: jest.fn().mockResolvedValue({ supprimes: 0 }),
}));
jest.mock('../src/services/rapprochement.service', () => ({
  rapprocherJoursManquants: jest.fn().mockResolvedValue(0),
}));
jest.mock('../src/services/teleconsultation-accueil.service', () => ({
  envoyerRappelsTeleconsultation: jest.fn().mockResolvedValue({ veille: 0, uneHeure: 0 }),
}));
jest.mock('../src/services/alertes-surveillance.service', () => ({
  verifierSurveillance: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/services/notifications-structure.service', () => ({
  envoyerResumesStock: jest.fn().mockResolvedValue({ examinees: 0, envoyes: 0 }),
}));
jest.mock('../src/services/gardes-pharmacie.service', () => ({
  envoyerRappelsGarde: jest.fn().mockResolvedValue({ examinees: 0, envoyes: 0 }),
}));
jest.mock('../src/services/vente.service', () => ({
  expirerVentesEnAttente: jest.fn().mockResolvedValue({ payees: 0, annulees: 0, reportees: 0 }),
}));
jest.mock('../src/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { startBackgroundJobs } from '../src/services/job.service';
import { conclureCommandesExpirees, elargirCommandesEnAttente } from '../src/services/commande.service';
import { conclureCoursesExpirees, elargirCoursesEnAttente } from '../src/services/course.service';
import { purgerEnvois, relancerEnvois } from '../src/services/relance-envois.service';

describe('startBackgroundJobs', () => {
  it('unrefs all recurring timers so they do not keep Jest alive', async () => {
    const timers = Array.from({ length: 13 }, () => ({
      unref: jest.fn(),
    } as unknown as NodeJS.Timeout));
    let nextTimer = 0;
    const setIntervalSpy = jest.spyOn(global, 'setInterval')
      .mockImplementation(() => timers[nextTimer++]!);

    const previousEnableJobs = process.env.ENABLE_JOBS;
    const previousRedisUrl = process.env.REDIS_URL;
    process.env.ENABLE_JOBS = 'true';
    delete process.env.REDIS_URL;

    try {
      startBackgroundJobs();

      // Neuf depuis le 2026-11-29 : le rapprochement quotidien des paiements.
      // Dix depuis le lot T2 : les rappels des consultations en ligne.
      // Onze depuis S7a : les alertes de surveillance par e-mail.
      // Douze depuis A1 : les ventes mobiles non payees rendent leurs boites.
      // Onze depuis A4 : plus de repli par SMS (aucun SMS ne part, tout passe par e-mail).
      // Douze depuis le lot B des parametres : le resume du stock du matin.
      // Treize depuis A2 : le rappel de la veille d'une garde de pharmacie.
      expect(setIntervalSpy).toHaveBeenCalledTimes(13);
      for (const timer of timers) expect(timer.unref).toHaveBeenCalledTimes(1);

      // M5 : l'elargissement tourne des le demarrage, avec les delais
      // administres - pas une constante du code.
      await new Promise((r) => setImmediate(r));
      expect(elargirCommandesEnAttente).toHaveBeenCalledWith(7);
      expect(elargirCoursesEnAttente).toHaveBeenCalledWith(13);
      // R1 : le delai final, administre lui aussi.
      expect(conclureCommandesExpirees).toHaveBeenCalledWith(45);
      expect(conclureCoursesExpirees).toHaveBeenCalledWith(90);
      // P9 : la relance des envois et la purge du registre tournent aussi.
      expect(relancerEnvois).toHaveBeenCalled();
      expect(purgerEnvois).toHaveBeenCalled();
      // Lot T2 : les rappels de teleconsultation tournent toutes les 5 minutes.
      expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 5 * 60 * 1000);
    } finally {
      if (previousEnableJobs === undefined) delete process.env.ENABLE_JOBS;
      else process.env.ENABLE_JOBS = previousEnableJobs;
      if (previousRedisUrl === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = previousRedisUrl;
      setIntervalSpy.mockRestore();
    }
  });
});
