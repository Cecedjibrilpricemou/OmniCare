-- AlterTable
ALTER TABLE "demandes_analyse" ADD COLUMN     "confieeLe" TIMESTAMP(3),
ADD COLUMN     "idLaborantin" TEXT;

-- CreateTable
CREATE TABLE "attributions_demande_analyse" (
    "id" TEXT NOT NULL,
    "motif" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idDemande" TEXT NOT NULL,
    "idLaborantin" TEXT NOT NULL,
    "idPrecedent" TEXT,
    "idAuteur" TEXT NOT NULL,

    CONSTRAINT "attributions_demande_analyse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attributions_demande_analyse_idDemande_creeLe_idx" ON "attributions_demande_analyse"("idDemande", "creeLe");

-- CreateIndex
CREATE INDEX "demandes_analyse_idLaborantin_statut_idx" ON "demandes_analyse"("idLaborantin", "statut");

-- AddForeignKey
ALTER TABLE "demandes_analyse" ADD CONSTRAINT "demandes_analyse_idLaborantin_fkey" FOREIGN KEY ("idLaborantin") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attributions_demande_analyse" ADD CONSTRAINT "attributions_demande_analyse_idDemande_fkey" FOREIGN KEY ("idDemande") REFERENCES "demandes_analyse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attributions_demande_analyse" ADD CONSTRAINT "attributions_demande_analyse_idLaborantin_fkey" FOREIGN KEY ("idLaborantin") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attributions_demande_analyse" ADD CONSTRAINT "attributions_demande_analyse_idPrecedent_fkey" FOREIGN KEY ("idPrecedent") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attributions_demande_analyse" ADD CONSTRAINT "attributions_demande_analyse_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

