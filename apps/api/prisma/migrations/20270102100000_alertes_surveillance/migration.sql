-- S7a : les alertes de surveillance envoyees par e-mail aux super
-- administrateurs. Une table nouvelle, vide, et un index : aucune donnee
-- existante n'est touchee.
CREATE TABLE "alertes_surveillance" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "etat" TEXT NOT NULL,
    "mesure" INTEGER,
    "seuil" INTEGER,
    "cle" TEXT,
    "details" JSONB,
    "nombreDestinataires" INTEGER NOT NULL DEFAULT 0,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alertes_surveillance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "alertes_surveillance_type_creeLe_idx" ON "alertes_surveillance"("type", "creeLe");

-- Les connexions echouees des 15 dernieres minutes, comptees toutes les 5 minutes.
CREATE INDEX "evenements_connexion_type_creeLe_idx" ON "evenements_connexion"("type", "creeLe");
