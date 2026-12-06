-- Lot M6a (2026-12-06) : fichiers joints dans la messagerie interne.

-- CreateEnum
CREATE TYPE "GenreFichier" AS ENUM ('IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT');

-- CreateTable
CREATE TABLE "fichiers_messages" (
    "id" TEXT NOT NULL,
    "idMessage" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "genre" "GenreFichier" NOT NULL,
    "taille" INTEGER NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fichiers_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fichiers_messages_idMessage_key" ON "fichiers_messages"("idMessage");

-- AddForeignKey
ALTER TABLE "fichiers_messages" ADD CONSTRAINT "fichiers_messages_idMessage_fkey" FOREIGN KEY ("idMessage") REFERENCES "messages_internes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

