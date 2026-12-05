-- Messagerie, lot 5 (2026-12-05) : coches de reception, mentions, suppression.

-- AlterTable
ALTER TABLE "messages_internes" ADD COLUMN     "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "supprimeLe" TIMESTAMP(3),
ADD COLUMN     "supprimePar" TEXT;

-- AlterTable
ALTER TABLE "participants_conversation" ADD COLUMN     "recuJusquA" TIMESTAMP(3);
