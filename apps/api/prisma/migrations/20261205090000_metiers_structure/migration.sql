-- Les metiers propres a un etablissement (2026-12-04) : l'administrateur cree
-- ses metiers sur un metier de base, et coche leurs permissions dans une liste
-- fixe. Le compte garde le role de son metier de base.

-- AlterTable
ALTER TABLE "utilisateurs" ADD COLUMN     "idMetier" TEXT;

-- CreateTable
CREATE TABLE "metiers_structure" (
    "id" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "nomCle" TEXT NOT NULL,
    "description" TEXT,
    "roleBase" "Role" NOT NULL,
    "permissions" TEXT[],
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "idCreePar" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "metiers_structure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "metiers_structure_idStructure_actif_idx" ON "metiers_structure"("idStructure", "actif");

-- CreateIndex
CREATE UNIQUE INDEX "metiers_structure_idStructure_nomCle_key" ON "metiers_structure"("idStructure", "nomCle");

-- AddForeignKey
ALTER TABLE "utilisateurs" ADD CONSTRAINT "utilisateurs_idMetier_fkey" FOREIGN KEY ("idMetier") REFERENCES "metiers_structure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "metiers_structure" ADD CONSTRAINT "metiers_structure_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Les garde-fous : un nom non vide, et seulement les metiers de base permis.
ALTER TABLE "metiers_structure" ADD CONSTRAINT "metiers_structure_valeurs" CHECK (
  length(trim("nom")) >= 2 AND length("nomCle") >= 2
  AND "roleBase" IN ('AGENT_ACCUEIL', 'CAISSIER', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN')
);
