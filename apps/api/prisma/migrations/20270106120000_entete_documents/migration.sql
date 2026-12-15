-- 2026-12-15 (lot C des parametres) : l'en-tete des documents imprimes. Deux
-- mentions facultatives, au choix du responsable de la structure. Une table
-- vide : les documents restent tels quels tant que rien n'est saisi.

-- CreateTable
CREATE TABLE "entete_documents" (
    "idStructure" TEXT NOT NULL,
    "ligneSousNom" TEXT,
    "mentionPied" TEXT,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "idModifiePar" TEXT,

    CONSTRAINT "entete_documents_pkey" PRIMARY KEY ("idStructure")
);

-- AddForeignKey
ALTER TABLE "entete_documents" ADD CONSTRAINT "entete_documents_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;
