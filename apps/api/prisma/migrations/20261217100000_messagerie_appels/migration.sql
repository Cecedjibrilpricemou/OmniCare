-- Lot M7 (2026-12-06) : la trace des appels audio et video de la messagerie.

-- CreateEnum
CREATE TYPE "IssueAppel" AS ENUM ('TERMINE', 'MANQUE');

-- CreateTable
CREATE TABLE "appels_messages" (
    "id" TEXT NOT NULL,
    "idMessage" TEXT NOT NULL,
    "video" BOOLEAN NOT NULL,
    "issue" "IssueAppel" NOT NULL,
    "duree" INTEGER,

    CONSTRAINT "appels_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appels_messages_idMessage_key" ON "appels_messages"("idMessage");

-- AddForeignKey
ALTER TABLE "appels_messages" ADD CONSTRAINT "appels_messages_idMessage_fkey" FOREIGN KEY ("idMessage") REFERENCES "messages_internes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

