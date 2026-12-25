-- A1 (suite, 2026-12-25) : le laboratoire autonome saisit l'ordonnance papier
-- d'un patient. La demande n'a pas de medecin de la plateforme : le
-- prescripteur devient facultatif, et le medecin externe est note en clair.
-- Les demandes existantes gardent leur prescripteur et l'origine PLATEFORME.

-- CreateEnum
CREATE TYPE "OrigineDemandeAnalyse" AS ENUM ('PLATEFORME', 'ORDONNANCE_PAPIER');

-- AlterTable
ALTER TABLE "demandes_analyse" ALTER COLUMN "idPrescripteur" DROP NOT NULL;
ALTER TABLE "demandes_analyse" ADD COLUMN "origine" "OrigineDemandeAnalyse" NOT NULL DEFAULT 'PLATEFORME',
ADD COLUMN "medecinExterne" TEXT,
ADD COLUMN "lieuExerciceExterne" TEXT,
ADD COLUMN "dateOrdonnance" TIMESTAMP(3),
ADD COLUMN "photoOrdonnance" TEXT,
ADD COLUMN "photoOrdonnanceType" TEXT,
ADD COLUMN "idSaisiPar" TEXT;

-- AddForeignKey
ALTER TABLE "demandes_analyse" ADD CONSTRAINT "demandes_analyse_idSaisiPar_fkey" FOREIGN KEY ("idSaisiPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Une ordonnance papier a toujours son medecin externe ; une demande de la
-- plateforme, toujours son prescripteur.
ALTER TABLE "demandes_analyse" ADD CONSTRAINT "demandes_analyse_prescripteur_check" CHECK (
  ("origine" = 'PLATEFORME' AND "idPrescripteur" IS NOT NULL)
  OR ("origine" = 'ORDONNANCE_PAPIER' AND "medecinExterne" IS NOT NULL)
);
