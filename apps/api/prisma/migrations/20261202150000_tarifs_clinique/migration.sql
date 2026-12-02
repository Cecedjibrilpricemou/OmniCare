-- L'argent des cliniques, lot 1 : les prix et les regles de caisse (2026-12-02).
--
-- L'administrateur de l'etablissement fixe le prix de chaque acte, et quand
-- et comment on paie. Personne d'autre ne touche a un prix.

CREATE TYPE "CategorieActe" AS ENUM ('CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE');

CREATE TABLE "actes_tarifes" (
    "id" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "categorie" "CategorieActe" NOT NULL,
    "specialite" TEXT,
    "prixGnf" INTEGER NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "actes_tarifes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "regles_caisse" (
    "idStructure" TEXT NOT NULL,
    "paiementAvantConsultation" BOOLEAN NOT NULL DEFAULT true,
    "modesAcceptes" "ModePaiement"[] DEFAULT ARRAY['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO']::"ModePaiement"[],
    "plafondRemisePourcent" INTEGER NOT NULL DEFAULT 0,
    "modifieLe" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "regles_caisse_pkey" PRIMARY KEY ("idStructure")
);

CREATE INDEX "actes_tarifes_idStructure_actif_idx" ON "actes_tarifes"("idStructure", "actif");
CREATE UNIQUE INDEX "actes_tarifes_idStructure_libelle_key" ON "actes_tarifes"("idStructure", "libelle");

ALTER TABLE "actes_tarifes" ADD CONSTRAINT "actes_tarifes_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "regles_caisse" ADD CONSTRAINT "regles_caisse_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un acte a un prix ; une remise est un pourcentage ; on accepte au moins un mode.
ALTER TABLE "actes_tarifes" ADD CONSTRAINT "actes_tarifes_prix_positif" CHECK ("prixGnf" > 0);
ALTER TABLE "regles_caisse" ADD CONSTRAINT "regles_caisse_plafond_borne" CHECK ("plafondRemisePourcent" BETWEEN 0 AND 100);
ALTER TABLE "regles_caisse" ADD CONSTRAINT "regles_caisse_un_mode" CHECK (cardinality("modesAcceptes") >= 1);
