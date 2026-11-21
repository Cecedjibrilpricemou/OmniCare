-- La photo du responsable d'une assurance (2026-11-21) est une image, pas un
-- PDF. Le CHECK n'acceptait que « .pdf » : avec le controle du service,
-- toute creation de compagnie echouait sur « Pièce introuvable ».
--
-- La regle reste la meme : un nom sans chemin, qui ne peut pas sortir du
-- dossier prive. Seules les extensions s'elargissent, aux images de la photo.
ALTER TABLE "pieces_agrement" DROP CONSTRAINT "pieces_agrement_fichier_sans_chemin";
ALTER TABLE "pieces_agrement" ADD CONSTRAINT "pieces_agrement_fichier_sans_chemin"
    CHECK ("fichier" ~ '^[A-Za-z0-9_-]+\.(pdf|jpg|png)$');
