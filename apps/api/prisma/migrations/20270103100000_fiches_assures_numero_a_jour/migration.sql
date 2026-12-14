-- La fiche d'assure recopie le numero du patient, en chiffres nationaux.
-- Depuis fix/telephone-fiche-assure, elle suit le compte quand le patient
-- change de numero. Les patients qui en avaient change avant gardaient
-- l'ancien chez leur assureur : chaque fiche reprend le numero du compte.
--
-- Le numero national a une longueur fixe : on garde les derniers chiffres du
-- compte, autant que la fiche en avait. Aucune ligne n'est supprimee ; une
-- fiche deja juste n'est pas touchee, la migration peut se rejouer.
UPDATE "personnes_assurees" AS pa
SET "telephone" = RIGHT(REGEXP_REPLACE(u."telephone", '[^0-9]', '', 'g'), LENGTH(pa."telephone")),
    "modifieLe" = NOW()
FROM "patients" AS p
JOIN "utilisateurs" AS u ON u."id" = p."idUtilisateur"
WHERE pa."idPatient" = p."id"
  -- Un compte supprime porte `supprime-<id>` : ce n'est pas un numero.
  AND u."supprimeLe" IS NULL
  AND u."telephone" NOT LIKE 'supprime-%'
  AND LENGTH(pa."telephone") > 0
  AND LENGTH(REGEXP_REPLACE(u."telephone", '[^0-9]', '', 'g')) >= LENGTH(pa."telephone")
  AND RIGHT(REGEXP_REPLACE(u."telephone", '[^0-9]', '', 'g'), LENGTH(pa."telephone")) <> pa."telephone";
