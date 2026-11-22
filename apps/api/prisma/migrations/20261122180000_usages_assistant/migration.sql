-- Les questions posees a l'assistant IA : qui, quand, combien de jetons.
-- Ni la question ni la reponse ne sont gardees (decision du 2026-11-22).

-- CreateTable
CREATE TABLE "usages_assistant" (
    "id" TEXT NOT NULL,
    "idUtilisateur" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "jetonsEntree" INTEGER NOT NULL DEFAULT 0,
    "jetonsSortie" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "usages_assistant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "usages_assistant_idUtilisateur_creeLe_idx" ON "usages_assistant"("idUtilisateur", "creeLe");

-- CreateIndex
CREATE INDEX "usages_assistant_creeLe_idx" ON "usages_assistant"("creeLe");

-- AddForeignKey
ALTER TABLE "usages_assistant" ADD CONSTRAINT "usages_assistant_idUtilisateur_fkey" FOREIGN KEY ("idUtilisateur") REFERENCES "utilisateurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
