-- Le stock de la clinique (lot 9a, 2026-12-04) : son prix de vente a l'unite.
ALTER TABLE "stocks" ADD COLUMN "prixVenteGnf" INTEGER;

-- Un prix negatif n a pas de sens ; vide, le prix national s applique.
ALTER TABLE "stocks" ADD CONSTRAINT "stocks_prix_vente" CHECK (COALESCE("prixVenteGnf", 0) >= 0);
