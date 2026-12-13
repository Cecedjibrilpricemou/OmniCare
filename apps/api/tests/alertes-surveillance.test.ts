/**
 * S7a : les alertes de surveillance par e-mail (2026-12-13).
 *
 * Ce que ce fichier tient :
 *   - chaque alerte part au-dela de son seuil : connexions echouees, refus
 *     d'acces (403), erreurs du serveur, export massif, sauvegardes ;
 *   - pas d'avalanche : une alerte quand le probleme commence, un rappel au
 *     plus par heure (par jour pour les sauvegardes), un « retour a la
 *     normale » quand il cesse ;
 *   - les destinataires : les super administrateurs actifs, plus
 *     ALERTES_EMAILS ;
 *   - aucun nom, aucune adresse IP, aucun identifiant de compte dans un
 *     e-mail ;
 *   - l'etat des sauvegardes est lu dans le dossier partage, et le compte
 *     rendu mensuel ne part qu'une fois ;
 *   - le middleware compte les 403, les 5xx et les exports, pas les 401 ;
 *   - l'alerte d'essai, une par minute au plus.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

jest.mock('../src/config/env', () => ({
  env: {
    ALERTES_EMAILS: 'astreinte@exemple.gn, pas-une-adresse',
    ALERTE_SEUIL_CONNEXIONS_ECHOUEES: 30,
    ALERTE_SEUIL_REFUS: 50,
    ALERTE_SEUIL_ERREURS: 20,
    ALERTE_SEUIL_EXPORTS: 5,
    ETAT_SAUVEGARDE_DIR: '/dossier/qui/n/existe/pas',
    FRONTEND_URL: 'https://exemple.gn',
    ADMIN_URL: '',
  },
}));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/config/redis', () => ({ getRedis: () => undefined }));
jest.mock('../src/config/prisma', () => ({
  prisma: {
    evenementConnexion: { count: jest.fn() },
    utilisateur: { findMany: jest.fn() },
    alerteSurveillance: { findFirst: jest.fn(), create: jest.fn() },
  },
}));
jest.mock('../src/services/anomalie.service', () => ({ detecter: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerAlerteSurveillance: jest.fn().mockResolvedValue(undefined) }));

import { ValidationError } from '../src/utils/app-error';
import {
  compteRenduEssai, constatsSauvegardes, envoyerAlerteEssai, lireEtat, verifierSurveillance,
} from '../src/services/alertes-surveillance.service';
import { compter, compterExport, totalDepuis, viderCompteursMemoire, exportsParCompte } from '../src/services/surveillance-compteurs.service';
import { surveillerReponses } from '../src/middlewares/surveillance.middleware';
import { envoyerAlerteSurveillance } from '../src/services/email.service';
import { detecter } from '../src/services/anomalie.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const MAINTENANT = new Date('2026-12-13T10:00:00Z');
const T = MAINTENANT.getTime();

/** Les e-mails partis : [destinataire, sujet, lignes]. */
const envois = () => (envoyerAlerteSurveillance as M).mock.calls.map(([d]) => d as { destinataire: string; sujet: string; lignes: string[] });
const sujets = () => [...new Set(envois().map((e) => e.sujet))];

beforeEach(() => {
  jest.clearAllMocks();
  viderCompteursMemoire();
  prisma.evenementConnexion.count.mockResolvedValue(0);
  prisma.utilisateur.findMany.mockImplementation(async (q: { where: { role?: string } }) => (
    q.where.role === 'SUPER_ADMIN' ? [{ email: 'Admin@Exemple.gn' }] : [{ role: 'MEDECIN' }, { role: 'MEDECIN' }]
  ));
  prisma.alerteSurveillance.findFirst.mockResolvedValue(null);
  prisma.alerteSurveillance.create.mockResolvedValue({});
  (detecter as M).mockResolvedValue({ anomalies: [] });
});

describe('chaque alerte, au-dela de son seuil', () => {
  it('rien ne part quand tout est calme', async () => {
    await verifierSurveillance(MAINTENANT);
    expect(envoyerAlerteSurveillance).not.toHaveBeenCalled();
    expect(prisma.alerteSurveillance.create).not.toHaveBeenCalled();
  });

  it('les connexions echouees des 15 dernieres minutes, sur toute la plateforme', async () => {
    prisma.evenementConnexion.count.mockResolvedValue(31);
    await verifierSurveillance(MAINTENANT);
    expect(prisma.evenementConnexion.count).toHaveBeenCalledWith({
      where: { type: { in: ['ECHEC_AUTHENTIFICATION', 'ECHEC_CODE'] }, creeLe: { gte: new Date(T - 15 * 60_000) } },
    });
    expect(sujets()).toEqual(['[Alerte] Connexions échouées']);
    expect(prisma.alerteSurveillance.create.mock.calls[0][0].data).toMatchObject({ type: 'CONNEXIONS_ECHOUEES', etat: 'ALERTE', mesure: 31, seuil: 30 });
  });

  it('30 tout juste : pas encore (« plus de 30 »)', async () => {
    prisma.evenementConnexion.count.mockResolvedValue(30);
    await verifierSurveillance(MAINTENANT);
    expect(envoyerAlerteSurveillance).not.toHaveBeenCalled();
  });

  it('les refus d acces et les erreurs du serveur, comptes minute par minute', async () => {
    for (let i = 0; i < 51; i++) compter('REFUS', T - 5 * 60_000);
    for (let i = 0; i < 21; i++) compter('ERREUR', T);
    // Hors de la fenetre de 15 minutes : ne compte plus.
    for (let i = 0; i < 100; i++) compter('ERREUR', T - 20 * 60_000);
    await verifierSurveillance(MAINTENANT);
    expect(sujets().sort()).toEqual(["[Alerte] Erreurs du serveur", "[Alerte] Refus d'accès"]);
  });

  it('un compte en alerte dans le detecteur suffit pour les refus ; son role, jamais son nom', async () => {
    (detecter as M).mockResolvedValue({ anomalies: [
      { type: 'REFUS_REPETES', gravite: 'ALERTE', idUtilisateur: 'u-secret-1', acteur: 'Mamadou Diallo', role: 'PHARMACIEN' },
      { type: 'REFUS_REPETES', gravite: 'SIGNAL', idUtilisateur: 'u-2', acteur: 'Awa Bah', role: 'MEDECIN' },
    ] });
    await verifierSurveillance(MAINTENANT);
    const [e] = envois();
    expect(e!.sujet).toBe("[Alerte] Refus d'accès");
    expect(e!.lignes.join(' ')).toContain('1 compte(s) avec des refus répétés en une heure (rôles : PHARMACIEN)');
  });

  it('export massif : plus de 5 exports d un compte en une heure, ou trop de dossiers ouverts', async () => {
    for (let i = 0; i < 6; i++) compterExport('u-exporte', T - 30 * 60_000);
    for (let i = 0; i < 5; i++) compterExport('u-normal', T);
    await verifierSurveillance(MAINTENANT);
    expect(sujets()).toEqual(['[Alerte] Export massif']);
    expect(prisma.utilisateur.findMany).toHaveBeenCalledWith({ where: { id: { in: ['u-exporte'] } }, select: { role: true } });
    expect(envois()[0]!.lignes[0]).toBe('1 compte(s) avec plus de 5 exports en une heure (rôles : MEDECIN).');
  });
});

describe('pas d avalanche', () => {
  beforeEach(() => prisma.evenementConnexion.count.mockResolvedValue(40));
  /** La derniere alerte des connexions echouees ; aucune pour les autres types. */
  const derniere = (etat: string, ilYaMinutes: number) => prisma.alerteSurveillance.findFirst.mockImplementation(async (q: { where: { type: string } }) => (
    q.where.type === 'CONNEXIONS_ECHOUEES' ? { etat, creeLe: new Date(T - ilYaMinutes * 60_000) } : null
  ));

  it('le probleme continue : pas de nouvel e-mail avant une heure', async () => {
    derniere('ALERTE', 59);
    await verifierSurveillance(MAINTENANT);
    expect(envoyerAlerteSurveillance).not.toHaveBeenCalled();
  });

  it('apres une heure, un rappel', async () => {
    derniere('ALERTE', 60);
    await verifierSurveillance(MAINTENANT);
    expect(sujets()).toEqual(['[Alerte, toujours en cours] Connexions échouées']);
  });

  it('le probleme cesse : « retour a la normale », une fois', async () => {
    prisma.evenementConnexion.count.mockResolvedValue(2);
    derniere('RAPPEL', 10);
    await verifierSurveillance(MAINTENANT);
    expect(sujets()).toEqual(['[Rétabli] Connexions échouées']);

    jest.clearAllMocks();
    derniere('RETOUR_NORMALE', 5);
    await verifierSurveillance(MAINTENANT);
    expect(envoyerAlerteSurveillance).not.toHaveBeenCalled();
  });
});

describe('les destinataires et le contenu', () => {
  it('les super administrateurs actifs et ALERTES_EMAILS, chacun une fois ; les adresses invalides ecartees', async () => {
    prisma.evenementConnexion.count.mockResolvedValue(40);
    await verifierSurveillance(MAINTENANT);
    expect(prisma.utilisateur.findMany).toHaveBeenCalledWith({
      where: { role: 'SUPER_ADMIN', estActif: true, supprimeLe: null, email: { not: null } }, select: { email: true },
    });
    expect(envois().map((e) => e.destinataire).sort()).toEqual(['admin@exemple.gn', 'astreinte@exemple.gn']);
    expect(prisma.alerteSurveillance.create.mock.calls[0][0].data.nombreDestinataires).toBe(2);
  });

  it('aucun nom, aucune adresse IP, aucun identifiant de compte', async () => {
    prisma.evenementConnexion.count.mockResolvedValue(40);
    for (let i = 0; i < 60; i++) compter('REFUS', T);
    for (let i = 0; i < 9; i++) compterExport('u-secret-1', T);
    (detecter as M).mockResolvedValue({ anomalies: [
      { type: 'REFUS_REPETES', gravite: 'ALERTE', idUtilisateur: 'u-secret-1', acteur: 'Mamadou Diallo', role: 'PHARMACIEN', ip: '197.149.1.2' },
      { type: 'VOLUME_DOSSIERS', gravite: 'ALERTE', idUtilisateur: 'u-secret-2', acteur: 'Awa Bah', role: 'MEDECIN' },
    ] });
    await verifierSurveillance(MAINTENANT);
    const texte = JSON.stringify([envois(), prisma.alerteSurveillance.create.mock.calls]);
    expect(envois().length).toBeGreaterThan(0);
    expect(texte).not.toMatch(/Mamadou|Diallo|Awa|Bah\b|u-secret|197\.149/);
  });
});

describe('les sauvegardes', () => {
  let dossier: string;
  beforeEach(() => { dossier = mkdtempSync(join(tmpdir(), 'etat-')); });
  afterEach(() => rmSync(dossier, { recursive: true, force: true }));
  const ecrire = (nom: string, contenu: string) => writeFileSync(join(dossier, nom), contenu);

  it('lit les fichiers d etat', () => {
    expect(lireEtat('ECHEC 20261213T020000Z copie de la base\n')).toEqual({
      statut: 'ECHEC', date: new Date('2026-12-13T02:00:00Z'), reste: 'copie de la base',
    });
  });

  it('sans dossier partage : rien a verifier', () => {
    expect(constatsSauvegardes(MAINTENANT, join(dossier, 'absent'))).toEqual([]);
  });

  it('tout va bien : aucune alerte', () => {
    ecrire('DERNIERE_SAUVEGARDE', 'OK 20261213T020000Z 16K 3-fichiers\n');
    ecrire('DERNIERE_COPIE_DISTANTE', 'OK 20261213T020100Z omnicare_x.tar.enc\n');
    ecrire('DERNIER_ESSAI_RESTAURATION', 'OK 20261201T040000Z omnicare_x.tar.enc locale\n');
    expect(constatsSauvegardes(MAINTENANT, dossier).filter((c) => c.actif)).toEqual([]);
  });

  it('une sauvegarde ratee, trop vieille, une copie ou un essai rates', () => {
    ecrire('DERNIERE_SAUVEGARDE', 'ECHEC 20261213T020000Z copie de la base\n');
    ecrire('DERNIERE_COPIE_DISTANTE', 'ECHEC 20261213T020100Z envoi de l\'archive\n');
    ecrire('DERNIER_ESSAI_RESTAURATION', 'ECHEC 20261201T040000Z dechiffrement\n');
    const actifs = constatsSauvegardes(MAINTENANT, dossier).filter((c) => c.actif);
    expect(actifs.map((c) => c.type)).toEqual(['SAUVEGARDE', 'COPIE_DISTANTE', 'ESSAI_RESTAURATION']);
    expect(actifs[0]!.lignes[0]).toContain("à l'étape : copie de la base");

    ecrire('DERNIERE_SAUVEGARDE', 'OK 20261212T020000Z 16K 3-fichiers\n');
    expect(constatsSauvegardes(MAINTENANT, dossier).find((c) => c.type === 'SAUVEGARDE')!.actif).toBe(true);
    ecrire('DERNIER_ESSAI_RESTAURATION', 'OK 20261101T040000Z omnicare_x.tar.enc locale\n');
    expect(constatsSauvegardes(MAINTENANT, dossier).find((c) => c.type === 'ESSAI_RESTAURATION')!.actif).toBe(true);
  });

  it('aucun etat recu : une alerte, mais pas dans les 3 premieres heures', () => {
    expect(constatsSauvegardes(MAINTENANT, dossier, 600)).toEqual([]);
    expect(constatsSauvegardes(MAINTENANT, dossier, 4 * 3600)[0]).toMatchObject({ type: 'SAUVEGARDE', actif: true });
  });

  it('copie non configuree, aucun essai encore : rien a reprocher', () => {
    ecrire('DERNIERE_SAUVEGARDE', 'OK 20261213T020000Z 16K 3-fichiers\n');
    ecrire('DERNIERE_COPIE_DISTANTE', 'INACTIVE 20261213T020100Z -\n');
    expect(constatsSauvegardes(MAINTENANT, dossier).filter((c) => c.actif)).toEqual([]);
  });

  it('le compte rendu d un essai reussi : seulement s il correspond a l essai', () => {
    ecrire('DERNIER_ESSAI_RESTAURATION', 'OK 20261201T040000Z omnicare_x.tar.enc locale\n');
    ecrire('DERNIER_ESSAI_COMPTE_RENDU.txt', 'Essai de restauration du 20261101T040000Z\nRESULTAT : OK\n');
    expect(compteRenduEssai(dossier)).toBeNull();
    ecrire('DERNIER_ESSAI_COMPTE_RENDU.txt', 'Essai de restauration du 20261201T040000Z\nTables : 87\n\nRESULTAT : OK\n');
    expect(compteRenduEssai(dossier)).toEqual({
      cle: '20261201T040000Z', lignes: ['Essai de restauration du 20261201T040000Z', 'Tables : 87', 'RESULTAT : OK'],
    });
  });
});

describe('le middleware compte les 403, les 5xx et les exports', () => {
  function reponse(statut: number, url: string, user?: { userId: string }) {
    let fin: () => void = () => undefined;
    const res = { statusCode: statut, on: (_e: string, f: () => void) => { fin = f; } };
    const next = jest.fn();
    surveillerReponses({ originalUrl: url, user } as never, res as never, next);
    expect(next).toHaveBeenCalled();
    fin();
  }

  it('403 et 5xx comptes ; 401 et 404 non', async () => {
    reponse(403, '/api/v1/patients/x');
    reponse(500, '/api/v1/consultations');
    reponse(503, '/api/v1/consultations');
    reponse(401, '/api/v1/patients/me');
    reponse(404, '/api/v1/patients/y');
    expect(await totalDepuis('REFUS', 15)).toBe(1);
    expect(await totalDepuis('ERREUR', 15)).toBe(2);
  });

  it('un export reussi compte pour son compte ; un export refuse, ou sans compte, non', async () => {
    reponse(200, '/api/v1/journal/export?du=2026-12-01', { userId: 'u-1' });
    reponse(200, '/api/v1/patients/me/export', { userId: 'u-1' });
    reponse(200, '/api/v1/fhir/$export', { userId: 'u-2' });
    reponse(403, '/api/v1/journal/export', { userId: 'u-3' });
    reponse(200, '/api/v1/journal/export');
    reponse(200, '/api/v1/exportateurs/liste', { userId: 'u-4' });
    expect(Object.fromEntries(await exportsParCompte(60))).toEqual({ 'u-1': 2, 'u-2': 1 });
  });
});

describe('l alerte d essai', () => {
  it('part a tous les destinataires et le dit', async () => {
    expect(await envoyerAlerteEssai(MAINTENANT)).toEqual({ nombreDestinataires: 2 });
    expect(sujets()).toEqual(["[Essai] Alerte d'essai"]);
    expect(prisma.alerteSurveillance.create.mock.calls[0][0].data).toMatchObject({ type: 'ESSAI', etat: 'ESSAI' });
  });

  it('une par minute au plus', async () => {
    prisma.alerteSurveillance.findFirst.mockResolvedValue({ id: 'a-1' });
    await expect(envoyerAlerteEssai(MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    expect(envoyerAlerteSurveillance).not.toHaveBeenCalled();
  });
});
