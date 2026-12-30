-- La connexion Google des patients (2026-12-30).
ALTER TABLE "utilisateurs" ADD COLUMN "googleSub" TEXT;
ALTER TABLE "utilisateurs" ADD COLUMN "motDePasseChoisi" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX "utilisateurs_googleSub_key" ON "utilisateurs"("googleSub");
