-- R5 : dettes fournisseurs, depenses, resultat du mois, cloture.
CREATE TYPE "ModeReglement" AS ENUM ('ESPECES', 'ORANGE_MONEY', 'MTN_MOMO', 'VIREMENT', 'CHEQUE');
CREATE TYPE "CategorieDepense" AS ENUM ('LOYER', 'SALAIRES', 'ELECTRICITE', 'EAU', 'INTERNET_TELEPHONE', 'TRANSPORT', 'ENTRETIEN', 'IMPOTS_TAXES', 'FOURNITURES', 'AUTRE');

CREATE TABLE "paiements_fournisseur" (
    "id" TEXT NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "mode" "ModeReglement" NOT NULL,
    "reference" TEXT,
    "payeLe" TIMESTAMP(3) NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idStructure" TEXT NOT NULL,
    "idFournisseur" TEXT NOT NULL,
    "idApprovisionnement" TEXT,
    "idSaisiPar" TEXT NOT NULL,
    CONSTRAINT "paiements_fournisseur_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "paiements_fournisseur_montant_check" CHECK ("montantGnf" > 0)
);
CREATE INDEX "paiements_fournisseur_idStructure_payeLe_idx" ON "paiements_fournisseur"("idStructure", "payeLe" DESC);
CREATE INDEX "paiements_fournisseur_idFournisseur_idx" ON "paiements_fournisseur"("idFournisseur");

CREATE TABLE "depenses_programmees" (
    "id" TEXT NOT NULL,
    "categorie" "CategorieDepense" NOT NULL,
    "libelle" TEXT NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "jourDuMois" INTEGER NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "depuis" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idStructure" TEXT NOT NULL,
    "idCreePar" TEXT NOT NULL,
    CONSTRAINT "depenses_programmees_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "depenses_programmees_check" CHECK ("montantGnf" > 0 AND "jourDuMois" BETWEEN 1 AND 28)
);
CREATE INDEX "depenses_programmees_idStructure_idx" ON "depenses_programmees"("idStructure");

CREATE TABLE "depenses_officine" (
    "id" TEXT NOT NULL,
    "categorie" "CategorieDepense" NOT NULL,
    "libelle" TEXT NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "dateDepense" TIMESTAMP(3) NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "annuleeLe" TIMESTAMP(3),
    "motifAnnulation" TEXT,
    "idStructure" TEXT NOT NULL,
    "idProgrammee" TEXT,
    "moisProgramme" TEXT,
    "idSaisiPar" TEXT NOT NULL,
    "idAnnuleePar" TEXT,
    CONSTRAINT "depenses_officine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "depenses_officine_montant_check" CHECK ("montantGnf" > 0)
);
CREATE UNIQUE INDEX "depenses_officine_idProgrammee_moisProgramme_key" ON "depenses_officine"("idProgrammee", "moisProgramme");
CREATE INDEX "depenses_officine_idStructure_dateDepense_idx" ON "depenses_officine"("idStructure", "dateDepense" DESC);

CREATE TABLE "clotures_mois_officine" (
    "id" TEXT NOT NULL,
    "mois" TEXT NOT NULL,
    "chiffreAffairesGnf" INTEGER NOT NULL,
    "coutAchatsVendusGnf" INTEGER NOT NULL,
    "depensesGnf" INTEGER NOT NULL,
    "resultatGnf" INTEGER NOT NULL,
    "closLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reouvertLe" TIMESTAMP(3),
    "motifReouverture" TEXT,
    "idStructure" TEXT NOT NULL,
    "idClosPar" TEXT NOT NULL,
    "idReouvertPar" TEXT,
    CONSTRAINT "clotures_mois_officine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "clotures_mois_officine_idStructure_mois_key" ON "clotures_mois_officine"("idStructure", "mois");

ALTER TABLE "paiements_fournisseur" ADD CONSTRAINT "paiements_fournisseur_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "paiements_fournisseur" ADD CONSTRAINT "paiements_fournisseur_idFournisseur_fkey" FOREIGN KEY ("idFournisseur") REFERENCES "fournisseurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "paiements_fournisseur" ADD CONSTRAINT "paiements_fournisseur_idApprovisionnement_fkey" FOREIGN KEY ("idApprovisionnement") REFERENCES "approvisionnements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "paiements_fournisseur" ADD CONSTRAINT "paiements_fournisseur_idSaisiPar_fkey" FOREIGN KEY ("idSaisiPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depenses_programmees" ADD CONSTRAINT "depenses_programmees_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depenses_programmees" ADD CONSTRAINT "depenses_programmees_idCreePar_fkey" FOREIGN KEY ("idCreePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depenses_officine" ADD CONSTRAINT "depenses_officine_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depenses_officine" ADD CONSTRAINT "depenses_officine_idProgrammee_fkey" FOREIGN KEY ("idProgrammee") REFERENCES "depenses_programmees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depenses_officine" ADD CONSTRAINT "depenses_officine_idSaisiPar_fkey" FOREIGN KEY ("idSaisiPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depenses_officine" ADD CONSTRAINT "depenses_officine_idAnnuleePar_fkey" FOREIGN KEY ("idAnnuleePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "clotures_mois_officine" ADD CONSTRAINT "clotures_mois_officine_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "clotures_mois_officine" ADD CONSTRAINT "clotures_mois_officine_idClosPar_fkey" FOREIGN KEY ("idClosPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "clotures_mois_officine" ADD CONSTRAINT "clotures_mois_officine_idReouvertPar_fkey" FOREIGN KEY ("idReouvertPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
