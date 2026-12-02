-- Le suivi du trajet sur la carte (EF-10-10, 2026-12-02).
--
-- La derniere position du livreur, pendant la livraison seulement. Aucun
-- historique : effacee quand la course quitte EN_COURS.

ALTER TABLE "courses" ADD COLUMN "positionLivreurLat" DOUBLE PRECISION,
ADD COLUMN "positionLivreurLng" DOUBLE PRECISION,
ADD COLUMN "positionLivreurLe" TIMESTAMP(3);
