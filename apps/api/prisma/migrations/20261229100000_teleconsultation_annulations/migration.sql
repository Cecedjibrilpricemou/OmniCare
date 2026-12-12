-- Lot T6 (2026-12-12) : absences, retards et annulations des seances en ligne.
--
-- Chaque clinique pose sa regle d'annulation : delai sans frais (2 h par
-- defaut, 0 a 72 h) et pourcentage rendu apres ce delai ou en cas d'absence
-- (0 % par defaut). La regle est figee sur la seance a l'acceptation, comme
-- le prix : celle que le patient voit avant de payer est celle qui s'applique.
--
-- Les remboursements a faire vont a l'administration de la plateforme (le
-- compte Chap Chap Pay est celui de la plateforme). Jamais deux
-- remboursements pour le meme argent : au plus un d'annulation ou d'absence
-- par seance, au plus un par paiement (un paiement confirme trop tard, rendu
-- en entier). Jamais plus que ce qui a ete paye. Aucun texte medical.

-- CreateEnum
CREATE TYPE "OrigineAnnulationSeance" AS ENUM ('PATIENT', 'CLINIQUE');

-- CreateEnum
CREATE TYPE "MotifAnnulationSeance" AS ENUM ('MEDECIN_INDISPONIBLE', 'PROBLEME_TECHNIQUE', 'FERMETURE', 'AUTRE');

-- CreateEnum
CREATE TYPE "ChoixApresAnnulation" AS ENUM ('REMBOURSEMENT', 'REPROGRAMMATION');

-- CreateEnum
CREATE TYPE "RaisonRemboursementSeance" AS ENUM ('ANNULATION_PATIENT', 'ANNULATION_TARDIVE', 'ABSENCE', 'ANNULATION_CLINIQUE', 'PAIEMENT_TARDIF');

-- CreateEnum
CREATE TYPE "StatutRemboursementSeance" AS ENUM ('A_FAIRE', 'REMBOURSE');

-- AlterTable
ALTER TABLE "rendez_vous" ADD COLUMN     "absentLe" TIMESTAMP(3),
ADD COLUMN     "annuleeLe" TIMESTAMP(3),
ADD COLUMN     "autreHeureDemandeeLe" TIMESTAMP(3),
ADD COLUMN     "choixLe" TIMESTAMP(3),
ADD COLUMN     "choixPatient" "ChoixApresAnnulation",
ADD COLUMN     "delaiAnnulationHeures" INTEGER,
ADD COLUMN     "idAnnuleePar" TEXT,
ADD COLUMN     "motifAnnulation" "MotifAnnulationSeance",
ADD COLUMN     "origineAnnulation" "OrigineAnnulationSeance",
ADD COLUMN     "remboursementTardifPourcent" INTEGER;

-- AlterTable
ALTER TABLE "regles_teleconsultation" ADD COLUMN     "delaiAnnulationHeures" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "remboursementTardifPourcent" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "remboursements_seance" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "idRendezVous" TEXT NOT NULL,
    "idEncaissement" TEXT,
    "idFacture" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "payeGnf" INTEGER NOT NULL,
    "pourcentage" INTEGER NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "raison" "RaisonRemboursementSeance" NOT NULL,
    "statut" "StatutRemboursementSeance" NOT NULL DEFAULT 'A_FAIRE',
    "referencePaiement" TEXT,
    "numeroPayeur" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rembourseLe" TIMESTAMP(3),
    "idRemboursePar" TEXT,
    "referenceRemboursement" TEXT,
    "deduitDuReversementLe" TIMESTAMP(3),

    CONSTRAINT "remboursements_seance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "remboursements_seance_numero_key" ON "remboursements_seance"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "remboursements_seance_idEncaissement_key" ON "remboursements_seance"("idEncaissement");

-- CreateIndex
CREATE INDEX "remboursements_seance_statut_creeLe_idx" ON "remboursements_seance"("statut", "creeLe");

-- CreateIndex
CREATE INDEX "remboursements_seance_idStructure_creeLe_idx" ON "remboursements_seance"("idStructure", "creeLe");

-- CreateIndex
CREATE INDEX "remboursements_seance_idFacture_idx" ON "remboursements_seance"("idFacture");

-- CreateIndex
CREATE INDEX "remboursements_seance_idRendezVous_idx" ON "remboursements_seance"("idRendezVous");

-- AddForeignKey
ALTER TABLE "remboursements_seance" ADD CONSTRAINT "remboursements_seance_idRendezVous_fkey" FOREIGN KEY ("idRendezVous") REFERENCES "rendez_vous"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remboursements_seance" ADD CONSTRAINT "remboursements_seance_idEncaissement_fkey" FOREIGN KEY ("idEncaissement") REFERENCES "encaissements_visite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "remboursements_seance" ADD CONSTRAINT "remboursements_seance_idFacture_fkey" FOREIGN KEY ("idFacture") REFERENCES "factures_visite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Les bornes, tenues par la base.
ALTER TABLE "regles_teleconsultation" ADD CONSTRAINT "regles_teleconsultation_delai_annulation_check" CHECK ("delaiAnnulationHeures" BETWEEN 0 AND 72);
ALTER TABLE "regles_teleconsultation" ADD CONSTRAINT "regles_teleconsultation_remboursement_tardif_check" CHECK ("remboursementTardifPourcent" BETWEEN 0 AND 100);
ALTER TABLE "rendez_vous" ADD CONSTRAINT "rendez_vous_delai_annulation_check" CHECK ("delaiAnnulationHeures" IS NULL OR "delaiAnnulationHeures" BETWEEN 0 AND 72);
ALTER TABLE "rendez_vous" ADD CONSTRAINT "rendez_vous_remboursement_tardif_check" CHECK ("remboursementTardifPourcent" IS NULL OR "remboursementTardifPourcent" BETWEEN 0 AND 100);
ALTER TABLE "remboursements_seance" ADD CONSTRAINT "remboursements_seance_montant_check" CHECK ("montantGnf" > 0 AND "montantGnf" <= "payeGnf");
ALTER TABLE "remboursements_seance" ADD CONSTRAINT "remboursements_seance_pourcentage_check" CHECK ("pourcentage" BETWEEN 0 AND 100);
-- Un paiement tardif est rendu en entier et nomme son paiement ; les autres
-- raisons portent sur la seance, pas sur un paiement.
ALTER TABLE "remboursements_seance" ADD CONSTRAINT "remboursements_seance_paiement_tardif_check" CHECK (
  ("raison" = 'PAIEMENT_TARDIF' AND "idEncaissement" IS NOT NULL AND "pourcentage" = 100 AND "montantGnf" = "payeGnf")
  OR ("raison" <> 'PAIEMENT_TARDIF' AND "idEncaissement" IS NULL)
);

-- Au plus un remboursement d'annulation ou d'absence par seance.
CREATE UNIQUE INDEX "remboursements_seance_un_par_seance" ON "remboursements_seance"("idRendezVous") WHERE "raison" <> 'PAIEMENT_TARDIF';

-- Les seances en ligne deja fixees prennent la regle actuelle de leur clinique.
UPDATE "rendez_vous" AS r
SET "delaiAnnulationHeures" = rt."delaiAnnulationHeures",
    "remboursementTardifPourcent" = rt."remboursementTardifPourcent"
FROM "episodes_soins" AS e
JOIN "regles_teleconsultation" AS rt ON rt."idStructure" = e."idStructure"
WHERE r."idEpisode" = e."id" AND r."mode" = 'EN_LIGNE' AND r."delaiAnnulationHeures" IS NULL;
