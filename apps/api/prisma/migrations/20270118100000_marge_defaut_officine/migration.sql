-- La marge par defaut passe des parametres de la plateforme a ceux de chaque pharmacie.
ALTER TABLE "seuils_stock" ADD COLUMN "margeDefautPct" INTEGER NOT NULL DEFAULT 15;
ALTER TABLE "seuils_stock" ADD CONSTRAINT "seuils_stock_marge_check" CHECK ("margeDefautPct" >= 0 AND "margeDefautPct" <= 200);
