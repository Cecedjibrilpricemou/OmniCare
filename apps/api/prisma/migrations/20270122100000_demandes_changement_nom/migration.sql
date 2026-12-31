-- Les demandes de changement de nom d'une structure, et les renommages
-- directs du super admin (2026-12-31).

-- CreateEnum
CREATE TYPE "ObjectifChangementNom" AS ENUM ('PHASE_TEST', 'ERREUR_NOM', 'CHANGEMENT_OFFICIEL', 'AUTRE');

-- CreateEnum
CREATE TYPE "StatutDemandeNom" AS ENUM ('EN_ATTENTE', 'ACCEPTEE', 'REFUSEE', 'DIRECTE');

-- AlterEnum
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'DEMANDE_NOM';
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'DEMANDE_NOM_TRAITEE';

-- CreateTable
CREATE TABLE "demandes_changement_nom" (
    "id" TEXT NOT NULL,
    "ancienNom" TEXT NOT NULL,
    "nomDemande" TEXT NOT NULL,
    "nomRetenu" TEXT,
    "objectif" "ObjectifChangementNom" NOT NULL,
    "explication" TEXT NOT NULL,
    "statut" "StatutDemandeNom" NOT NULL DEFAULT 'EN_ATTENTE',
    "motifRefus" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "traiteeLe" TIMESTAMP(3),
    "idStructure" TEXT NOT NULL,
    "idDemandeur" TEXT NOT NULL,
    "idTraitePar" TEXT,

    CONSTRAINT "demandes_changement_nom_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "demandes_changement_nom_statut_creeLe_idx" ON "demandes_changement_nom"("statut", "creeLe");

-- CreateIndex
CREATE INDEX "demandes_changement_nom_idStructure_creeLe_idx" ON "demandes_changement_nom"("idStructure", "creeLe");

-- AddForeignKey
ALTER TABLE "demandes_changement_nom" ADD CONSTRAINT "demandes_changement_nom_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_changement_nom" ADD CONSTRAINT "demandes_changement_nom_idDemandeur_fkey" FOREIGN KEY ("idDemandeur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demandes_changement_nom" ADD CONSTRAINT "demandes_changement_nom_idTraitePar_fkey" FOREIGN KEY ("idTraitePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
