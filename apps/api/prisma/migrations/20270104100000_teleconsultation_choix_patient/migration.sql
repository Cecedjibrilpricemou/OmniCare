-- Lot T7 (2026-12-14) : la clinique coche ses consultations en ligne, et le
-- patient choisit la sienne, au prix qu'il voit.

-- Une consultation proposee en ligne par la clinique.
ALTER TABLE "actes_tarifes" ADD COLUMN     "proposeEnLigne" BOOLEAN NOT NULL DEFAULT false;

-- La consultation choisie par le patient, et le prix qu'il a vu.
ALTER TABLE "demandes_rendez_vous" ADD COLUMN     "idActeEnLigne" TEXT,
ADD COLUMN     "prixEnLigneGnf" INTEGER;

ALTER TABLE "demandes_rendez_vous" ADD CONSTRAINT "demandes_rendez_vous_idActeEnLigne_fkey" FOREIGN KEY ("idActeEnLigne") REFERENCES "actes_tarifes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Une clinique deja ouverte garde son offre : l'acte qu'elle avait choisi
-- devient sa premiere consultation en ligne. Rien n'est efface.
UPDATE "actes_tarifes" AS a
SET "proposeEnLigne" = true
FROM "regles_teleconsultation" AS r
WHERE r."idActe" = a."id";
