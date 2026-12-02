-- L'argent des cliniques, lot 3b : payer sur son telephone, ou en ligne (2026-12-03).
--
-- Un encaissement dit par ou l'argent arrive (guichet, demande sur le
-- telephone, en ligne) et s'il est confirme par l'operateur.

-- CreateEnum
CREATE TYPE "CanalEncaissement" AS ENUM ('GUICHET', 'TELEPHONE', 'EN_LIGNE');

-- CreateEnum
CREATE TYPE "StatutEncaissement" AS ENUM ('EN_ATTENTE', 'CONFIRME', 'ECHOUE');


-- AlterTable
ALTER TABLE "encaissements_visite" ADD COLUMN     "canal" "CanalEncaissement" NOT NULL DEFAULT 'GUICHET',
ADD COLUMN     "idOperation" TEXT,
ADD COLUMN     "numeroPayeur" TEXT,
ADD COLUMN     "statut" "StatutEncaissement" NOT NULL DEFAULT 'CONFIRME',
ADD COLUMN     "urlPaiement" TEXT,
ALTER COLUMN "idSession" DROP NOT NULL,
ALTER COLUMN "idCaissier" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "encaissements_visite_idOperation_key" ON "encaissements_visite"("idOperation");


-- La reference du SMS n'est exigee qu'au guichet : par telephone ou en ligne,
-- c'est l'operateur qui la donne, a la confirmation.
ALTER TABLE "encaissements_visite" DROP CONSTRAINT "encaissements_visite_reference_mobile";
ALTER TABLE "encaissements_visite" ADD CONSTRAINT "encaissements_visite_reference_mobile" CHECK ("modePaiement" = 'ESPECES' OR "canal" <> 'GUICHET' OR length(trim(coalesce("referenceTransaction", ''))) >= 4);
-- Au guichet comme par telephone, l'argent appartient a une caisse ; en ligne, a aucune.
ALTER TABLE "encaissements_visite" ADD CONSTRAINT "encaissements_visite_caisse" CHECK (("canal" = 'EN_LIGNE') = ("idSession" IS NULL));
