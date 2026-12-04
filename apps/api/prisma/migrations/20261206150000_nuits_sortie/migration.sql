-- L'argent des cliniques, lot 7b (2026-12-05) : les nuits facturees, la sortie
-- en deux temps (decidee par le medecin, validee par l'accueil ou la caisse),
-- et l'accord prealable de l'assureur.


-- AlterEnum
ALTER TYPE "SourceLigneFacture" ADD VALUE 'SEJOUR';

-- AlterEnum
ALTER TYPE "StatutSejour" ADD VALUE 'SORTIE_DECIDEE';

-- AlterTable
ALTER TABLE "lignes_facture_visite" ADD COLUMN     "idMouvementLit" TEXT;

-- AlterTable
ALTER TABLE "sejours" ADD COLUMN     "accordAssureurNumero" TEXT,
ADD COLUMN     "accordAssureurPlafondGnf" INTEGER,
ADD COLUMN     "accordNoteLe" TIMESTAMP(3),
ADD COLUMN     "idAccordNotePar" TEXT,
ADD COLUMN     "idAutorisationSortie" TEXT,
ADD COLUMN     "idSortieValideePar" TEXT,
ADD COLUMN     "sortieDecideeLe" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "lignes_facture_visite_idMouvementLit_key" ON "lignes_facture_visite"("idMouvementLit");

-- AddForeignKey
ALTER TABLE "lignes_facture_visite" ADD CONSTRAINT "lignes_facture_visite_idMouvementLit_fkey" FOREIGN KEY ("idMouvementLit") REFERENCES "mouvements_lit"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Les garde-fous : un plafond d'accord positif, et un numero quand il y a accord.
ALTER TABLE "sejours" ADD CONSTRAINT "sejours_accord_assureur" CHECK (
  ("accordAssureurPlafondGnf" IS NULL OR "accordAssureurPlafondGnf" >= 0)
  AND ("accordAssureurPlafondGnf" IS NULL OR "accordAssureurNumero" IS NOT NULL)
  AND ("accordAssureurNumero" IS NULL OR length(trim("accordAssureurNumero")) >= 2)
);

-- Une exclusion d'assureur peut aussi porter sur l'hospitalisation.
ALTER TABLE "exclusions_actes_assureur" DROP CONSTRAINT "exclusions_actes_assureur_categorie";
ALTER TABLE "exclusions_actes_assureur" ADD CONSTRAINT "exclusions_actes_assureur_categorie" CHECK (
  "categorie" IN ('CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE', 'EXAMEN', 'HOSPITALISATION')
);
