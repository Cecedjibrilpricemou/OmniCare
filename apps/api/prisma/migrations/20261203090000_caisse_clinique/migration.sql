-- L'argent des cliniques, lot 3 : la caisse (2026-12-02).
--
-- Le role Caissier, la remise et le paye de la facture de visite, et ses
-- encaissements, dans la session de caisse de celui qui encaisse.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CAISSIER';


-- AlterTable
ALTER TABLE "factures_visite" ADD COLUMN     "idRemiseAccordeePar" TEXT,
ADD COLUMN     "motifRemise" TEXT,
ADD COLUMN     "payeGnf" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "remiseGnf" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "encaissements_visite" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "idFacture" TEXT NOT NULL,
    "idSession" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "modePaiement" "ModePaiement" NOT NULL,
    "referenceTransaction" TEXT,
    "idCaissier" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "annuleLe" TIMESTAMP(3),
    "motifAnnulation" TEXT,
    "idAnnulePar" TEXT,
    "idAutorisePar" TEXT,

    CONSTRAINT "encaissements_visite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "encaissements_visite_numero_key" ON "encaissements_visite"("numero");

-- CreateIndex
CREATE INDEX "encaissements_visite_idStructure_creeLe_idx" ON "encaissements_visite"("idStructure", "creeLe");

-- CreateIndex
CREATE INDEX "encaissements_visite_idFacture_idx" ON "encaissements_visite"("idFacture");

-- AddForeignKey
ALTER TABLE "encaissements_visite" ADD CONSTRAINT "encaissements_visite_idFacture_fkey" FOREIGN KEY ("idFacture") REFERENCES "factures_visite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encaissements_visite" ADD CONSTRAINT "encaissements_visite_idSession_fkey" FOREIGN KEY ("idSession") REFERENCES "sessions_caisse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Les garde-fous : des montants positifs, une annulation motivee, et une
-- reference pour tout paiement mobile money.
ALTER TABLE "factures_visite" ADD CONSTRAINT "factures_visite_argent_positif" CHECK ("remiseGnf" >= 0 AND "payeGnf" >= 0);
ALTER TABLE "encaissements_visite" ADD CONSTRAINT "encaissements_visite_montant_positif" CHECK ("montantGnf" > 0);
ALTER TABLE "encaissements_visite" ADD CONSTRAINT "encaissements_visite_annulation_motivee" CHECK ("annuleLe" IS NULL OR length(trim(coalesce("motifAnnulation", ''))) >= 3);
ALTER TABLE "encaissements_visite" ADD CONSTRAINT "encaissements_visite_reference_mobile" CHECK ("modePaiement" = 'ESPECES' OR length(trim(coalesce("referenceTransaction", ''))) >= 4);
