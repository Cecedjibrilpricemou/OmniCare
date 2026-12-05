-- Messagerie, lot 2 (2026-12-05) : les anciens messages des medecins passent
-- dans la messagerie interne. Une conversation a deux par paire, avec ses
-- messages copies tels quels : le texte reste chiffre (meme cle, meme
-- format), il n'est jamais dechiffre ici. La table "messages" n'est ni videe
-- ni supprimee.
--
-- La cle d'une paire suit le code (ids tries, ordre binaire) : "C" impose cet
-- ordre quelle que soit la collation de la base.
-- Une paire dont aucun des deux n'a de structure n'a pas de fil ou se ranger :
-- ses messages restent dans l'ancienne table.

WITH structure_de AS (
  SELECT u."id",
         COALESCE(u."idStructure", pm."idStructure", pp."idStructure", pa."idStructure") AS "idStructure"
  FROM "utilisateurs" u
  LEFT JOIN "profils_medecin" pm ON pm."idUtilisateur" = u."id"
  LEFT JOIN "profils_pharmacien" pp ON pp."idUtilisateur" = u."id"
  LEFT JOIN "profils_asc" pa ON pa."idUtilisateur" = u."id"
),
paires AS (
  SELECT LEAST(m."idExpediteur" COLLATE "C", m."idDestinataire" COLLATE "C") AS a,
         GREATEST(m."idExpediteur" COLLATE "C", m."idDestinataire" COLLATE "C") AS b,
         MIN(m."envoyeLe") AS debut,
         MAX(m."envoyeLe") AS fin,
         -- La structure de qui a ecrit le premier : le repere de l'equipe.
         (ARRAY_AGG(m."idExpediteur" ORDER BY m."envoyeLe"))[1] AS premier
  FROM "messages" m
  WHERE m."idExpediteur" <> m."idDestinataire"
  GROUP BY 1, 2
)
INSERT INTO "conversations" ("id", "type", "cle", "idStructure", "dernierMessageLe", "creeLe")
SELECT 'mig' || md5(p.a || ':' || p.b), 'DIRECTE', 'D:' || p.a || ':' || p.b,
       COALESCE(sp."idStructure", sa."idStructure", sb."idStructure"), p.fin, p.debut
FROM paires p
LEFT JOIN structure_de sp ON sp."id" = p.premier
LEFT JOIN structure_de sa ON sa."id" = p.a
LEFT JOIN structure_de sb ON sb."id" = p.b
WHERE COALESCE(sp."idStructure", sa."idStructure", sb."idStructure") IS NOT NULL
ON CONFLICT ("cle") DO NOTHING;

-- Les deux participants. Lu jusqu'a : juste avant son premier message non lu,
-- sinon jusqu'au dernier message de la paire.
INSERT INTO "participants_conversation" ("idConversation", "idUtilisateur", "luJusquA", "ajouteLe")
SELECT c."id", x."idUtilisateur",
       COALESCE(
         (SELECT MIN(m."envoyeLe") - INTERVAL '1 millisecond' FROM "messages" m
           WHERE m."idDestinataire" = x."idUtilisateur" AND m."lu" = false
             AND m."idExpediteur" = x."autre"),
         c."dernierMessageLe"),
       c."creeLe"
FROM "conversations" c
CROSS JOIN LATERAL (VALUES
  (split_part(c."cle", ':', 2), split_part(c."cle", ':', 3)),
  (split_part(c."cle", ':', 3), split_part(c."cle", ':', 2))
) AS x("idUtilisateur", "autre")
WHERE c."id" LIKE 'mig%' AND c."type" = 'DIRECTE'
ON CONFLICT ("idConversation", "idUtilisateur") DO NOTHING;

-- Les messages, copies chiffres.
INSERT INTO "messages_internes" ("id", "idConversation", "idExpediteur", "contenu", "envoyeLe")
SELECT 'mig' || m."id", c."id", m."idExpediteur", m."contenu", m."envoyeLe"
FROM "messages" m
JOIN "conversations" c
  ON c."cle" = 'D:' || LEAST(m."idExpediteur" COLLATE "C", m."idDestinataire" COLLATE "C")
                || ':' || GREATEST(m."idExpediteur" COLLATE "C", m."idDestinataire" COLLATE "C")
WHERE m."idExpediteur" <> m."idDestinataire"
ON CONFLICT ("id") DO NOTHING;
