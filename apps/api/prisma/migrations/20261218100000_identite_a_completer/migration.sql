-- 2026-12-06 : l'inscription en ligne inventait la date de naissance
-- (01/01/2000), le sexe (M) et la prefecture (Conakry) du patient. Ces
-- comptes sont marques « a completer » : le patient saisit lui-meme sa date
-- et son sexe, une fois.

-- AlterTable
ALTER TABLE "patients" ADD COLUMN     "identiteACompleter" BOOLEAN NOT NULL DEFAULT false;

-- Les comptes qui portent encore les trois valeurs inventees, jamais
-- verifies ni corriges. Une vraie personne nee le 01/01/2000 a Conakry qui
-- tomberait dans ce lot n'aurait qu'a confirmer sa date.
UPDATE "patients" p
SET "identiteACompleter" = true
WHERE p."dateNaissance"::date = DATE '2000-01-01'
  AND p."sexe" = 'M'
  AND p."prefecture" = 'Conakry'
  AND p."niveauIdentite" = 'PROVISOIRE'
  AND p."idFusionneDans" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "corrections_identite" c WHERE c."idPatient" = p."id");
