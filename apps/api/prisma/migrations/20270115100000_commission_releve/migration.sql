-- R1 / R2 : la commission, le compte de reversement, le releve mensuel.
CREATE TYPE "SourcePaiementEnLigne" AS ENUM ('VENTE', 'VISITE', 'COMMANDE');

CREATE TABLE "historique_commission" (
    "id" TEXT NOT NULL,
    "typeStructure" "TypeStructure",
    "idStructure" TEXT,
    "tauxBp" INTEGER,
    "motif" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idAuteur" TEXT NOT NULL,
    CONSTRAINT "historique_commission_pkey" PRIMARY KEY ("id"),
    -- Une ligne vise un type OU une structure, jamais les deux.
    CONSTRAINT "historique_commission_cible_check" CHECK (("typeStructure" IS NULL) <> ("idStructure" IS NULL)),
    CONSTRAINT "historique_commission_taux_check" CHECK ("tauxBp" IS NULL OR ("tauxBp" >= 0 AND "tauxBp" <= 5000)),
    -- Seule une exception se retire : un type a toujours un taux.
    CONSTRAINT "historique_commission_retrait_check" CHECK ("tauxBp" IS NOT NULL OR "idStructure" IS NOT NULL)
);
CREATE INDEX "historique_commission_typeStructure_creeLe_idx" ON "historique_commission"("typeStructure", "creeLe" DESC);
CREATE INDEX "historique_commission_idStructure_creeLe_idx" ON "historique_commission"("idStructure", "creeLe" DESC);

CREATE TABLE "comptes_reversement" (
    "id" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "operateur" "ModePaiement",
    "numeroMobileMoney" TEXT,
    "operateurEnAttente" "ModePaiement",
    "numeroEnAttente" TEXT,
    "applicableLe" TIMESTAMP(3),
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "idModifiePar" TEXT,
    CONSTRAINT "comptes_reversement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "comptes_reversement_idStructure_key" ON "comptes_reversement"("idStructure");

CREATE TABLE "releves_mensuels" (
    "id" TEXT NOT NULL,
    "mois" TEXT NOT NULL,
    "encaisseGnf" INTEGER NOT NULL,
    "rembourseGnf" INTEGER NOT NULL,
    "commissionGnf" INTEGER NOT NULL,
    "regularisationGnf" INTEGER NOT NULL DEFAULT 0,
    "aReverserGnf" INTEGER NOT NULL,
    "arreteLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idStructure" TEXT NOT NULL,
    "idArretePar" TEXT NOT NULL,
    CONSTRAINT "releves_mensuels_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "releves_mensuels_mois_check" CHECK ("mois" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
CREATE UNIQUE INDEX "releves_mensuels_idStructure_mois_key" ON "releves_mensuels"("idStructure", "mois");

CREATE TABLE "lignes_releve" (
    "id" TEXT NOT NULL,
    "source" "SourcePaiementEnLigne" NOT NULL,
    "idSource" TEXT NOT NULL,
    "jour" TIMESTAMP(3) NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "rembourseGnf" INTEGER NOT NULL DEFAULT 0,
    "tauxBp" INTEGER NOT NULL,
    "commissionGnf" INTEGER NOT NULL,
    "idReleve" TEXT NOT NULL,
    CONSTRAINT "lignes_releve_pkey" PRIMARY KEY ("id")
);
-- Un paiement n'entre que dans un seul releve.
CREATE UNIQUE INDEX "lignes_releve_source_idSource_key" ON "lignes_releve"("source", "idSource");
CREATE INDEX "lignes_releve_idReleve_idx" ON "lignes_releve"("idReleve");

CREATE TABLE "regularisations_releve" (
    "id" TEXT NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "motif" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idStructure" TEXT NOT NULL,
    "idAuteur" TEXT NOT NULL,
    "idReleve" TEXT,
    CONSTRAINT "regularisations_releve_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "regularisations_releve_montant_check" CHECK ("montantGnf" <> 0)
);
CREATE INDEX "regularisations_releve_idStructure_idReleve_idx" ON "regularisations_releve"("idStructure", "idReleve");

ALTER TABLE "historique_commission" ADD CONSTRAINT "historique_commission_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "historique_commission" ADD CONSTRAINT "historique_commission_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "comptes_reversement" ADD CONSTRAINT "comptes_reversement_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "comptes_reversement" ADD CONSTRAINT "comptes_reversement_idModifiePar_fkey" FOREIGN KEY ("idModifiePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "releves_mensuels" ADD CONSTRAINT "releves_mensuels_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "releves_mensuels" ADD CONSTRAINT "releves_mensuels_idArretePar_fkey" FOREIGN KEY ("idArretePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lignes_releve" ADD CONSTRAINT "lignes_releve_idReleve_fkey" FOREIGN KEY ("idReleve") REFERENCES "releves_mensuels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "regularisations_releve" ADD CONSTRAINT "regularisations_releve_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "regularisations_releve" ADD CONSTRAINT "regularisations_releve_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "regularisations_releve" ADD CONSTRAINT "regularisations_releve_idReleve_fkey" FOREIGN KEY ("idReleve") REFERENCES "releves_mensuels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
