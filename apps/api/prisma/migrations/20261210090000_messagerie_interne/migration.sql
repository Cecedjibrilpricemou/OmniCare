-- Messagerie interne d'une structure, 2026-12-05 : conversations a deux et
-- fil d'equipe. Le texte des messages est chiffre par l'application.
-- CreateEnum
CREATE TYPE "TypeConversation" AS ENUM ('DIRECTE', 'EQUIPE');

-- CreateTable
CREATE TABLE "conversations" (
    "id" TEXT NOT NULL,
    "type" "TypeConversation" NOT NULL,
    "cle" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "dernierMessageLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "participants_conversation" (
    "idConversation" TEXT NOT NULL,
    "idUtilisateur" TEXT NOT NULL,
    "luJusquA" TIMESTAMP(3),
    "ajouteLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "participants_conversation_pkey" PRIMARY KEY ("idConversation","idUtilisateur")
);

-- CreateTable
CREATE TABLE "messages_internes" (
    "id" TEXT NOT NULL,
    "idConversation" TEXT NOT NULL,
    "idExpediteur" TEXT NOT NULL,
    "contenu" TEXT NOT NULL,
    "envoyeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_internes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "conversations_cle_key" ON "conversations"("cle");

-- CreateIndex
CREATE INDEX "conversations_idStructure_type_idx" ON "conversations"("idStructure", "type");

-- CreateIndex
CREATE INDEX "participants_conversation_idUtilisateur_idx" ON "participants_conversation"("idUtilisateur");

-- CreateIndex
CREATE INDEX "messages_internes_idConversation_envoyeLe_idx" ON "messages_internes"("idConversation", "envoyeLe");

-- CreateIndex
CREATE INDEX "messages_internes_idExpediteur_idx" ON "messages_internes"("idExpediteur");

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participants_conversation" ADD CONSTRAINT "participants_conversation_idConversation_fkey" FOREIGN KEY ("idConversation") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participants_conversation" ADD CONSTRAINT "participants_conversation_idUtilisateur_fkey" FOREIGN KEY ("idUtilisateur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages_internes" ADD CONSTRAINT "messages_internes_idConversation_fkey" FOREIGN KEY ("idConversation") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages_internes" ADD CONSTRAINT "messages_internes_idExpediteur_fkey" FOREIGN KEY ("idExpediteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

