-- PH3 : les entrees et sorties d'especes hors des ventes.
ALTER TYPE "TypeNotification" ADD VALUE IF NOT EXISTS 'SORTIE_CAISSE';

CREATE TYPE "SensMouvementCaisse" AS ENUM ('ENTREE', 'SORTIE');
CREATE TYPE "NatureMouvementCaisse" AS ENUM ('APPORT_MONNAIE', 'VERSEMENT_BANQUE', 'PETITE_DEPENSE', 'AUTRE');
CREATE TYPE "StatutMouvementCaisse" AS ENUM ('VALIDE', 'EN_ATTENTE', 'REFUSE');

CREATE TABLE "mouvements_caisse" (
    "id" TEXT NOT NULL,
    "sens" "SensMouvementCaisse" NOT NULL,
    "nature" "NatureMouvementCaisse" NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "motif" TEXT NOT NULL,
    "statut" "StatutMouvementCaisse" NOT NULL DEFAULT 'VALIDE',
    "motifRefus" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decideLe" TIMESTAMP(3),
    "idSession" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "idAuteur" TEXT NOT NULL,
    "idDecidePar" TEXT,
    CONSTRAINT "mouvements_caisse_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "mouvements_caisse_montant_check" CHECK ("montantGnf" > 0 AND "montantGnf" <= 2000000000),
    -- Seule une sortie peut attendre un accord ; une entree est toujours valide.
    CONSTRAINT "mouvements_caisse_statut_check" CHECK ("sens" = 'SORTIE' OR "statut" = 'VALIDE')
);

CREATE INDEX "mouvements_caisse_idSession_idx" ON "mouvements_caisse"("idSession");
CREATE INDEX "mouvements_caisse_idStructure_statut_idx" ON "mouvements_caisse"("idStructure", "statut");

ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_idSession_fkey" FOREIGN KEY ("idSession") REFERENCES "sessions_caisse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mouvements_caisse" ADD CONSTRAINT "mouvements_caisse_idDecidePar_fkey" FOREIGN KEY ("idDecidePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
