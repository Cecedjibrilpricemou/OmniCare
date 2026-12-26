-- Qui a cree ou change un acte en dernier (le detail va au journal d audit).
ALTER TABLE "actes_tarifes" ADD COLUMN "idModifiePar" TEXT;
