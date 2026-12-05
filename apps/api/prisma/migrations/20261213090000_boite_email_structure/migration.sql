-- Boite de la structure par courriel (messagerie, lot 4, 2026-12-05) :
-- l adresse de chaque structure sur la plateforme, et l origine des
-- messages (formulaire ou courriel recu par Brevo).

-- CreateEnum
CREATE TYPE "OrigineMessageStructure" AS ENUM ('FORMULAIRE', 'EMAIL');

-- AlterTable
ALTER TABLE "messages_structure" ADD COLUMN     "idMessageEmail" TEXT,
ADD COLUMN     "origine" "OrigineMessageStructure" NOT NULL DEFAULT 'FORMULAIRE',
ADD COLUMN     "piecesJointes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "structures" ADD COLUMN     "adresseBoite" TEXT,
ADD COLUMN     "adresseBoiteModifieeLe" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "messages_structure_idStructure_idMessageEmail_key" ON "messages_structure"("idStructure", "idMessageEmail");

-- CreateIndex
CREATE UNIQUE INDEX "structures_adresseBoite_key" ON "structures"("adresseBoite");

