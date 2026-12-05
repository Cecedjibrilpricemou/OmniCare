-- Pharmacies, 2026-12-05 : l'equipe de chaque agent (jour ou nuit ; vide =
-- les deux). Les heures des equipes reutilisent la table equipes_soins.

-- AlterTable
ALTER TABLE "profils_pharmacien" ADD COLUMN     "equipe" "EquipeSoins";
