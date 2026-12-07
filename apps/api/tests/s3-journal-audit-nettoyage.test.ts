// S3 (decision du 2026-12-07) : la migration qui a masque le texte medical des
// anciennes lignes du journal d'audit doit masquer **les memes cles** que le
// code a l'ecriture. Une cle oubliee laisserait du texte en clair dans les
// lignes d'avant ; une cle en trop effacerait une information que le code,
// lui, garde.
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

import { SENSITIVE_KEYS } from '../src/services/audit.service';

const SQL = readFileSync(
  join(__dirname, '..', 'prisma', 'migrations', '20261222100000_journal_audit_sans_texte_medical', 'migration.sql'),
  'utf8',
);

function clesDeLaMigration(): string[] {
  const tableau = /SELECT ARRAY\[([\s\S]*?)\]::TEXT\[\] AS cles/.exec(SQL)?.[1] ?? '';
  const sansCommentaires = tableau.replace(/--[^\n]*/g, '');
  return [...sansCommentaires.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

describe('S3 : nettoyage des anciennes lignes du journal d audit', () => {
  it('masque exactement les cles que le code masque a l ecriture', () => {
    const migration = clesDeLaMigration();
    expect(new Set(migration).size).toBe(migration.length);
    expect([...migration].sort()).toEqual([...SENSITIVE_KEYS].sort());
  });

  it('ne touche que les lignes du middleware, et remet la regle d ajout seul', () => {
    expect(SQL).toContain(`WHERE j."metadonnees" ? 'requestId'`);
    expect(SQL).toContain(`AND j."metadonnees" ? 'originalUrl'`);
    const coupe = SQL.indexOf('DISABLE TRIGGER "trg_journal_audit_immutable"');
    const remet = SQL.indexOf('ENABLE TRIGGER "trg_journal_audit_immutable"');
    const miseAJour = SQL.indexOf('UPDATE "journal_audit"');
    expect(coupe).toBeGreaterThan(0);
    expect(miseAJour).toBeGreaterThan(coupe);
    expect(remet).toBeGreaterThan(miseAJour);
  });

  it('ne supprime aucune ligne et ne laisse pas sa fonction derriere elle', () => {
    expect(SQL).not.toMatch(/\bDELETE\b|\bTRUNCATE\b/i);
    expect(SQL).toMatch(/DROP FUNCTION s3_masquer_cles\(JSONB, TEXT\[\]\);\s*$/);
  });
});
