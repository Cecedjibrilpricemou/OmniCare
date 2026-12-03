-- L'argent des cliniques, lot 6a (2026-12-04) : les chambres et les lits.
-- L'administrateur cree ses categories de chambre (noms libres, prix par
-- nuit), ses chambres et leurs lits. Rien ne se supprime : tout se desactive.

-- CreateEnum
CREATE TYPE "GenreChambre" AS ENUM ('MIXTE', 'HOMMES', 'FEMMES');

-- CreateEnum
CREATE TYPE "EtatLit" AS ENUM ('LIBRE', 'A_NETTOYER', 'HORS_SERVICE');

-- CreateTable
CREATE TABLE "categories_chambre" (
    "id" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "nomCle" TEXT NOT NULL,
    "description" TEXT,
    "prixNuitGnf" INTEGER NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_chambre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chambres" (
    "id" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "numeroCle" TEXT NOT NULL,
    "idService" TEXT,
    "idCategorie" TEXT NOT NULL,
    "genre" "GenreChambre" NOT NULL DEFAULT 'MIXTE',
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chambres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lits" (
    "id" TEXT NOT NULL,
    "idChambre" TEXT NOT NULL,
    "lettre" TEXT NOT NULL,
    "etat" "EtatLit" NOT NULL DEFAULT 'LIBRE',
    "motifHorsService" TEXT,
    "etatModifieLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idEtatModifiePar" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "categories_chambre_idStructure_actif_idx" ON "categories_chambre"("idStructure", "actif");

-- CreateIndex
CREATE UNIQUE INDEX "categories_chambre_idStructure_nomCle_key" ON "categories_chambre"("idStructure", "nomCle");

-- CreateIndex
CREATE INDEX "chambres_idStructure_actif_idx" ON "chambres"("idStructure", "actif");

-- CreateIndex
CREATE INDEX "chambres_idService_idx" ON "chambres"("idService");

-- CreateIndex
CREATE INDEX "chambres_idCategorie_idx" ON "chambres"("idCategorie");

-- CreateIndex
CREATE UNIQUE INDEX "chambres_idStructure_numeroCle_key" ON "chambres"("idStructure", "numeroCle");

-- CreateIndex
CREATE UNIQUE INDEX "lits_idChambre_lettre_key" ON "lits"("idChambre", "lettre");

-- AddForeignKey
ALTER TABLE "categories_chambre" ADD CONSTRAINT "categories_chambre_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chambres" ADD CONSTRAINT "chambres_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chambres" ADD CONSTRAINT "chambres_idService_fkey" FOREIGN KEY ("idService") REFERENCES "services_hospitaliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chambres" ADD CONSTRAINT "chambres_idCategorie_fkey" FOREIGN KEY ("idCategorie") REFERENCES "categories_chambre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lits" ADD CONSTRAINT "lits_idChambre_fkey" FOREIGN KEY ("idChambre") REFERENCES "chambres"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Les garde-fous : un prix positif, des noms non vides, une lettre de A a Z,
-- et un motif pour tout lit hors service.
ALTER TABLE "categories_chambre" ADD CONSTRAINT "categories_chambre_valeurs" CHECK (
  "prixNuitGnf" >= 0 AND "prixNuitGnf" <= 100000000 AND length(trim("nom")) >= 2 AND length("nomCle") >= 2
);
ALTER TABLE "chambres" ADD CONSTRAINT "chambres_numero" CHECK (length(trim("numero")) >= 1 AND length("numeroCle") >= 1);
ALTER TABLE "lits" ADD CONSTRAINT "lits_valeurs" CHECK (
  "lettre" ~ '^[A-Z]$'
  AND ("etat" <> 'HORS_SERVICE' OR length(trim(coalesce("motifHorsService", ''))) >= 3)
);
