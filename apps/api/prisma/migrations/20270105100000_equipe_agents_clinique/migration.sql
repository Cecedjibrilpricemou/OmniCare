-- 2026-12-15 : l'equipe d'un agent de clinique ou d'hopital (jour ou nuit ;
-- vide = les deux). Une colonne facultative : les comptes existants restent
-- dans les deux equipes.

-- AlterTable
ALTER TABLE "utilisateurs" ADD COLUMN     "equipe" "EquipeSoins";
