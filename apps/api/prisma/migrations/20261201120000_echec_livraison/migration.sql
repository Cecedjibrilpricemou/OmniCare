-- L'echec d'une livraison (EF-10-08, 2026-12-01).
--
-- Le livreur n'a pas pu remettre le colis (client absent, injoignable, refus,
-- adresse introuvable) : il le signale avec un motif. La pharmacie decide :
-- nouvelle tentative, ou retour du colis a la pharmacie.

CREATE TYPE "MotifEchecLivraison" AS ENUM ('ABSENT', 'INJOIGNABLE', 'REFUS', 'ADRESSE_INTROUVABLE', 'AUTRE');

ALTER TYPE "StatutCourse" ADD VALUE 'ECHEC_LIVRAISON';
ALTER TYPE "StatutCourse" ADD VALUE 'RETOURNEE';

ALTER TYPE "TypeNotification" ADD VALUE 'LIVRAISON_ECHEC';
ALTER TYPE "TypeNotification" ADD VALUE 'LIVRAISON_SUITE';

ALTER TABLE "courses" ADD COLUMN "detailEchec" TEXT,
ADD COLUMN "echecLe" TIMESTAMP(3),
ADD COLUMN "motifEchec" "MotifEchecLivraison",
ADD COLUMN "retourneeLe" TIMESTAMP(3),
ADD COLUMN "tentatives" INTEGER NOT NULL DEFAULT 1;

-- Un echec dit toujours pourquoi ; « autre » se precise.
ALTER TABLE "courses" ADD CONSTRAINT "courses_echec_motive"
  CHECK (
    "echecLe" IS NULL
    OR ("motifEchec" IS NOT NULL AND ("motifEchec" <> 'AUTRE' OR length(trim(coalesce("detailEchec", ''))) >= 5))
  );
