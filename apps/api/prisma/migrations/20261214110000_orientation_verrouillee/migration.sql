-- Lot O2 (2026-12-05) : orientation verrouillee vers un medecin, et son historique.

-- CreateEnum
CREATE TYPE "TypeOrientation" AS ENUM ('ORIENTEE', 'CHANGEE', 'ANNULEE', 'PRISE', 'PASSEE');

-- CreateTable
CREATE TABLE "orientations_episode" (
    "id" TEXT NOT NULL,
    "type" "TypeOrientation" NOT NULL,
    "motif" TEXT,
    "service" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idEpisode" TEXT NOT NULL,
    "idMedecin" TEXT,
    "idPrecedent" TEXT,
    "idAuteur" TEXT NOT NULL,

    CONSTRAINT "orientations_episode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "orientations_episode_idEpisode_creeLe_idx" ON "orientations_episode"("idEpisode", "creeLe");

-- AddForeignKey
ALTER TABLE "orientations_episode" ADD CONSTRAINT "orientations_episode_idEpisode_fkey" FOREIGN KEY ("idEpisode") REFERENCES "episodes_soins"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orientations_episode" ADD CONSTRAINT "orientations_episode_idMedecin_fkey" FOREIGN KEY ("idMedecin") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orientations_episode" ADD CONSTRAINT "orientations_episode_idPrecedent_fkey" FOREIGN KEY ("idPrecedent") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orientations_episode" ADD CONSTRAINT "orientations_episode_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

