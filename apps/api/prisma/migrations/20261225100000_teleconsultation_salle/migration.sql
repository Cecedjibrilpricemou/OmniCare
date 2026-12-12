-- Lot T3 (2026-12-12) : la salle d'attente de la consultation en ligne.
--
-- Le patient entre dans la salle de 5 minutes avant a 15 minutes apres
-- l'heure, si la seance est payee. Son clic note la presence. On garde
-- l'heure de sa premiere entree (il peut sortir et revenir) et s'il y est en
-- ce moment. L'accueil confirme la presence, ou la corrige : qui et quand.

-- AlterTable
ALTER TABLE "rendez_vous" ADD COLUMN     "dansLaSalle" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "entreSalleLe" TIMESTAMP(3),
ADD COLUMN     "idPresenceConfirmeePar" TEXT,
ADD COLUMN     "presenceConfirmeeLe" TIMESTAMP(3);

