-- Paiement avant consultation (2026-12-26) : un patient peut voir le medecin
-- sans avoir paye son ticket (urgence, enfant, personne agee...). La visite
-- garde le motif, son auteur et l'heure ; la facture reste due.
CREATE TYPE "MotifDispensePaiement" AS ENUM ('URGENCE', 'ENFANT', 'PERSONNE_AGEE', 'AUTRE');

ALTER TABLE "episodes_soins" ADD COLUMN "dispensePaiementMotif" "MotifDispensePaiement",
ADD COLUMN "dispensePaiementDetail" TEXT,
ADD COLUMN "dispensePaiementLe" TIMESTAMP(3),
ADD COLUMN "idDispensePaiementPar" TEXT;
