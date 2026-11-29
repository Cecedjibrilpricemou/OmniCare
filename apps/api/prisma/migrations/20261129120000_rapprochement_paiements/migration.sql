-- Le rapprochement quotidien des paiements avec la passerelle (EF-08-08).
-- La facture garde son operation pour de bon ; les jours rapproches et les
-- ecarts trouves ont leur table.
-- CreateEnum
CREATE TYPE "TypeEcartPaiement" AS ENUM ('PAYE_SANS_OPERATEUR', 'ENCAISSE_NON_ENREGISTRE', 'ENCAISSE_ANNULE', 'MONTANT_DIFFERENT', 'ILLISIBLE');

-- AlterEnum
ALTER TYPE "TypeNotification" ADD VALUE 'ECART_PAIEMENT';


-- AlterTable
ALTER TABLE "factures" ADD COLUMN     "idOperation" TEXT;

-- CreateTable
CREATE TABLE "rapprochements_jour" (
    "id" TEXT NOT NULL,
    "jour" DATE NOT NULL,
    "commenceLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "termineLe" TIMESTAMP(3),
    "lues" INTEGER NOT NULL DEFAULT 0,
    "ecarts" INTEGER NOT NULL DEFAULT 0,
    "corriges" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rapprochements_jour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ecarts_paiement" (
    "id" TEXT NOT NULL,
    "jour" DATE NOT NULL,
    "type" "TypeEcartPaiement" NOT NULL,
    "idOperation" TEXT NOT NULL,
    "montantAttenduGnf" INTEGER NOT NULL,
    "montantOperateurGnf" INTEGER,
    "statutPlateforme" TEXT NOT NULL,
    "statutOperateur" TEXT,
    "detail" TEXT NOT NULL,
    "corrigeAuto" BOOLEAN NOT NULL DEFAULT false,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idFacture" TEXT,
    "idVente" TEXT,
    "idStructure" TEXT,
    "traiteLe" TIMESTAMP(3),
    "noteTraitement" TEXT,
    "idTraitePar" TEXT,

    CONSTRAINT "ecarts_paiement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rapprochements_jour_jour_key" ON "rapprochements_jour"("jour");

-- CreateIndex
CREATE INDEX "ecarts_paiement_traiteLe_jour_idx" ON "ecarts_paiement"("traiteLe", "jour");

-- CreateIndex
CREATE UNIQUE INDEX "ecarts_paiement_jour_idOperation_key" ON "ecarts_paiement"("jour", "idOperation");

-- CreateIndex
CREATE UNIQUE INDEX "factures_idOperation_key" ON "factures"("idOperation");

-- AddForeignKey
ALTER TABLE "ecarts_paiement" ADD CONSTRAINT "ecarts_paiement_idFacture_fkey" FOREIGN KEY ("idFacture") REFERENCES "factures"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecarts_paiement" ADD CONSTRAINT "ecarts_paiement_idVente_fkey" FOREIGN KEY ("idVente") REFERENCES "ventes_comptoir"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecarts_paiement" ADD CONSTRAINT "ecarts_paiement_idTraitePar_fkey" FOREIGN KEY ("idTraitePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Une facture pas encore payee porte encore son operation dans
-- referenceOperateur : on la recopie. Une facture payee y porte la reference
-- de la transaction, et son operation est perdue.
UPDATE "factures" SET "idOperation" = "referenceOperateur"
WHERE "statut" <> 'PAYEE' AND "referenceOperateur" IS NOT NULL;
