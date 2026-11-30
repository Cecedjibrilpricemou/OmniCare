-- Le bon de remise d'une livraison (EF-10-06, 2026-11-30).
--
-- La pharmacie imprime un bon portant un QR code et un code a six chiffres,
-- et le remet au livreur avec le colis. Le patient le scanne depuis son
-- compte : c'est la preuve qu'il a recu sa commande. On ne garde que les
-- empreintes du jeton et du code.

ALTER TYPE "TypeNotification" ADD VALUE 'COMMANDE_RECUE';
ALTER TYPE "TypeNotification" ADD VALUE 'RECEPTION_PROBLEME';

ALTER TABLE "courses" ADD COLUMN "codeRemiseHash" TEXT,
ADD COLUMN "idReceptionConfirmeePar" TEXT,
ADD COLUMN "jetonRemiseHash" TEXT,
ADD COLUMN "motifReceptionPharmacie" TEXT,
ADD COLUMN "problemeReception" TEXT,
ADD COLUMN "problemeSignaleLe" TIMESTAMP(3),
ADD COLUMN "receptionConfirmeePar" TEXT,
ADD COLUMN "tentativesCodeRemise" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX "courses_jetonRemiseHash_key" ON "courses"("jetonRemiseHash");

ALTER TABLE "courses" ADD CONSTRAINT "courses_idReceptionConfirmeePar_fkey" FOREIGN KEY ("idReceptionConfirmeePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Une confirmation dit comment elle a ete faite ; quand c'est la pharmacie
-- qui confirme a la place du client, elle dit pourquoi.
ALTER TABLE "courses" ADD CONSTRAINT "courses_reception_coherente"
  CHECK (
    "receptionConfirmeePar" IS NULL
    OR "receptionConfirmeePar" IN ('QR', 'CODE', 'DECLARATION')
    OR ("receptionConfirmeePar" = 'PHARMACIE' AND "motifReceptionPharmacie" IS NOT NULL)
  );
