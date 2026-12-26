-- PH2 (2026-12-26) : l'inventaire de l'officine, complet ou partiel, valide par le titulaire.

CREATE TYPE "StatutInventaire" AS ENUM ('OUVERT', 'VALIDE', 'ANNULE');

CREATE TABLE "inventaires" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "perimetre" TEXT NOT NULL,
    "valeur" TEXT,
    "libelle" TEXT NOT NULL,
    "statut" "StatutInventaire" NOT NULL DEFAULT 'OUVERT',
    "idOuvertPar" TEXT NOT NULL,
    "ouvertLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idClosPar" TEXT,
    "closLe" TIMESTAMP(3),

    CONSTRAINT "inventaires_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventaires_perimetre_check" CHECK (
        ("perimetre" = 'TOUT' AND "valeur" IS NULL) OR ("perimetre" IN ('RAYON', 'CATEGORIE') AND "valeur" IS NOT NULL)
    ),
    CONSTRAINT "inventaires_cloture_check" CHECK (
        ("statut" = 'OUVERT' AND "closLe" IS NULL AND "idClosPar" IS NULL)
        OR ("statut" <> 'OUVERT' AND "closLe" IS NOT NULL AND "idClosPar" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "inventaires_numero_key" ON "inventaires"("numero");
CREATE INDEX "inventaires_idStructure_ouvertLe_idx" ON "inventaires"("idStructure", "ouvertLe" DESC);
-- Un seul inventaire ouvert a la fois par officine.
CREATE UNIQUE INDEX "inventaires_un_ouvert_key" ON "inventaires"("idStructure") WHERE "statut" = 'OUVERT';
ALTER TABLE "inventaires" ADD CONSTRAINT "inventaires_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventaires" ADD CONSTRAINT "inventaires_idOuvertPar_fkey" FOREIGN KEY ("idOuvertPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventaires" ADD CONSTRAINT "inventaires_idClosPar_fkey" FOREIGN KEY ("idClosPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "lignes_inventaire" (
    "id" TEXT NOT NULL,
    "idInventaire" TEXT NOT NULL,
    "idLot" TEXT NOT NULL,
    "quantiteFigee" INTEGER NOT NULL,
    "quantiteComptee" INTEGER,
    "motifEcart" TEXT,
    "compteLe" TIMESTAMP(3),
    "idComptePar" TEXT,

    CONSTRAINT "lignes_inventaire_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lignes_inventaire_quantites_check" CHECK ("quantiteFigee" >= 0 AND ("quantiteComptee" IS NULL OR "quantiteComptee" >= 0)),
    CONSTRAINT "lignes_inventaire_compte_check" CHECK (
        ("quantiteComptee" IS NULL AND "compteLe" IS NULL AND "idComptePar" IS NULL)
        OR ("quantiteComptee" IS NOT NULL AND "compteLe" IS NOT NULL AND "idComptePar" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "lignes_inventaire_idInventaire_idLot_key" ON "lignes_inventaire"("idInventaire", "idLot");
ALTER TABLE "lignes_inventaire" ADD CONSTRAINT "lignes_inventaire_idInventaire_fkey" FOREIGN KEY ("idInventaire") REFERENCES "inventaires"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lignes_inventaire" ADD CONSTRAINT "lignes_inventaire_idLot_fkey" FOREIGN KEY ("idLot") REFERENCES "lots_stock"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lignes_inventaire" ADD CONSTRAINT "lignes_inventaire_idComptePar_fkey" FOREIGN KEY ("idComptePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
