// Une erreur lisible dans le journal (2026-11-24).
//
// Vecu : dans les journaux de Dokploy, « [JOB] elargissement failed » avec pour
// seul detail {"clientVersion":"7.10.1"}. Ce fichier tient que le journal dit
// la cause - base injoignable, colonne absente, contrainte violee - et que la
// requete reproduite par Prisma, qui peut porter des donnees de patient, n'y
// entre pas.
import { Writable } from 'node:stream';
import winston from 'winston';
import { Prisma } from '../src/config/generated/client/client';
import { logger } from '../src/config/logger';
import { erreurLisible, erreursLisibles } from '../src/utils/erreur-journal';

const REQUETE_AVEC_PATIENT = [
  '',
  'Invalid `prisma.patientProfile.findMany()` invocation:',
  '',
  '{',
  '  where: { utilisateur: { nom: "Diallo", prenom: "Awa" } }',
  '}',
  '',
  'The column `stocks.idRayon` does not exist in the current database.',
].join('\n');

describe('une erreur lisible', () => {
  it('base injoignable : le nom, le code, la cause', () => {
    const e = new Prisma.PrismaClientInitializationError("Can't reach database server at `postgres:5432`", '7.10.1', 'P1001');
    expect(erreurLisible(e)).toEqual({
      nom: 'PrismaClientInitializationError',
      message: "Can't reach database server at `postgres:5432`",
      code: 'P1001',
    });
  });

  it('colonne absente : la cause, sans la requete ni ses valeurs', () => {
    const e = new Prisma.PrismaClientKnownRequestError(REQUETE_AVEC_PATIENT, { code: 'P2022', clientVersion: '7.10.1' });
    const lisible = erreurLisible(e) as { message: string; code: string };
    expect(lisible.code).toBe('P2022');
    expect(lisible.message).toBe('The column `stocks.idRayon` does not exist in the current database.');
    expect(JSON.stringify(lisible)).not.toMatch(/Diallo|Awa/);
  });

  it('contrainte violee : les champs en cause', () => {
    const e = new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`email`)', {
      code: 'P2002', clientVersion: '7.10.1', meta: { target: ['email'] },
    });
    expect(erreurLisible(e)).toMatchObject({ code: 'P2002', champs: ['email'] });
  });

  it('une erreur ordinaire garde son nom et son message ; autre chose passe tel quel', () => {
    expect(erreurLisible(new TypeError('x is undefined'))).toEqual({ nom: 'TypeError', message: 'x is undefined' });
    expect(erreurLisible('texte')).toBe('texte');
    expect(erreursLisibles({ a: 1, error: new Error('panne') })).toEqual({ a: 1, error: { nom: 'Error', message: 'panne' } });
  });

  it('un message demesure est borne', () => {
    const lisible = erreurLisible(new Error('x'.repeat(1000))) as { message: string };
    expect(lisible.message.length).toBeLessThanOrEqual(301);
  });
});

describe('le journal de la plateforme', () => {
  it("ecrit la cause d'une erreur passee en metadonnee, en JSON comme en production", () => {
    const lignes: string[] = [];
    const flux = new Writable({ write(morceau, _enc, fin) { lignes.push(String(morceau)); fin(); } });
    const transport = new winston.transports.Stream({ stream: flux, format: winston.format.json() });
    logger.add(transport);
    try {
      const e = new Prisma.PrismaClientInitializationError("Can't reach database server at `postgres:5432`", '7.10.1', 'P1001');
      logger.error('[JOB] elargissement failed', { error: e });
    } finally {
      logger.remove(transport);
    }
    const ligne = JSON.parse(lignes.join(''));
    expect(ligne.message).toBe('[JOB] elargissement failed');
    expect(ligne.error).toEqual({
      nom: 'PrismaClientInitializationError',
      message: "Can't reach database server at `postgres:5432`",
      code: 'P1001',
    });
  });
});
