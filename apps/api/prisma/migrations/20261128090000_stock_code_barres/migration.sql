-- Le code-barres de la boite, lu a la douchette (2026-11-28) : sur la ligne
-- de stock de l'officine, unique dans l'officine.

-- AlterTable
ALTER TABLE "stocks" ADD COLUMN "codeBarres" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "stocks_idStructure_codeBarres_key" ON "stocks"("idStructure", "codeBarres");
