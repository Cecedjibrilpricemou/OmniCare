-- L'argent des cliniques, lot 5a (2026-12-03) : le tiers payant a la caisse.
-- La facture porte la part de l'assureur, au taux de la carte ; l'assureur
-- tient la liste des actes qu'il retire de ses contrats.

-- AlterTable
ALTER TABLE "factures_visite" ADD COLUMN     "partAssureurGnf" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "idAssureur" TEXT,
ADD COLUMN     "idContratAssurance" TEXT,
ADD COLUMN     "idAdhesionAssurance" TEXT,
ADD COLUMN     "numeroAssure" TEXT,
ADD COLUMN     "tauxAssurancePourcent" INTEGER,
ADD COLUMN     "franchiseAssuranceGnf" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "plafondAssuranceRestantGnf" INTEGER,
ADD COLUMN     "idControleEligibilite" TEXT,
ADD COLUMN     "assuranceAppliqueeLe" TIMESTAMP(3),
ADD COLUMN     "idAssuranceAppliqueePar" TEXT;

-- CreateTable
CREATE TABLE "exclusions_actes_assureur" (
    "id" TEXT NOT NULL,
    "idAssureur" TEXT NOT NULL,
    "categorie" TEXT NOT NULL,
    "idCreePar" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exclusions_actes_assureur_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "factures_visite_idAssureur_creeLe_idx" ON "factures_visite"("idAssureur", "creeLe");

-- CreateIndex
CREATE INDEX "factures_visite_idContratAssurance_idx" ON "factures_visite"("idContratAssurance");

-- CreateIndex
CREATE INDEX "factures_visite_idAdhesionAssurance_idx" ON "factures_visite"("idAdhesionAssurance");

-- CreateIndex
CREATE UNIQUE INDEX "exclusions_actes_assureur_idAssureur_categorie_key" ON "exclusions_actes_assureur"("idAssureur", "categorie");

-- AddForeignKey
ALTER TABLE "factures_visite" ADD CONSTRAINT "factures_visite_idAssureur_fkey" FOREIGN KEY ("idAssureur") REFERENCES "assureurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exclusions_actes_assureur" ADD CONSTRAINT "exclusions_actes_assureur_idAssureur_fkey" FOREIGN KEY ("idAssureur") REFERENCES "assureurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Les garde-fous : sans assureur, pas de part ni de taux ; un taux de 1 a 100.
ALTER TABLE "factures_visite" ADD CONSTRAINT "factures_visite_assurance" CHECK (
  "partAssureurGnf" >= 0
  AND "franchiseAssuranceGnf" >= 0
  AND ("idAssureur" IS NULL) = ("tauxAssurancePourcent" IS NULL)
  AND ("idAssureur" IS NOT NULL OR "partAssureurGnf" = 0)
  AND ("tauxAssurancePourcent" IS NULL OR "tauxAssurancePourcent" BETWEEN 1 AND 100)
  AND ("plafondAssuranceRestantGnf" IS NULL OR "plafondAssuranceRestantGnf" >= 0)
);

-- Une exclusion porte sur une categorie d'acte connue, ou sur les examens.
ALTER TABLE "exclusions_actes_assureur" ADD CONSTRAINT "exclusions_actes_assureur_categorie" CHECK (
  "categorie" IN ('CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE', 'EXAMEN')
);
