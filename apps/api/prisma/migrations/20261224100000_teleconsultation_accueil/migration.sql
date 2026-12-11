-- Lot T2 (2026-12-11) : l'accueil accepte les demandes en ligne.
--
-- Chaque clinique choisit de proposer la teleconsultation, avec l'acte
-- tarife (categorie CONSULTATION) facture a l'acceptation et la duree d'une
-- seance (10 a 60 minutes, 20 par defaut). Seul le responsable de la
-- clinique change ces regles ; chaque changement va au journal d'audit.
-- Le rendez-vous garde son mode (CABINET par defaut pour l'existant) et
-- note le rappel envoye une heure avant la seance.

-- AlterTable
ALTER TABLE "rendez_vous" ADD COLUMN     "dureeMinutes" INTEGER,
ADD COLUMN     "mode" "ModeConsultation" NOT NULL DEFAULT 'CABINET',
ADD COLUMN     "rappel1h" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "regles_teleconsultation" (
    "idStructure" TEXT NOT NULL,
    "proposee" BOOLEAN NOT NULL DEFAULT false,
    "idActe" TEXT,
    "dureeMinutes" INTEGER NOT NULL DEFAULT 20,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "idModifiePar" TEXT,

    CONSTRAINT "regles_teleconsultation_pkey" PRIMARY KEY ("idStructure")
);

-- CreateIndex
CREATE INDEX "regles_teleconsultation_idActe_idx" ON "regles_teleconsultation"("idActe");

-- AddForeignKey
ALTER TABLE "regles_teleconsultation" ADD CONSTRAINT "regles_teleconsultation_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regles_teleconsultation" ADD CONSTRAINT "regles_teleconsultation_idActe_fkey" FOREIGN KEY ("idActe") REFERENCES "actes_tarifes"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Duree d'une seance : entre 10 et 60 minutes.
ALTER TABLE "regles_teleconsultation" ADD CONSTRAINT "regles_teleconsultation_duree_check" CHECK ("dureeMinutes" BETWEEN 10 AND 60);
