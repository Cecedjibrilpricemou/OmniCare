
-- AlterTable
ALTER TABLE "encaissements_visite" ADD COLUMN     "estCaution" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "regles_caisse" ADD COLUMN     "cautionHospitalisationGnf" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sejours" ADD COLUMN     "cautionDemandeeGnf" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "rendus_visite" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "idFacture" TEXT NOT NULL,
    "idSession" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "modePaiement" "ModePaiement" NOT NULL DEFAULT 'ESPECES',
    "idCaissier" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rendus_visite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rendus_visite_numero_key" ON "rendus_visite"("numero");

-- CreateIndex
CREATE INDEX "rendus_visite_idStructure_creeLe_idx" ON "rendus_visite"("idStructure", "creeLe");

-- CreateIndex
CREATE INDEX "rendus_visite_idFacture_idx" ON "rendus_visite"("idFacture");

-- CreateIndex
CREATE INDEX "rendus_visite_idSession_idx" ON "rendus_visite"("idSession");

-- AddForeignKey
ALTER TABLE "rendus_visite" ADD CONSTRAINT "rendus_visite_idFacture_fkey" FOREIGN KEY ("idFacture") REFERENCES "factures_visite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rendus_visite" ADD CONSTRAINT "rendus_visite_idSession_fkey" FOREIGN KEY ("idSession") REFERENCES "sessions_caisse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Lot 7c : des montants jamais negatifs ; un rendu porte toujours de l argent.
ALTER TABLE "regles_caisse" ADD CONSTRAINT "regles_caisse_caution_positive" CHECK ("cautionHospitalisationGnf" >= 0);
ALTER TABLE "sejours" ADD CONSTRAINT "sejours_caution_positive" CHECK ("cautionDemandeeGnf" >= 0);
ALTER TABLE "rendus_visite" ADD CONSTRAINT "rendus_visite_montant_positif" CHECK ("montantGnf" > 0);

-- Un rendu ne se modifie ni ne s efface : l argent est sorti de la caisse.
CREATE OR REPLACE FUNCTION prevent_rendu_visite_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION
    'Les rendus aux patients sont en ajout seul : % est refuse.',
    TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_rendus_visite_immutable"
  BEFORE UPDATE OR DELETE ON "rendus_visite"
  FOR EACH ROW EXECUTE FUNCTION prevent_rendu_visite_mutation();

CREATE TRIGGER "trg_rendus_visite_pas_de_troncature"
  BEFORE TRUNCATE ON "rendus_visite"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_rendu_visite_mutation();
