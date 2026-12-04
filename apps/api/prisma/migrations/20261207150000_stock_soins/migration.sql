-- Le stock au lit du patient (lot 9b, 2026-12-04).
-- AlterEnum
ALTER TYPE "SourceLigneFacture" ADD VALUE 'MEDICAMENT';

-- AlterTable
ALTER TABLE "lignes_plan_soins" ADD COLUMN     "apporteParPatient" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "quantiteParPrise" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "consommations_soins" (
    "id" TEXT NOT NULL,
    "idAdministration" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "idMedicament" TEXT NOT NULL,
    "quantite" INTEGER NOT NULL,
    "sortieFaite" BOOLEAN NOT NULL,
    "idLigneFacture" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consommations_soins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regularisations_soins" (
    "id" TEXT NOT NULL,
    "idConsommation" TEXT NOT NULL,
    "idUtilisateur" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regularisations_soins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "consommations_soins_idAdministration_key" ON "consommations_soins"("idAdministration");

-- CreateIndex
CREATE UNIQUE INDEX "consommations_soins_idLigneFacture_key" ON "consommations_soins"("idLigneFacture");

-- CreateIndex
CREATE INDEX "consommations_soins_idStructure_sortieFaite_idx" ON "consommations_soins"("idStructure", "sortieFaite");

-- CreateIndex
CREATE UNIQUE INDEX "regularisations_soins_idConsommation_key" ON "regularisations_soins"("idConsommation");

-- AddForeignKey
ALTER TABLE "consommations_soins" ADD CONSTRAINT "consommations_soins_idAdministration_fkey" FOREIGN KEY ("idAdministration") REFERENCES "administrations_soins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consommations_soins" ADD CONSTRAINT "consommations_soins_idLigneFacture_fkey" FOREIGN KEY ("idLigneFacture") REFERENCES "lignes_facture_visite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regularisations_soins" ADD CONSTRAINT "regularisations_soins_idConsommation_fkey" FOREIGN KEY ("idConsommation") REFERENCES "consommations_soins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Une prise sort de 1 a 100 unites ; une consommation compte au moins une unite.
ALTER TABLE "lignes_plan_soins" ADD CONSTRAINT "lignes_plan_soins_quantite_prise"
  CHECK ("quantiteParPrise" BETWEEN 1 AND 100);
ALTER TABLE "consommations_soins" ADD CONSTRAINT "consommations_soins_quantite"
  CHECK ("quantite" > 0);

-- Consommations et regularisations : en ajout seul.
CREATE OR REPLACE FUNCTION prevent_consommation_soin_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Les prises consommees sont en ajout seul : % est refuse.', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_consommations_soins_immutable"
  BEFORE UPDATE OR DELETE ON "consommations_soins"
  FOR EACH ROW EXECUTE FUNCTION prevent_consommation_soin_mutation();

CREATE TRIGGER "trg_consommations_soins_pas_de_troncature"
  BEFORE TRUNCATE ON "consommations_soins"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_consommation_soin_mutation();

CREATE TRIGGER "trg_regularisations_soins_immutable"
  BEFORE UPDATE OR DELETE ON "regularisations_soins"
  FOR EACH ROW EXECUTE FUNCTION prevent_consommation_soin_mutation();

CREATE TRIGGER "trg_regularisations_soins_pas_de_troncature"
  BEFORE TRUNCATE ON "regularisations_soins"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_consommation_soin_mutation();
