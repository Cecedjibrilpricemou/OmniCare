-- A2 (2026-12-26) : chaque pharmacie declare elle-meme ses gardes.

ALTER TYPE "TypeNotification" ADD VALUE 'RAPPEL_GARDE';

CREATE TABLE "gardes_pharmacie" (
    "id" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3) NOT NULL,
    "idDeclarePar" TEXT NOT NULL,
    "finPrevue" TIMESTAMP(3),
    "motifFinAnticipee" TEXT,
    "idFiniePar" TEXT,
    "rappelEnvoyeLe" TIMESTAMP(3),
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifieLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gardes_pharmacie_pkey" PRIMARY KEY ("id"),
    -- Une garde finit apres son debut. 72 heures au plus pour la garde prevue ;
    -- une garde finie plus tot ne peut que raccourcir.
    CONSTRAINT "gardes_pharmacie_duree_check" CHECK (
        "fin" > "debut"
        AND COALESCE("finPrevue", "fin") <= "debut" + INTERVAL '72 hours'
    ),
    -- Finie plus tot : la fin prevue, le motif et l auteur vont ensemble.
    CONSTRAINT "gardes_pharmacie_fin_anticipee_check" CHECK (
        ("finPrevue" IS NULL AND "motifFinAnticipee" IS NULL AND "idFiniePar" IS NULL)
        OR ("finPrevue" IS NOT NULL AND "motifFinAnticipee" IS NOT NULL AND "idFiniePar" IS NOT NULL AND "fin" <= "finPrevue")
    )
);

CREATE INDEX "gardes_pharmacie_idStructure_debut_idx" ON "gardes_pharmacie"("idStructure", "debut");
CREATE INDEX "gardes_pharmacie_debut_fin_idx" ON "gardes_pharmacie"("debut", "fin");

ALTER TABLE "gardes_pharmacie" ADD CONSTRAINT "gardes_pharmacie_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "gardes_pharmacie" ADD CONSTRAINT "gardes_pharmacie_idDeclarePar_fkey" FOREIGN KEY ("idDeclarePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gardes_pharmacie" ADD CONSTRAINT "gardes_pharmacie_idFiniePar_fkey" FOREIGN KEY ("idFiniePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
