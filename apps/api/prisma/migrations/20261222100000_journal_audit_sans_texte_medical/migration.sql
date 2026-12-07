-- S3 (decision du 2026-12-07) : les anciennes lignes du journal d'audit ne
-- gardent plus de texte medical en clair.
--
-- LE DEFAUT. Jusqu'a ce jour, le journal recopiait le corps de chaque
-- ecriture dans `metadonnees` : le motif d'une consultation, la valeur d'un
-- resultat d'analyse, une posologie y dormaient en clair, a cote de leur
-- copie chiffree. Les questions posees a l'assistant IA y restaient aussi,
-- malgre la decision de n'en rien garder. Le code ne les ecrit plus
-- (services/audit.service.ts, SENSITIVE_KEYS) ; ce fichier masque ce qui
-- etait deja ecrit.
--
-- CE QUI CHANGE. Pour les seules lignes ecrites par le middleware d'audit
-- (elles portent `requestId` et `originalUrl`), chaque cle de la liste
-- ci-dessous prend la valeur "[REDACTED]", a tout niveau, exactement comme le
-- code le fait desormais a l'ecriture. Les lignes ecrites par les services
-- (un motif d'administration, un avant/apres de reglage) ne sont pas
-- touchees : elles ne recopient pas de requete, et leur contenu est voulu.
--
-- CE QUI NE CHANGE PAS. Aucune ligne n'est supprimee. Qui, quand, quelle
-- action, quelle ressource, quel patient, quel code HTTP : tout reste. Seul
-- le texte disparait, qui existe toujours, chiffre, dans sa propre table.
--
-- LA REGLE D'AJOUT SEUL. Comme les reprises du 2026-10-03 (20261003150000,
-- 20261003170000), le declencheur qui refuse les UPDATE est coupe le temps de
-- cette transaction, puis remis. La table ne peut pas porter la trace de ce
-- nettoyage (une ligne exige un auteur) : la date d'application de cette
-- migration, dans `_prisma_migrations`, en tient lieu.
--
-- La liste est confrontee a celle du code par
-- tests/s3-journal-audit-nettoyage.test.ts.

CREATE OR REPLACE FUNCTION s3_masquer_cles(v JSONB, cles TEXT[]) RETURNS JSONB AS $$
BEGIN
  IF jsonb_typeof(v) = 'object' THEN
    RETURN COALESCE(
      (SELECT jsonb_object_agg(
                k,
                CASE WHEN k = ANY (cles) THEN to_jsonb('[REDACTED]'::TEXT) ELSE s3_masquer_cles(val, cles) END)
         FROM jsonb_each(v) AS e(k, val)),
      '{}'::JSONB);
  ELSIF jsonb_typeof(v) = 'array' THEN
    RETURN COALESCE(
      (SELECT jsonb_agg(s3_masquer_cles(x, cles) ORDER BY i)
         FROM jsonb_array_elements(v) WITH ORDINALITY AS a(x, i)),
      '[]'::JSONB);
  END IF;
  RETURN v;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

ALTER TABLE "journal_audit" DISABLE TRIGGER "trg_journal_audit_immutable";

WITH liste AS (
  SELECT ARRAY[
    -- Les secrets, deja masques a l'ecriture : repasses par prudence.
    'accessToken', 'autorisationTitulaire', 'contenu', 'motDePasse', 'motDePasseActuel',
    'motDePasseHash', 'nouveauMotDePasse', 'refreshToken', 'token', 'twoFaSecret',
    -- Les champs chiffres en base (prisma-encryption.extension.ts).
    'adresse', 'allergies', 'commentaire', 'commentaireLaboratoire', 'commentaireMedecin',
    'consigne', 'groupeSanguin', 'indicationClinique', 'instructions', 'lieuNaissance',
    'maladiesChroniques', 'message', 'motif', 'motifArret', 'motifPrincipal', 'nationalite',
    'nom', 'nomMere', 'note', 'notes', 'notesAsc', 'notesMedecin', 'pointRepere', 'position',
    'posologie', 'reaction', 'resumeClinique', 'resumeIa', 'symptomes', 'texte',
    'urgenceNom', 'urgenceTelephone', 'valeur',
    -- La conversation de l'assistant IA, le detail d'un probleme de reception.
    'detail', 'messages'
  ]::TEXT[] AS cles
)
UPDATE "journal_audit" j
SET "metadonnees" = s3_masquer_cles(j."metadonnees", liste.cles)
FROM liste
WHERE j."metadonnees" ? 'requestId'
  AND j."metadonnees" ? 'originalUrl'
  AND s3_masquer_cles(j."metadonnees", liste.cles) IS DISTINCT FROM j."metadonnees";

ALTER TABLE "journal_audit" ENABLE TRIGGER "trg_journal_audit_immutable";

DROP FUNCTION s3_masquer_cles(JSONB, TEXT[]);
