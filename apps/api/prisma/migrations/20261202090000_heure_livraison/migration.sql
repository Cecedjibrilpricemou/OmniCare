-- L'heure de livraison choisie par le patient (EF-10-09, 2026-12-02).
--
-- Le patient choisit une heure precise (8 h 45, 10 h 00...), par quart
-- d'heure. Nulle pour un retrait et pour les livraisons choisies avant.

ALTER TABLE "commandes" ADD COLUMN "livraisonSouhaiteeA" TIMESTAMP(3);
