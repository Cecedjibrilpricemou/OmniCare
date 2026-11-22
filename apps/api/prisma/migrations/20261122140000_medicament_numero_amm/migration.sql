-- AlterTable
ALTER TABLE "medicaments" ADD COLUMN     "numeroAmm" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "medicaments_numeroAmm_key" ON "medicaments"("numeroAmm");

