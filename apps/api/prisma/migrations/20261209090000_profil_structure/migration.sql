-- Profil de la structure, 2026-12-05 : un second telephone et l'adresse
-- electronique de contact, saisis par le responsable de la structure.

-- AlterTable
ALTER TABLE "structures" ADD COLUMN     "email" TEXT,
ADD COLUMN     "telephone2" TEXT;
