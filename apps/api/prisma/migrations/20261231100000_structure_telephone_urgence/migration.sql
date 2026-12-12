-- 2026-12-12 : le numero d'urgence de la structure, joignable 24 h/24.
-- Pose par son responsable dans le profil de la structure. Montre au
-- patient qui signale un signe d'urgence avant une consultation en ligne,
-- si c'est sa structure par defaut. Vide : rien n'est montre.

-- AlterTable
ALTER TABLE "structures" ADD COLUMN "telephoneUrgence" TEXT;
