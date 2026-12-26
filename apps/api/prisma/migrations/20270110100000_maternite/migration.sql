-- A4 (2026-12-26) : la maternite. Dossier de grossesse, visites prenatales, accouchement.

ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'SUIVI_GROSSESSE';

CREATE TYPE "StatutGrossesse" AS ENUM ('EN_COURS', 'ACCOUCHEE', 'INTERROMPUE');
CREATE TYPE "ModeAccouchement" AS ENUM ('VOIE_BASSE', 'VOIE_BASSE_INSTRUMENTALE', 'CESARIENNE');
CREATE TYPE "IssueNaissance" AS ENUM ('VIVANT', 'MORT_NE');

CREATE TABLE "grossesses" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "idPatient" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "idOuvertePar" TEXT NOT NULL,
    "ddr" DATE NOT NULL,
    "termePrevu" DATE NOT NULL,
    "gestite" INTEGER NOT NULL,
    "parite" INTEGER NOT NULL,
    "facteursRisque" TEXT,
    "aRisque" BOOLEAN NOT NULL DEFAULT false,
    "statut" "StatutGrossesse" NOT NULL DEFAULT 'EN_COURS',
    "closeLe" TIMESTAMP(3),
    "idClosePar" TEXT,
    "modeAccouchement" "ModeAccouchement",
    "detailFin" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "grossesses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "grossesses_terme_check" CHECK ("termePrevu" = "ddr" + 280),
    CONSTRAINT "grossesses_gestite_check" CHECK ("gestite" BETWEEN 1 AND 30 AND "parite" BETWEEN 0 AND 30 AND "parite" < "gestite"),
    -- En cours : rien de la fin. Close : la date et l'auteur ; le mode seulement pour un accouchement.
    CONSTRAINT "grossesses_fin_check" CHECK (
        ("statut" = 'EN_COURS' AND "closeLe" IS NULL AND "idClosePar" IS NULL AND "modeAccouchement" IS NULL)
        OR ("statut" = 'ACCOUCHEE' AND "closeLe" IS NOT NULL AND "idClosePar" IS NOT NULL AND "modeAccouchement" IS NOT NULL)
        OR ("statut" = 'INTERROMPUE' AND "closeLe" IS NOT NULL AND "idClosePar" IS NOT NULL AND "modeAccouchement" IS NULL AND "detailFin" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "grossesses_numero_key" ON "grossesses"("numero");
CREATE INDEX "grossesses_idStructure_statut_idx" ON "grossesses"("idStructure", "statut");
CREATE INDEX "grossesses_idPatient_idx" ON "grossesses"("idPatient");
-- Un seul dossier en cours par patiente et par etablissement.
CREATE UNIQUE INDEX "grossesses_une_en_cours_key" ON "grossesses"("idPatient", "idStructure") WHERE "statut" = 'EN_COURS';

ALTER TABLE "grossesses" ADD CONSTRAINT "grossesses_idPatient_fkey" FOREIGN KEY ("idPatient") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "grossesses" ADD CONSTRAINT "grossesses_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "grossesses" ADD CONSTRAINT "grossesses_idOuvertePar_fkey" FOREIGN KEY ("idOuvertePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "grossesses" ADD CONSTRAINT "grossesses_idClosePar_fkey" FOREIGN KEY ("idClosePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "visites_prenatales" (
    "id" TEXT NOT NULL,
    "idGrossesse" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "faiteLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "semaines" INTEGER NOT NULL,
    "poidsKg" DOUBLE PRECISION,
    "tensionSystolique" INTEGER,
    "tensionDiastolique" INTEGER,
    "hauteurUterineCm" INTEGER,
    "bcf" INTEGER,
    "observations" TEXT,
    "prochaineVisite" DATE,
    "idPar" TEXT NOT NULL,

    CONSTRAINT "visites_prenatales_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "visites_prenatales_mesures_check" CHECK (
        "rang" >= 1 AND "semaines" BETWEEN 0 AND 45
        AND ("poidsKg" IS NULL OR "poidsKg" BETWEEN 25 AND 250)
        AND ("tensionSystolique" IS NULL OR "tensionSystolique" BETWEEN 50 AND 260)
        AND ("tensionDiastolique" IS NULL OR "tensionDiastolique" BETWEEN 30 AND 180)
        AND ("hauteurUterineCm" IS NULL OR "hauteurUterineCm" BETWEEN 5 AND 50)
        AND ("bcf" IS NULL OR "bcf" BETWEEN 60 AND 220)
    )
);

CREATE UNIQUE INDEX "visites_prenatales_idGrossesse_rang_key" ON "visites_prenatales"("idGrossesse", "rang");
ALTER TABLE "visites_prenatales" ADD CONSTRAINT "visites_prenatales_idGrossesse_fkey" FOREIGN KEY ("idGrossesse") REFERENCES "grossesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visites_prenatales" ADD CONSTRAINT "visites_prenatales_idPar_fkey" FOREIGN KEY ("idPar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "naissances" (
    "id" TEXT NOT NULL,
    "idGrossesse" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "sexe" TEXT NOT NULL,
    "poidsGrammes" INTEGER,
    "apgar1" INTEGER,
    "apgar5" INTEGER,
    "issue" "IssueNaissance" NOT NULL,

    CONSTRAINT "naissances_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "naissances_check" CHECK (
        "rang" BETWEEN 1 AND 6 AND "sexe" IN ('F', 'M', 'I')
        AND ("poidsGrammes" IS NULL OR "poidsGrammes" BETWEEN 200 AND 7000)
        AND ("apgar1" IS NULL OR "apgar1" BETWEEN 0 AND 10)
        AND ("apgar5" IS NULL OR "apgar5" BETWEEN 0 AND 10)
    )
);

CREATE UNIQUE INDEX "naissances_idGrossesse_rang_key" ON "naissances"("idGrossesse", "rang");
ALTER TABLE "naissances" ADD CONSTRAINT "naissances_idGrossesse_fkey" FOREIGN KEY ("idGrossesse") REFERENCES "grossesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
