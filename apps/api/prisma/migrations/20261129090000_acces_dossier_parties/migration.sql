-- Ce que le patient partage avec un medecin, partie par partie (EF-02-05).
-- Les accords existants valent tout, comme avant : la valeur par defaut les
-- remplit.

-- CreateEnum
CREATE TYPE "PartieDossier" AS ENUM ('FICHE', 'CONSULTATIONS', 'TRAITEMENTS', 'RESULTATS', 'VACCINATIONS');

-- AlterTable
ALTER TABLE "autorisations_acces_dossier" ADD COLUMN "parties" "PartieDossier"[] DEFAULT ARRAY['FICHE', 'CONSULTATIONS', 'TRAITEMENTS', 'RESULTATS', 'VACCINATIONS']::"PartieDossier"[];
