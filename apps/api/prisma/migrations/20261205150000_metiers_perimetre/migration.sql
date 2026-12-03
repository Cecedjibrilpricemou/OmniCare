-- Lot M-b (2026-12-05) : le perimetre d'un metier, les services ou il
-- travaille. Vide : toute la structure.

-- AlterTable
ALTER TABLE "metiers_structure" ADD COLUMN     "idServices" TEXT[] DEFAULT ARRAY[]::TEXT[];
