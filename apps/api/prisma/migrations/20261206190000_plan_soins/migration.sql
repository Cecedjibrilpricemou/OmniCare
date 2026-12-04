-- CreateEnum
CREATE TYPE "TypeLignePlan" AS ENUM ('MEDICAMENT', 'SOIN', 'CONSIGNE');

-- CreateEnum
CREATE TYPE "VoieAdministration" AS ENUM ('ORALE', 'INTRAVEINEUSE', 'INTRAMUSCULAIRE', 'SOUS_CUTANEE', 'PERFUSION', 'CUTANEE', 'RECTALE', 'INHALEE', 'AUTRE');

-- CreateEnum
CREATE TYPE "StatutAdministration" AS ENUM ('FAIT', 'NON_FAIT');


-- CreateTable
CREATE TABLE "lignes_plan_soins" (
    "id" TEXT NOT NULL,
    "idSejour" TEXT NOT NULL,
    "type" "TypeLignePlan" NOT NULL,
    "idMedicament" TEXT,
    "libelle" TEXT NOT NULL,
    "dose" TEXT,
    "voie" "VoieAdministration",
    "heures" INTEGER[],
    "siBesoin" BOOLEAN NOT NULL DEFAULT false,
    "maxParJour" INTEGER,
    "debut" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "idPrescripteur" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "arreteeLe" TIMESTAMP(3),
    "idArreteePar" TEXT,
    "motifArret" TEXT,

    CONSTRAINT "lignes_plan_soins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "administrations_soins" (
    "id" TEXT NOT NULL,
    "idLigne" TEXT NOT NULL,
    "prevueLe" TIMESTAMP(3),
    "statut" "StatutAdministration" NOT NULL,
    "faiteLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motif" TEXT,
    "idAuteur" TEXT NOT NULL,

    CONSTRAINT "administrations_soins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lignes_plan_soins_idSejour_idx" ON "lignes_plan_soins"("idSejour");

-- CreateIndex
CREATE INDEX "administrations_soins_idLigne_faiteLe_idx" ON "administrations_soins"("idLigne", "faiteLe");

-- CreateIndex
CREATE UNIQUE INDEX "administrations_soins_idLigne_prevueLe_key" ON "administrations_soins"("idLigne", "prevueLe");

-- AddForeignKey
ALTER TABLE "lignes_plan_soins" ADD CONSTRAINT "lignes_plan_soins_idSejour_fkey" FOREIGN KEY ("idSejour") REFERENCES "sejours"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lignes_plan_soins" ADD CONSTRAINT "lignes_plan_soins_idMedicament_fkey" FOREIGN KEY ("idMedicament") REFERENCES "medicaments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "administrations_soins" ADD CONSTRAINT "administrations_soins_idLigne_fkey" FOREIGN KEY ("idLigne") REFERENCES "lignes_plan_soins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Lot 8a : ce qu'une ligne du plan doit porter, selon sa sorte.
ALTER TABLE "lignes_plan_soins" ADD CONSTRAINT "lignes_plan_soins_heures" CHECK ("heures" <@ ARRAY[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23]);
ALTER TABLE "lignes_plan_soins" ADD CONSTRAINT "lignes_plan_soins_medicament" CHECK (
  "type" <> 'MEDICAMENT' OR ("idMedicament" IS NOT NULL AND "dose" IS NOT NULL AND "voie" IS NOT NULL)
);
ALTER TABLE "lignes_plan_soins" ADD CONSTRAINT "lignes_plan_soins_rythme" CHECK (
  ("type" = 'CONSIGNE' AND cardinality("heures") = 0 AND NOT "siBesoin")
  OR ("type" <> 'CONSIGNE' AND "siBesoin" AND cardinality("heures") = 0 AND COALESCE("maxParJour", 0) BETWEEN 1 AND 24)
  OR ("type" <> 'CONSIGNE' AND NOT "siBesoin" AND cardinality("heures") > 0)
);
ALTER TABLE "lignes_plan_soins" ADD CONSTRAINT "lignes_plan_soins_fin" CHECK ("fin" IS NULL OR "fin" > "debut");
ALTER TABLE "administrations_soins" ADD CONSTRAINT "administrations_soins_motif" CHECK ("statut" = 'FAIT' OR "motif" IS NOT NULL);

-- Une ligne ne s'efface jamais ; elle ne change que pour etre arretee, une fois.
CREATE OR REPLACE FUNCTION protege_ligne_plan_soins() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une ligne du plan de soins ne s efface pas : arretez-la.';
  END IF;
  IF OLD."arreteeLe" IS NOT NULL
     OR NEW."idSejour" IS DISTINCT FROM OLD."idSejour" OR NEW."type" IS DISTINCT FROM OLD."type"
     OR NEW."idMedicament" IS DISTINCT FROM OLD."idMedicament" OR NEW."libelle" IS DISTINCT FROM OLD."libelle"
     OR NEW."dose" IS DISTINCT FROM OLD."dose" OR NEW."voie" IS DISTINCT FROM OLD."voie"
     OR NEW."heures" IS DISTINCT FROM OLD."heures" OR NEW."siBesoin" IS DISTINCT FROM OLD."siBesoin"
     OR NEW."maxParJour" IS DISTINCT FROM OLD."maxParJour" OR NEW."debut" IS DISTINCT FROM OLD."debut"
     OR NEW."fin" IS DISTINCT FROM OLD."fin" OR NEW."idPrescripteur" IS DISTINCT FROM OLD."idPrescripteur"
     OR NEW."creeLe" IS DISTINCT FROM OLD."creeLe" THEN
    RAISE EXCEPTION 'Une ligne du plan de soins ne se modifie pas : arretez-la et ecrivez-en une autre.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_lignes_plan_soins_protegees"
  BEFORE UPDATE OR DELETE ON "lignes_plan_soins"
  FOR EACH ROW EXECUTE FUNCTION protege_ligne_plan_soins();

-- Un soin note ne se modifie ni ne s'efface.
CREATE OR REPLACE FUNCTION prevent_administration_soin_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Les soins notes sont en ajout seul : % est refuse.', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_administrations_soins_immutable"
  BEFORE UPDATE OR DELETE ON "administrations_soins"
  FOR EACH ROW EXECUTE FUNCTION prevent_administration_soin_mutation();

CREATE TRIGGER "trg_administrations_soins_pas_de_troncature"
  BEFORE TRUNCATE ON "administrations_soins"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_administration_soin_mutation();

CREATE TRIGGER "trg_lignes_plan_soins_pas_de_troncature"
  BEFORE TRUNCATE ON "lignes_plan_soins"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_administration_soin_mutation();
