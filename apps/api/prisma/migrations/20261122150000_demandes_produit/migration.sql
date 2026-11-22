-- Les demandes d'ajout d'un medicament au catalogue national, deposees par
-- une pharmacie et traitees par le super admin (2026-11-22).

-- CreateEnum
CREATE TYPE "StatutDemandeProduit" AS ENUM ('EN_ATTENTE', 'ACCEPTEE', 'REFUSEE');

-- AlterEnum
-- IF NOT EXISTS : une premiere tentative interrompue a pu les ajouter deja.
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'DEMANDE_PRODUIT';
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'DEMANDE_PRODUIT_TRAITEE';

-- CreateTable
CREATE TABLE "demandes_produit" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "dci" TEXT NOT NULL,
    "forme" TEXT NOT NULL,
    "dosage" TEXT NOT NULL,
    "nomCommercial" TEXT,
    "numeroAmm" TEXT,
    "laboratoire" TEXT,
    "commentaire" TEXT,
    "statut" "StatutDemandeProduit" NOT NULL DEFAULT 'EN_ATTENTE',
    "motifRefus" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "traiteLe" TIMESTAMP(3),
    "idStructure" TEXT NOT NULL,
    "idDemandeur" TEXT NOT NULL,
    "idTraitePar" TEXT,
    "idMedicament" TEXT,

    CONSTRAINT "demandes_produit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "demandes_produit_numero_key" ON "demandes_produit"("numero");

-- CreateIndex
CREATE INDEX "demandes_produit_statut_creeLe_idx" ON "demandes_produit"("statut", "creeLe");

-- CreateIndex
CREATE INDEX "demandes_produit_idStructure_creeLe_idx" ON "demandes_produit"("idStructure", "creeLe");

-- AddForeignKey
ALTER TABLE "demandes_produit" ADD CONSTRAINT "demandes_produit_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_produit" ADD CONSTRAINT "demandes_produit_idDemandeur_fkey" FOREIGN KEY ("idDemandeur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_produit" ADD CONSTRAINT "demandes_produit_idTraitePar_fkey" FOREIGN KEY ("idTraitePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_produit" ADD CONSTRAINT "demandes_produit_idMedicament_fkey" FOREIGN KEY ("idMedicament") REFERENCES "medicaments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
