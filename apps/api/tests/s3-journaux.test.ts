// S3 (2026-12-07) : rien de personnel ni de medical dans les journaux, ni chez
// Sentry. Une erreur de la base recopie la requete et ses valeurs - le nom
// d'un patient, son diagnostic - : seule sa cause doit sortir.
import { Writable } from 'node:stream';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import winston from 'winston';
import type { Request } from 'express';
import type { Event } from '@sentry/node';

import { logger } from '../src/config/logger';
import { nettoyerEvenement } from '../src/config/sentry';
import { adresseDuJournal } from '../src/middlewares/error.middleware';
import { masquerAdresse, masquerNumero, pileSansDonnees } from '../src/utils/erreur-journal';

const REQUETE_AVEC_PATIENT = [
  'Invalid `prisma.consultation.create()` invocation:',
  '{',
  '  data: { motifPrincipal: "Diabete", patient: { nom: "Diallo", prenom: "Awa" } }',
  '}',
  'Argument `idStructure` is missing.',
].join('\n');
const DONNEES = /Diallo|Awa|Diabete|awa\.diallo|620123456/;

function journal(ecrire: () => void): Record<string, unknown>[] {
  const lignes: string[] = [];
  const flux = new Writable({ write(morceau, _enc, fin) { lignes.push(String(morceau)); fin(); } });
  // Le meme format que la production : le transport ajoute seulement la sortie JSON.
  const transport = new winston.transports.Stream({ stream: flux, format: winston.format.json() });
  logger.add(transport);
  try { ecrire(); } finally { logger.remove(transport); }
  return lignes.join('').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
}

describe('le journal ne garde rien de personnel', () => {
  it('un message d erreur passe en texte : sa cause, sans la requete', () => {
    const [l] = journal(() => logger.error('[JOB] echec', { erreur: REQUETE_AVEC_PATIENT }));
    expect(l!['erreur']).toBe('Argument `idStructure` is missing.');
    expect(JSON.stringify(l)).not.toMatch(DONNEES);
  });

  it('une pile : la cause et les cadres, sans le message entier', () => {
    const pile = `PrismaClientValidationError: ${REQUETE_AVEC_PATIENT}\n    at creer (consultation.service.ts:42:7)\n    at async main (index.ts:1:1)`;
    const [l] = journal(() => logger.error('Erreur non geree', { stack: pile }));
    expect(l!['stack']).toBe('Argument `idStructure` is missing.\nat creer (consultation.service.ts:42:7)\nat async main (index.ts:1:1)');
    expect(JSON.stringify(l)).not.toMatch(DONNEES);
  });

  it('une erreur passee telle quelle, ou en message : sa cause seulement', () => {
    const lignes = journal(() => {
      logger.error('panne', { error: new Error(REQUETE_AVEC_PATIENT) });
      logger.error(new Error(REQUETE_AVEC_PATIENT));
    });
    for (const l of lignes) expect(JSON.stringify(l)).not.toMatch(DONNEES);
  });

  it('une adresse ou un numero : de quoi les reconnaitre, pas les recopier', () => {
    const [l] = journal(() => logger.warn('[SMS] envoi echoue', { email: 'awa.diallo@gmail.com', destinataire: 'awa.diallo@gmail.com', telephone: '+224620123456' }));
    expect(l).toMatchObject({ email: 'a•••@gmail.com', destinataire: 'a•••@gmail.com', telephone: '•••56' });
    expect(JSON.stringify(l)).not.toMatch(DONNEES);
  });

  it('un journal ordinaire passe sans changement', () => {
    const [l] = journal(() => logger.info('[HOSPITALISATION] installee', { idSejour: 's-1', lit: 'A-12' }));
    expect(l).toMatchObject({ message: '[HOSPITALISATION] installee', idSejour: 's-1', lit: 'A-12' });
  });

  it('les masques', () => {
    expect(masquerAdresse('x@y.org')).toBe('x•••@y.org');
    expect(masquerAdresse('pas une adresse')).toBe('•••');
    expect(masquerNumero('12')).toBe('••');
    expect(pileSansDonnees('TypeError: x is undefined\n    at f (a.ts:1:1)')).toBe('TypeError: x is undefined\nat f (a.ts:1:1)');
  });
});

describe('l adresse d une requete en erreur', () => {
  const req = (r: Partial<Request> & { route?: { path: string } }) => r as unknown as Request;

  it('le modele de la route, pas ses valeurs', () => {
    expect(adresseDuJournal(req({ baseUrl: '/api/v1/patients', route: { path: '/qr/:qrCode' }, originalUrl: '/api/v1/patients/qr/QR-AWA-0001' })))
      .toBe('/api/v1/patients/qr/:qrCode');
  });

  it('sans route reconnue : l adresse sans ses parametres', () => {
    expect(adresseDuJournal(req({ originalUrl: '/api/v1/recherche?q=Diallo&telephone=620123456' }))).toBe('/api/v1/recherche');
  });
});

describe('ce qui part chez Sentry', () => {
  it('ni corps, ni cookies, ni en-tetes, ni parametres ; la cause de l erreur seulement', () => {
    const e = nettoyerEvenement({
      message: REQUETE_AVEC_PATIENT,
      exception: { values: [{ type: 'PrismaClientValidationError', value: REQUETE_AVEC_PATIENT }] },
      request: {
        method: 'POST', url: 'https://api.exemple.org/api/v1/recherche?q=Diallo',
        data: { nom: 'Diallo' }, cookies: { bb_access: 'jeton' }, headers: { authorization: 'Bearer jeton', cookie: 'bb_access=jeton' },
        query_string: 'q=Diallo',
      },
      extra: { url: '/api/v1/recherche?q=Diallo' },
      user: { id: 'u-1', email: 'awa.diallo@gmail.com', ip_address: '41.79.1.1' },
      breadcrumbs: [{ category: 'http', data: { url: 'https://api.exemple.org/x?telephone=620123456' } }, { message: REQUETE_AVEC_PATIENT }],
    } as Event);
    expect(e.request).toEqual({ method: 'POST', url: 'https://api.exemple.org/api/v1/recherche' });
    expect(e.exception!.values![0]!.value).toBe('Argument `idStructure` is missing.');
    expect(e.user).toEqual({ id: 'u-1' });
    expect(JSON.stringify(e)).not.toMatch(DONNEES);
    expect(JSON.stringify(e)).not.toContain('jeton');
    expect(JSON.stringify(e)).not.toContain('41.79.1.1');
  });

  it('Sentry est branche sur ce nettoyage, sans donnees personnelles', () => {
    const source = readFileSync(join(__dirname, '../src/config/sentry.ts'), 'utf8');
    expect(source).toMatch(/sendDefaultPii: false/);
    expect(source).toMatch(/beforeSend: \(evenement\) => nettoyerEvenement\(evenement\)/);
    expect(source).toMatch(/beforeSendTransaction: \(evenement\) => nettoyerEvenement\(evenement\)/);
  });
});

describe('le code ne journalise pas de secret ni de saisie brute', () => {
  function fichiersTs(dossier: string): string[] {
    return readdirSync(dossier).flatMap((nom) => {
      const plein = join(dossier, nom);
      if (statSync(plein).isDirectory()) return nom === 'generated' ? [] : fichiersTs(plein);
      return nom.endsWith('.ts') ? [plein] : [];
    });
  }

  it('aucun appel au journal ne recoit un corps de requete, un mot de passe ou un jeton', () => {
    const API = join(__dirname, '..');
    const interdit = /\b(req\.body|req\.query|req\.headers|motDePasse|password|refreshToken|accessToken|jeton)\b/;
    const trouves: string[] = [];
    for (const f of fichiersTs(join(API, 'src'))) {
      const texte = readFileSync(f, 'utf8');
      for (const m of texte.matchAll(/logger\.(?:info|warn|error|debug)\(([\s\S]*?)\);/g)) {
        if (interdit.test(m[1]!)) trouves.push(`${relative(API, f).replace(/\\/g, '/')} : ${m[1]!.slice(0, 80).replace(/\s+/g, ' ')}`);
      }
    }
    expect(trouves).toEqual([]);
  });
});
