-- Lot T1 (2026-12-11) : la demande de teleconsultation.
--
-- Le patient choisit « Au cabinet » ou « En ligne ». Les demandes deja en
-- base restent au cabinet (valeur par defaut). Une demande en ligne porte
-- une preparation : des reponses fermees, le resultat du test de l'appareil,
-- le conseil calcule par le serveur et la version des conditions acceptee.
--
-- Rien d'autre : ni signe d'urgence (une demande arretee n'existe pas), ni
-- image, ni son, ni mesure du test.

-- CreateEnum
CREATE TYPE "ModeConsultation" AS ENUM ('CABINET', 'EN_LIGNE');

-- CreateEnum
CREATE TYPE "AppareilTeleconsultation" AS ENUM ('ANDROID', 'IPHONE', 'ORDINATEUR_CAMERA', 'AUTRE');

-- CreateEnum
CREATE TYPE "ConnexionTeleconsultation" AS ENUM ('WIFI', 'RESEAU_4G', 'FAIBLE_OU_INCONNUE');

-- CreateEnum
CREATE TYPE "PeutMontrer" AS ENUM ('OUI', 'NON', 'SANS_OBJET');

-- CreateEnum
CREATE TYPE "ResultatTestAppareil" AS ENUM ('OK', 'CAMERA_KO', 'MICRO_KO', 'CONNEXION_FAIBLE', 'NON_FAIT');

-- AlterEnum
ALTER TYPE "ConsentScope" ADD VALUE 'TELECONSULTATION';

-- AlterTable
ALTER TABLE "demandes_rendez_vous" ADD COLUMN     "mode" "ModeConsultation" NOT NULL DEFAULT 'CABINET';

-- CreateTable
CREATE TABLE "preparations_teleconsultation" (
    "id" TEXT NOT NULL,
    "idDemande" TEXT NOT NULL,
    "appareil" "AppareilTeleconsultation" NOT NULL,
    "connexion" "ConnexionTeleconsultation" NOT NULL,
    "endroitCalme" BOOLEAN NOT NULL,
    "peutMontrer" "PeutMontrer" NOT NULL,
    "testAppareil" "ResultatTestAppareil" NOT NULL,
    "conseilCabinet" BOOLEAN NOT NULL,
    "idTexteConsentement" TEXT NOT NULL,
    "consentiLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preparations_teleconsultation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "preparations_teleconsultation_idDemande_key" ON "preparations_teleconsultation"("idDemande");

-- CreateIndex
CREATE INDEX "preparations_teleconsultation_idTexteConsentement_idx" ON "preparations_teleconsultation"("idTexteConsentement");

-- AddForeignKey
ALTER TABLE "preparations_teleconsultation" ADD CONSTRAINT "preparations_teleconsultation_idDemande_fkey" FOREIGN KEY ("idDemande") REFERENCES "demandes_rendez_vous"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preparations_teleconsultation" ADD CONSTRAINT "preparations_teleconsultation_idTexteConsentement_fkey" FOREIGN KEY ("idTexteConsentement") REFERENCES "textes_consentement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

