-- L'argent des cliniques, lot 7a (2026-12-04) : l'hospitalisation. Le medecin
-- decide, l'accueil ou l'infirmier installe dans un lit ; chaque passage dans un
-- lit fige la categorie et le prix de la nuit du moment.


-- CreateEnum
CREATE TYPE "StatutSejour" AS ENUM ('A_INSTALLER', 'EN_COURS', 'TERMINE', 'ANNULE');

-- CreateEnum
CREATE TYPE "ModeSortie" AS ENUM ('NORMALE', 'TRANSFERT_EXTERNE', 'CONTRE_AVIS_MEDICAL', 'DECES');

-- CreateTable
CREATE TABLE "sejours" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "statut" "StatutSejour" NOT NULL DEFAULT 'A_INSTALLER',
    "idEpisode" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "idPatient" TEXT NOT NULL,
    "idServiceSouhaite" TEXT,
    "consigne" TEXT,
    "idDecidePar" TEXT NOT NULL,
    "decideLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entreeLe" TIMESTAMP(3),
    "sortieLe" TIMESTAMP(3),
    "modeSortie" "ModeSortie",
    "idSortiePar" TEXT,
    "annuleLe" TIMESTAMP(3),
    "idAnnulePar" TEXT,

    CONSTRAINT "sejours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mouvements_lit" (
    "id" TEXT NOT NULL,
    "idSejour" TEXT NOT NULL,
    "idLit" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "codeLit" TEXT NOT NULL,
    "categorie" TEXT NOT NULL,
    "prixNuitGnf" INTEGER NOT NULL,
    "idPar" TEXT NOT NULL,
    "motifGenre" TEXT,

    CONSTRAINT "mouvements_lit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sejours_numero_key" ON "sejours"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "sejours_idEpisode_key" ON "sejours"("idEpisode");

-- CreateIndex
CREATE INDEX "sejours_idStructure_statut_idx" ON "sejours"("idStructure", "statut");

-- CreateIndex
CREATE INDEX "sejours_idPatient_idx" ON "sejours"("idPatient");

-- CreateIndex
CREATE INDEX "mouvements_lit_idSejour_idx" ON "mouvements_lit"("idSejour");

-- CreateIndex
CREATE INDEX "mouvements_lit_idLit_fin_idx" ON "mouvements_lit"("idLit", "fin");

-- AddForeignKey
ALTER TABLE "sejours" ADD CONSTRAINT "sejours_idEpisode_fkey" FOREIGN KEY ("idEpisode") REFERENCES "episodes_soins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sejours" ADD CONSTRAINT "sejours_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sejours" ADD CONSTRAINT "sejours_idPatient_fkey" FOREIGN KEY ("idPatient") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mouvements_lit" ADD CONSTRAINT "mouvements_lit_idSejour_fkey" FOREIGN KEY ("idSejour") REFERENCES "sejours"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mouvements_lit" ADD CONSTRAINT "mouvements_lit_idLit_fkey" FOREIGN KEY ("idLit") REFERENCES "lits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Les garde-fous : un lit n'a qu'un patient a la fois, un sejour qu'un lit a la
-- fois ; un prix positif ; une fin apres le debut.
CREATE UNIQUE INDEX "mouvements_lit_lit_occupe" ON "mouvements_lit"("idLit") WHERE "fin" IS NULL;
CREATE UNIQUE INDEX "mouvements_lit_sejour_en_cours" ON "mouvements_lit"("idSejour") WHERE "fin" IS NULL;
ALTER TABLE "mouvements_lit" ADD CONSTRAINT "mouvements_lit_valeurs" CHECK (
  "prixNuitGnf" >= 0 AND ("fin" IS NULL OR "fin" >= "debut")
);
ALTER TABLE "sejours" ADD CONSTRAINT "sejours_coherence" CHECK (
  ("statut" <> 'TERMINE' OR ("sortieLe" IS NOT NULL AND "modeSortie" IS NOT NULL AND "entreeLe" IS NOT NULL))
  AND ("statut" <> 'EN_COURS' OR "entreeLe" IS NOT NULL)
  AND ("statut" <> 'ANNULE' OR "annuleLe" IS NOT NULL)
);
