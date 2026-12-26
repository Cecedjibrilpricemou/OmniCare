-- PH1 (2026-12-26) : un stock juste. Sortie sans vente, quarantaine d'un lot, rappel de lot.

ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'RAPPEL_LOT';

CREATE TYPE "CategorieSortieStock" AS ENUM ('PERTE', 'CASSE', 'PERIME', 'USAGE_INTERNE', 'DON');

ALTER TABLE "mouvements_stock" ADD COLUMN "categorieSortie" "CategorieSortieStock";
-- Une sortie declaree est une sortie, avec une quantite negative.
ALTER TABLE "mouvements_stock" ADD CONSTRAINT "mouvements_stock_categorie_sortie_check"
    CHECK ("categorieSortie" IS NULL OR ("type" = 'SORTIE' AND "quantite" < 0));

ALTER TABLE "lots_stock" ADD COLUMN "quarantaineDepuis" TIMESTAMP(3);
ALTER TABLE "lots_stock" ADD COLUMN "motifQuarantaine" TEXT;
ALTER TABLE "lots_stock" ADD COLUMN "idQuarantainePar" TEXT;
-- En quarantaine : la date, le motif et l'auteur vont ensemble.
ALTER TABLE "lots_stock" ADD CONSTRAINT "lots_stock_quarantaine_check" CHECK (
    ("quarantaineDepuis" IS NULL AND "motifQuarantaine" IS NULL AND "idQuarantainePar" IS NULL)
    OR ("quarantaineDepuis" IS NOT NULL AND "motifQuarantaine" IS NOT NULL AND "idQuarantainePar" IS NOT NULL)
);
ALTER TABLE "lots_stock" ADD CONSTRAINT "lots_stock_idQuarantainePar_fkey" FOREIGN KEY ("idQuarantainePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rappels_lot" (
    "id" TEXT NOT NULL,
    "idLot" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "nombreVentes" INTEGER NOT NULL,
    "nombrePatients" INTEGER NOT NULL,
    "idPar" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rappels_lot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rappels_lot_idLot_key" ON "rappels_lot"("idLot");
CREATE INDEX "rappels_lot_idStructure_creeLe_idx" ON "rappels_lot"("idStructure", "creeLe" DESC);
ALTER TABLE "rappels_lot" ADD CONSTRAINT "rappels_lot_idLot_fkey" FOREIGN KEY ("idLot") REFERENCES "lots_stock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rappels_lot" ADD CONSTRAINT "rappels_lot_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rappels_lot" ADD CONSTRAINT "rappels_lot_idPar_fkey" FOREIGN KEY ("idPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
