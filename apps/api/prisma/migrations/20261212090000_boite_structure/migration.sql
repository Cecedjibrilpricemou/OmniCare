-- Boite de la structure (messagerie, lot 3, 2026-12-05) : ce que le public
-- ecrit a une structure, et les reponses de l equipe. Les textes sont
-- chiffres par l application (message, contenu).

-- CreateTable
CREATE TABLE "messages_structure" (
    "id" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "sujet" TEXT,
    "message" TEXT NOT NULL,
    "luLe" TIMESTAMP(3),
    "archiveLe" TIMESTAMP(3),
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_structure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reponses_message_structure" (
    "id" TEXT NOT NULL,
    "idMessage" TEXT NOT NULL,
    "idAuteur" TEXT NOT NULL,
    "contenu" TEXT NOT NULL,
    "envoyeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reponses_message_structure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "messages_structure_idStructure_archiveLe_creeLe_idx" ON "messages_structure"("idStructure", "archiveLe", "creeLe");

-- CreateIndex
CREATE INDEX "messages_structure_idStructure_luLe_idx" ON "messages_structure"("idStructure", "luLe");

-- CreateIndex
CREATE INDEX "reponses_message_structure_idMessage_envoyeLe_idx" ON "reponses_message_structure"("idMessage", "envoyeLe");

-- CreateIndex
CREATE INDEX "reponses_message_structure_idAuteur_idx" ON "reponses_message_structure"("idAuteur");

-- AddForeignKey
ALTER TABLE "messages_structure" ADD CONSTRAINT "messages_structure_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reponses_message_structure" ADD CONSTRAINT "reponses_message_structure_idMessage_fkey" FOREIGN KEY ("idMessage") REFERENCES "messages_structure"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reponses_message_structure" ADD CONSTRAINT "reponses_message_structure_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

