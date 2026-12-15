-- 2026-12-15 (lot B des parametres) : ce que la structure recoit par
-- courriel, au choix de son responsable. Une table vide : chaque structure
-- garde l'alerte du message du public, et rien d'autre, tant que son
-- responsable ne change rien.

-- CreateTable
CREATE TABLE "notifications_structure" (
    "idStructure" TEXT NOT NULL,
    "messagesPublic" BOOLEAN NOT NULL DEFAULT true,
    "demandesRendezVous" BOOLEAN NOT NULL DEFAULT false,
    "ecartsCaisse" BOOLEAN NOT NULL DEFAULT false,
    "resumeStock" BOOLEAN NOT NULL DEFAULT false,
    "resumeStockEnvoyeLe" TIMESTAMP(3),
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "idModifiePar" TEXT,

    CONSTRAINT "notifications_structure_pkey" PRIMARY KEY ("idStructure")
);

-- CreateIndex
CREATE INDEX "notifications_structure_resumeStock_idx" ON "notifications_structure"("resumeStock");

-- AddForeignKey
ALTER TABLE "notifications_structure" ADD CONSTRAINT "notifications_structure_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;
