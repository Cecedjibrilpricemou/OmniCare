-- Securite S1c (2026-12-06) : appareils connectes et alerte de nouvelle connexion.
-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "ouverteLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Les sessions deja ouvertes : leur dernier renouvellement, faute de mieux.
UPDATE "sessions" SET "ouverteLe" = "creeLe";

-- CreateTable
CREATE TABLE "appareils_connus" (
    "id" TEXT NOT NULL,
    "jetonHash" TEXT NOT NULL,
    "libelle" TEXT,
    "premiereVue" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "derniereVue" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idUtilisateur" TEXT NOT NULL,

    CONSTRAINT "appareils_connus_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appareils_connus_idUtilisateur_jetonHash_key" ON "appareils_connus"("idUtilisateur", "jetonHash");

-- AddForeignKey
ALTER TABLE "appareils_connus" ADD CONSTRAINT "appareils_connus_idUtilisateur_fkey" FOREIGN KEY ("idUtilisateur") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
