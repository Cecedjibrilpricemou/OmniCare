-- La suppression d'un compte ou d'une structure par le super administrateur
-- (2026-11-29).
--
-- Rien n'est efface : le compte ou la structure est ferme pour toujours, et
-- l'e-mail et le telephone du compte sont liberes pour une nouvelle
-- inscription. Ces colonnes disent qui a supprime, quand, et pourquoi.

ALTER TABLE "utilisateurs" ADD COLUMN "idSupprimePar" TEXT,
ADD COLUMN "motifSuppression" TEXT,
ADD COLUMN "supprimeLe" TIMESTAMP(3);

ALTER TABLE "structures" ADD COLUMN "idSupprimeePar" TEXT,
ADD COLUMN "motifSuppression" TEXT,
ADD COLUMN "supprimeeLe" TIMESTAMP(3);

ALTER TABLE "utilisateurs" ADD CONSTRAINT "utilisateurs_idSupprimePar_fkey" FOREIGN KEY ("idSupprimePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "structures" ADD CONSTRAINT "structures_idSupprimeePar_fkey" FOREIGN KEY ("idSupprimeePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Un compte supprime est ferme, porte son motif, et n'a plus d'e-mail : sans
-- cela, l'adresse resterait prise et la suppression n'aurait servi a rien.
ALTER TABLE "utilisateurs" ADD CONSTRAINT "utilisateurs_suppression_coherente"
  CHECK (
    "supprimeLe" IS NULL
    OR ("motifSuppression" IS NOT NULL AND "estActif" = false AND "email" IS NULL)
  );

-- Une structure supprimee est desactivee et porte son motif.
ALTER TABLE "structures" ADD CONSTRAINT "structures_suppression_coherente"
  CHECK (
    "supprimeeLe" IS NULL
    OR ("motifSuppression" IS NOT NULL AND "estActive" = false)
  );
