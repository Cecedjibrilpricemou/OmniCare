-- Lot M6b (2026-12-06) : messages vocaux dans la messagerie interne.

-- AlterEnum
ALTER TYPE "GenreFichier" ADD VALUE 'VOCAL';

-- AlterTable
ALTER TABLE "fichiers_messages" ADD COLUMN     "duree" INTEGER;
