-- Les rayons de l'officine, et le rangement de chaque produit en stock :
-- son rayon, son emplacement exact, et s'il se conserve au froid.
-- AlterTable
ALTER TABLE "stocks" ADD COLUMN     "conserverAuFroid" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emplacement" TEXT,
ADD COLUMN     "idRayon" TEXT;

-- CreateTable
CREATE TABLE "rayons_officine" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "categorie" "CategorieProduit" NOT NULL,
    "ordre" INTEGER NOT NULL DEFAULT 0,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idStructure" TEXT NOT NULL,

    CONSTRAINT "rayons_officine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rayons_officine_idStructure_idx" ON "rayons_officine"("idStructure");

-- CreateIndex
CREATE UNIQUE INDEX "rayons_officine_idStructure_categorie_nom_key" ON "rayons_officine"("idStructure", "categorie", "nom");

-- CreateIndex
CREATE INDEX "stocks_idRayon_idx" ON "stocks"("idRayon");

-- AddForeignKey
ALTER TABLE "stocks" ADD CONSTRAINT "stocks_idRayon_fkey" FOREIGN KEY ("idRayon") REFERENCES "rayons_officine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rayons_officine" ADD CONSTRAINT "rayons_officine_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

