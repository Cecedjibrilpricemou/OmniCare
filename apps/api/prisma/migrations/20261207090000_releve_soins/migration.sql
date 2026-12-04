-- La releve des equipes de soins (lot 8b, 2026-12-04).
-- CreateEnum
CREATE TYPE "EquipeSoins" AS ENUM ('JOUR', 'NUIT');

-- CreateTable
CREATE TABLE "equipes_soins" (
    "idStructure" TEXT NOT NULL,
    "debutJour" INTEGER NOT NULL DEFAULT 7,
    "debutNuit" INTEGER NOT NULL DEFAULT 19,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "idModifiePar" TEXT,

    CONSTRAINT "equipes_soins_pkey" PRIMARY KEY ("idStructure")
);

-- CreateTable
CREATE TABLE "releves_soins" (
    "id" TEXT NOT NULL,
    "idSejour" TEXT NOT NULL,
    "equipe" "EquipeSoins" NOT NULL,
    "debutEquipe" TIMESTAMP(3) NOT NULL,
    "texte" TEXT NOT NULL,
    "idAuteur" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "releves_soins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lectures_releve" (
    "id" TEXT NOT NULL,
    "idReleve" TEXT NOT NULL,
    "idUtilisateur" TEXT NOT NULL,
    "luLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lectures_releve_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "releves_soins_idSejour_creeLe_idx" ON "releves_soins"("idSejour", "creeLe");

-- CreateIndex
CREATE UNIQUE INDEX "releves_soins_idSejour_debutEquipe_key" ON "releves_soins"("idSejour", "debutEquipe");

-- CreateIndex
CREATE UNIQUE INDEX "lectures_releve_idReleve_idUtilisateur_key" ON "lectures_releve"("idReleve", "idUtilisateur");

-- AddForeignKey
ALTER TABLE "equipes_soins" ADD CONSTRAINT "equipes_soins_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "releves_soins" ADD CONSTRAINT "releves_soins_idSejour_fkey" FOREIGN KEY ("idSejour") REFERENCES "sejours"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lectures_releve" ADD CONSTRAINT "lectures_releve_idReleve_fkey" FOREIGN KEY ("idReleve") REFERENCES "releves_soins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Les heures des equipes : de 0 a 23, le jour avant la nuit.
ALTER TABLE "equipes_soins" ADD CONSTRAINT "equipes_soins_heures"
  CHECK ("debutJour" BETWEEN 0 AND 23 AND "debutNuit" BETWEEN 0 AND 23 AND "debutJour" < "debutNuit");

-- Une releve dit quelque chose, sans devenir un roman.
ALTER TABLE "releves_soins" ADD CONSTRAINT "releves_soins_texte"
  CHECK (char_length(btrim("texte")) BETWEEN 3 AND 2000);

-- Releves et lectures : en ajout seul.
CREATE OR REPLACE FUNCTION prevent_releve_soins_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'La releve et ses lectures sont en ajout seul : % est refuse.', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_releves_soins_immutable"
  BEFORE UPDATE OR DELETE ON "releves_soins"
  FOR EACH ROW EXECUTE FUNCTION prevent_releve_soins_mutation();

CREATE TRIGGER "trg_releves_soins_pas_de_troncature"
  BEFORE TRUNCATE ON "releves_soins"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_releve_soins_mutation();

CREATE TRIGGER "trg_lectures_releve_immutable"
  BEFORE UPDATE OR DELETE ON "lectures_releve"
  FOR EACH ROW EXECUTE FUNCTION prevent_releve_soins_mutation();

CREATE TRIGGER "trg_lectures_releve_pas_de_troncature"
  BEFORE TRUNCATE ON "lectures_releve"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_releve_soins_mutation();
