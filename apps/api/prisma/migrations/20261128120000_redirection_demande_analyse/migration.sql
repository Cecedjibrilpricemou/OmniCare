-- Un laboratoire renvoie une demande recue vers un autre (2026-11-28) :
-- avant le prelevement, avec un motif. La ligne garde le chemin de la demande.
-- CreateTable
CREATE TABLE "redirections_demande_analyse" (
    "id" TEXT NOT NULL,
    "motif" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idDemande" TEXT NOT NULL,
    "idLaboratoireDepart" TEXT NOT NULL,
    "idLaboratoireArrivee" TEXT NOT NULL,
    "idAuteur" TEXT NOT NULL,

    CONSTRAINT "redirections_demande_analyse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "redirections_demande_analyse_idDemande_creeLe_idx" ON "redirections_demande_analyse"("idDemande", "creeLe");

-- AddForeignKey
ALTER TABLE "redirections_demande_analyse" ADD CONSTRAINT "redirections_demande_analyse_idDemande_fkey" FOREIGN KEY ("idDemande") REFERENCES "demandes_analyse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redirections_demande_analyse" ADD CONSTRAINT "redirections_demande_analyse_idLaboratoireDepart_fkey" FOREIGN KEY ("idLaboratoireDepart") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redirections_demande_analyse" ADD CONSTRAINT "redirections_demande_analyse_idLaboratoireArrivee_fkey" FOREIGN KEY ("idLaboratoireArrivee") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redirections_demande_analyse" ADD CONSTRAINT "redirections_demande_analyse_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

