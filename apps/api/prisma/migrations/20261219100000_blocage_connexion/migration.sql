-- Securite S1b (2026-12-06) : blocage progressif apres des essais rates,
-- et un type de notification pour prevenir le titulaire.
ALTER TYPE "TypeNotification" ADD VALUE 'SECURITE_COMPTE';

ALTER TABLE "utilisateurs" ADD COLUMN     "bloqueJusquA" TIMESTAMP(3),
ADD COLUMN     "echecsConnexion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "niveauBlocage" INTEGER NOT NULL DEFAULT 0;
