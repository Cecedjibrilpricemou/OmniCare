-- Seconde chance (2026-12-31) : une seance en ligne payee et manquee une
-- premiere fois se refait une fois, sans payer.

-- AlterTable
ALTER TABLE "rendez_vous" ADD COLUMN     "creneauxSecondeChance" JSONB,
ADD COLUMN     "secondeChanceDemandeeLe" TIMESTAMP(3),
ADD COLUMN     "secondeChanceExpireeLe" TIMESTAMP(3),
ADD COLUMN     "secondeChanceJusquA" TIMESTAMP(3),
ADD COLUMN     "secondeChanceUtiliseeLe" TIMESTAMP(3),
ADD COLUMN     "secondeChanceVueLe" TIMESTAMP(3);
