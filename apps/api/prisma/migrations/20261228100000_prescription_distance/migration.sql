-- Lot T5 (2026-12-12) : l'ordonnance a distance.
--
-- La liste nationale des medicaments qui ne se prescrivent pas en
-- consultation en ligne, tenue par l'administration nationale. Elle est vide
-- au depart : aucune ligne n'est inseree ici. Les produits reglementes
-- (medicaments."estReglemente") sont refuses a distance d'office, sans
-- figurer dans cette table.

-- CreateTable
CREATE TABLE "medicaments_interdits_distance" (
    "idMedicament" TEXT NOT NULL,
    "motif" TEXT NOT NULL,
    "idAjoutePar" TEXT NOT NULL,
    "ajouteLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medicaments_interdits_distance_pkey" PRIMARY KEY ("idMedicament")
);

-- AddForeignKey
ALTER TABLE "medicaments_interdits_distance" ADD CONSTRAINT "medicaments_interdits_distance_idMedicament_fkey" FOREIGN KEY ("idMedicament") REFERENCES "medicaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

