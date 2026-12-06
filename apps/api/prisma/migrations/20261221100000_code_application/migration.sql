-- Securite S1d (2026-12-06) : le code d application du back-office.

-- CreateEnum
CREATE TYPE "MethodeCodeConnexion" AS ENUM ('EMAIL', 'APPLICATION');

-- AlterTable
ALTER TABLE "auth_otp" ADD COLUMN     "methode" "MethodeCodeConnexion" NOT NULL DEFAULT 'EMAIL';

-- AlterTable
ALTER TABLE "utilisateurs" ADD COLUMN     "twoFaActiveLe" TIMESTAMP(3),
ADD COLUMN     "twoFaDernierPas" INTEGER;

-- CreateTable
CREATE TABLE "codes_secours" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "utiliseLe" TIMESTAMP(3),
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idUtilisateur" TEXT NOT NULL,

    CONSTRAINT "codes_secours_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "codes_secours_idUtilisateur_idx" ON "codes_secours"("idUtilisateur");

-- AddForeignKey
ALTER TABLE "codes_secours" ADD CONSTRAINT "codes_secours_idUtilisateur_fkey" FOREIGN KEY ("idUtilisateur") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Aucun code ne s en servait jusqu ici : tous les comptes partent de zero.
UPDATE "utilisateurs" SET "twoFaActive" = false, "twoFaSecret" = NULL;
