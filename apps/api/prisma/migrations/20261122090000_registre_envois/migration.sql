-- CreateEnum
CREATE TYPE "CanalEnvoi" AS ENUM ('SMS', 'EMAIL');

-- CreateEnum
CREATE TYPE "StatutEnvoi" AS ENUM ('ENVOYE', 'ECHEC', 'ABANDONNE');

-- CreateTable
CREATE TABLE "envois_sortants" (
    "id" TEXT NOT NULL,
    "canal" "CanalEnvoi" NOT NULL,
    "destinataire" TEXT NOT NULL,
    "sujet" TEXT,
    "contenu" TEXT,
    "sensible" BOOLEAN NOT NULL DEFAULT false,
    "statut" "StatutEnvoi" NOT NULL,
    "tentatives" INTEGER NOT NULL DEFAULT 1,
    "derniereErreur" TEXT,
    "prochaineTentativeLe" TIMESTAMP(3),
    "envoyeLe" TIMESTAMP(3),
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "envois_sortants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "envois_sortants_statut_prochaineTentativeLe_idx" ON "envois_sortants"("statut", "prochaineTentativeLe");

-- CreateIndex
CREATE INDEX "envois_sortants_creeLe_idx" ON "envois_sortants"("creeLe");
