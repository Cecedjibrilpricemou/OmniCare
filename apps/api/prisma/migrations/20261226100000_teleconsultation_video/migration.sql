-- Lot T4 (2026-12-12) : la seance video de la consultation en ligne.
-- Debut, fin et interruption de la seance ; constantes declarees par le
-- patient ; consultation marquee en ligne. Rien n'est enregistre, ni image
-- ni son.

-- CreateEnum
CREATE TYPE "RaisonInterruption" AS ENUM ('VIDEO_REQUISE', 'COUPURE', 'NON_FAITE');

-- AlterEnum
ALTER TYPE "StatutRendezVous" ADD VALUE 'INTERROMPU';

-- AlterTable
ALTER TABLE "consultations" ADD COLUMN     "enLigne" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "constantes_vitales" ADD COLUMN     "declareesParPatient" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "rendez_vous" ADD COLUMN     "interrompueLe" TIMESTAMP(3),
ADD COLUMN     "poidsDeclareKg" DOUBLE PRECISION,
ADD COLUMN     "raisonInterruption" "RaisonInterruption",
ADD COLUMN     "seanceDebutLe" TIMESTAMP(3),
ADD COLUMN     "seanceFinLe" TIMESTAMP(3),
ADD COLUMN     "temperatureDeclaree" DOUBLE PRECISION;

