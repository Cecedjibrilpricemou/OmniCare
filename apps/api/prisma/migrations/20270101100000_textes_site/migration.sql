-- Les textes des ecrans, changes par le super-admin.
-- Une table nouvelle, vide : aucune donnee existante n'est touchee.
CREATE TABLE "textes_site" (
    "id" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "langue" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "valeur" TEXT,
    "origine" TEXT NOT NULL,
    "publieLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idPubliePar" TEXT,

    CONSTRAINT "textes_site_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "textes_site_cle_langue_version_key" ON "textes_site"("cle", "langue", "version");

ALTER TABLE "textes_site" ADD CONSTRAINT "textes_site_idPubliePar_fkey" FOREIGN KEY ("idPubliePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
