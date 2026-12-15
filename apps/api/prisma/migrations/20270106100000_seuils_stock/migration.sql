-- 2026-12-15 (lot B des parametres) : les seuils du stock d'une pharmacie,
-- fixes par son titulaire. Une table vide : chaque officine garde 10 et le
-- delai de la plateforme tant que son titulaire ne change rien.

-- CreateTable
CREATE TABLE "seuils_stock" (
    "idStructure" TEXT NOT NULL,
    "seuilAlerteDefaut" INTEGER NOT NULL DEFAULT 10,
    "delaiPeremptionJours" INTEGER NOT NULL DEFAULT 90,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "idModifiePar" TEXT,

    CONSTRAINT "seuils_stock_pkey" PRIMARY KEY ("idStructure")
);

-- AddForeignKey
ALTER TABLE "seuils_stock" ADD CONSTRAINT "seuils_stock_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;
