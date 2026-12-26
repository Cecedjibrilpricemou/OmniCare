-- PH4 : fiches fournisseur, commandes, receptions partielles, retours.
CREATE TYPE "StatutCommandeFournisseur" AS ENUM ('BROUILLON', 'ENVOYEE', 'RECUE_EN_PARTIE', 'RECUE', 'ANNULEE');

CREATE TABLE "fournisseurs" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "telephone" TEXT,
    "email" TEXT,
    "adresse" TEXT,
    "delaiPaiementJours" INTEGER NOT NULL DEFAULT 0,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idStructure" TEXT NOT NULL,
    CONSTRAINT "fournisseurs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fournisseurs_delai_check" CHECK ("delaiPaiementJours" >= 0 AND "delaiPaiementJours" <= 365)
);
CREATE UNIQUE INDEX "fournisseurs_idStructure_nom_key" ON "fournisseurs"("idStructure", "nom");

CREATE TABLE "commandes_fournisseur" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "statut" "StatutCommandeFournisseur" NOT NULL DEFAULT 'BROUILLON',
    "note" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "envoyeeLe" TIMESTAMP(3),
    "closeLe" TIMESTAMP(3),
    "idStructure" TEXT NOT NULL,
    "idFournisseur" TEXT NOT NULL,
    "idCreePar" TEXT NOT NULL,
    CONSTRAINT "commandes_fournisseur_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "commandes_fournisseur_numero_key" ON "commandes_fournisseur"("numero");
CREATE INDEX "commandes_fournisseur_idStructure_creeLe_idx" ON "commandes_fournisseur"("idStructure", "creeLe" DESC);

CREATE TABLE "lignes_commande_fournisseur" (
    "id" TEXT NOT NULL,
    "quantiteCommandee" INTEGER NOT NULL,
    "quantiteRecue" INTEGER NOT NULL DEFAULT 0,
    "prixUnitaireGnf" INTEGER NOT NULL DEFAULT 0,
    "idCommande" TEXT NOT NULL,
    "idMedicament" TEXT NOT NULL,
    CONSTRAINT "lignes_commande_fournisseur_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lignes_commande_fournisseur_quantites_check" CHECK ("quantiteCommandee" > 0 AND "quantiteRecue" >= 0 AND "prixUnitaireGnf" >= 0)
);
CREATE UNIQUE INDEX "lignes_commande_fournisseur_idCommande_idMedicament_key" ON "lignes_commande_fournisseur"("idCommande", "idMedicament");

CREATE TABLE "retours_fournisseur" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "quantite" INTEGER NOT NULL,
    "motif" TEXT NOT NULL,
    "valeurGnf" INTEGER NOT NULL DEFAULT 0,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idStructure" TEXT NOT NULL,
    "idFournisseur" TEXT NOT NULL,
    "idLot" TEXT NOT NULL,
    "idCreePar" TEXT NOT NULL,
    CONSTRAINT "retours_fournisseur_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "retours_fournisseur_quantite_check" CHECK ("quantite" > 0)
);
CREATE UNIQUE INDEX "retours_fournisseur_numero_key" ON "retours_fournisseur"("numero");
CREATE INDEX "retours_fournisseur_idStructure_creeLe_idx" ON "retours_fournisseur"("idStructure", "creeLe" DESC);

ALTER TABLE "approvisionnements" ADD COLUMN "idFournisseur" TEXT;
ALTER TABLE "approvisionnements" ADD COLUMN "idCommande" TEXT;

ALTER TABLE "fournisseurs" ADD CONSTRAINT "fournisseurs_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "commandes_fournisseur" ADD CONSTRAINT "commandes_fournisseur_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "commandes_fournisseur" ADD CONSTRAINT "commandes_fournisseur_idFournisseur_fkey" FOREIGN KEY ("idFournisseur") REFERENCES "fournisseurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "commandes_fournisseur" ADD CONSTRAINT "commandes_fournisseur_idCreePar_fkey" FOREIGN KEY ("idCreePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lignes_commande_fournisseur" ADD CONSTRAINT "lignes_commande_fournisseur_idCommande_fkey" FOREIGN KEY ("idCommande") REFERENCES "commandes_fournisseur"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lignes_commande_fournisseur" ADD CONSTRAINT "lignes_commande_fournisseur_idMedicament_fkey" FOREIGN KEY ("idMedicament") REFERENCES "medicaments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "retours_fournisseur" ADD CONSTRAINT "retours_fournisseur_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "retours_fournisseur" ADD CONSTRAINT "retours_fournisseur_idFournisseur_fkey" FOREIGN KEY ("idFournisseur") REFERENCES "fournisseurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "retours_fournisseur" ADD CONSTRAINT "retours_fournisseur_idLot_fkey" FOREIGN KEY ("idLot") REFERENCES "lots_stock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "retours_fournisseur" ADD CONSTRAINT "retours_fournisseur_idCreePar_fkey" FOREIGN KEY ("idCreePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approvisionnements" ADD CONSTRAINT "approvisionnements_idFournisseur_fkey" FOREIGN KEY ("idFournisseur") REFERENCES "fournisseurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approvisionnements" ADD CONSTRAINT "approvisionnements_idCommande_fkey" FOREIGN KEY ("idCommande") REFERENCES "commandes_fournisseur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "approvisionnements_idFournisseur_idx" ON "approvisionnements"("idFournisseur");
