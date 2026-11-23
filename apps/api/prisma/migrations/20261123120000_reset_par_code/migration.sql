-- Mot de passe oublie : un code a 6 chiffres par courriel au lieu d'un lien.
-- Le jeton n'existe plus qu'apres le bon code : la colonne devient facultative.
ALTER TABLE "mot_de_passe_resets" ALTER COLUMN "tokenHash" DROP NOT NULL;
ALTER TABLE "mot_de_passe_resets" ADD COLUMN "codeHash" TEXT,
ADD COLUMN "tentatives" INTEGER NOT NULL DEFAULT 0;
