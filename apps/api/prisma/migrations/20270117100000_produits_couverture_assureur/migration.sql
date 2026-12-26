-- La couverture d'un produit precis par une compagnie d'assurance.
CREATE TABLE "produits_couverture_assureur" (
    "id" TEXT NOT NULL,
    "exclu" BOOLEAN NOT NULL,
    "tauxPourcent" INTEGER,
    "motif" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    "idCreePar" TEXT,
    "idAssureur" TEXT NOT NULL,
    "idMedicament" TEXT NOT NULL,
    CONSTRAINT "produits_couverture_assureur_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "produits_couverture_assureur_taux_check" CHECK ("tauxPourcent" IS NULL OR ("tauxPourcent" >= 0 AND "tauxPourcent" <= 100))
);
CREATE UNIQUE INDEX "produits_couverture_assureur_idAssureur_idMedicament_key" ON "produits_couverture_assureur"("idAssureur", "idMedicament");
CREATE INDEX "produits_couverture_assureur_idMedicament_idx" ON "produits_couverture_assureur"("idMedicament");
ALTER TABLE "produits_couverture_assureur" ADD CONSTRAINT "produits_couverture_assureur_idAssureur_fkey" FOREIGN KEY ("idAssureur") REFERENCES "assureurs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "produits_couverture_assureur" ADD CONSTRAINT "produits_couverture_assureur_idMedicament_fkey" FOREIGN KEY ("idMedicament") REFERENCES "medicaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
