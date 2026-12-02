-- L'argent des cliniques, lot 2 : la facture de la visite (2026-12-02).
--
-- Une facture par visite ; chaque ligne fige le nom et le prix du moment.
-- Une ligne ne se supprime pas, elle s'annule avec un motif.

-- CreateEnum
CREATE TYPE "SourceLigneFacture" AS ENUM ('ACTE', 'EXAMEN');

-- CreateEnum
CREATE TYPE "StatutFactureVisite" AS ENUM ('OUVERTE', 'CLOTUREE', 'ANNULEE');


-- CreateTable
CREATE TABLE "factures_visite" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "statut" "StatutFactureVisite" NOT NULL DEFAULT 'OUVERTE',
    "totalGnf" INTEGER NOT NULL DEFAULT 0,
    "idEpisode" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "idPatient" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "factures_visite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lignes_facture_visite" (
    "id" TEXT NOT NULL,
    "idFacture" TEXT NOT NULL,
    "source" "SourceLigneFacture" NOT NULL,
    "idActe" TEXT,
    "idLigneDemande" TEXT,
    "libelle" TEXT NOT NULL,
    "categorie" TEXT NOT NULL,
    "prixUnitaireGnf" INTEGER NOT NULL,
    "quantite" INTEGER NOT NULL DEFAULT 1,
    "montantGnf" INTEGER NOT NULL,
    "idAjoutePar" TEXT,
    "ajouteeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "annuleeLe" TIMESTAMP(3),
    "motifAnnulation" TEXT,
    "idAnnulePar" TEXT,

    CONSTRAINT "lignes_facture_visite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "factures_visite_numero_key" ON "factures_visite"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "factures_visite_idEpisode_key" ON "factures_visite"("idEpisode");

-- CreateIndex
CREATE INDEX "factures_visite_idStructure_creeLe_idx" ON "factures_visite"("idStructure", "creeLe");

-- CreateIndex
CREATE UNIQUE INDEX "lignes_facture_visite_idLigneDemande_key" ON "lignes_facture_visite"("idLigneDemande");

-- CreateIndex
CREATE INDEX "lignes_facture_visite_idFacture_idx" ON "lignes_facture_visite"("idFacture");

-- AddForeignKey
ALTER TABLE "factures_visite" ADD CONSTRAINT "factures_visite_idEpisode_fkey" FOREIGN KEY ("idEpisode") REFERENCES "episodes_soins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factures_visite" ADD CONSTRAINT "factures_visite_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factures_visite" ADD CONSTRAINT "factures_visite_idPatient_fkey" FOREIGN KEY ("idPatient") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lignes_facture_visite" ADD CONSTRAINT "lignes_facture_visite_idFacture_fkey" FOREIGN KEY ("idFacture") REFERENCES "factures_visite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lignes_facture_visite" ADD CONSTRAINT "lignes_facture_visite_idActe_fkey" FOREIGN KEY ("idActe") REFERENCES "actes_tarifes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lignes_facture_visite" ADD CONSTRAINT "lignes_facture_visite_idLigneDemande_fkey" FOREIGN KEY ("idLigneDemande") REFERENCES "lignes_demande_analyse"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Les garde-fous : un prix n'est jamais negatif, un montant est prix x quantite,
-- une ligne annulee dit pourquoi.
ALTER TABLE "lignes_facture_visite" ADD CONSTRAINT "lignes_facture_prix_positif" CHECK ("prixUnitaireGnf" >= 0 AND "quantite" >= 1);
ALTER TABLE "lignes_facture_visite" ADD CONSTRAINT "lignes_facture_montant_juste" CHECK ("montantGnf" = "prixUnitaireGnf" * "quantite");
ALTER TABLE "lignes_facture_visite" ADD CONSTRAINT "lignes_facture_annulation_motivee" CHECK ("annuleeLe" IS NULL OR length(trim(coalesce("motifAnnulation", ''))) >= 3);
ALTER TABLE "factures_visite" ADD CONSTRAINT "factures_visite_total_positif" CHECK ("totalGnf" >= 0);
