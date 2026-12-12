-- Decision du 2026-12-12 : les anciennes lignes du journal d'audit ne
-- gardent plus les constantes vitales en clair.
--
-- LE DEFAUT. Le journal recopiait le corps de chaque ecriture dans
-- `metadonnees`. Les constantes saisies au cabinet (POST
-- /consultations/:id/vitals), par l'infirmier (POST
-- /infirmier/visites/:id/soins) et au triage y restaient en clair :
-- temperature, poids, tension, pouls, SpO2, glycemie... Le code ne les ecrit
-- plus (services/audit.service.ts, CONSTANTES_VITALES) ; ce fichier masque
-- ce qui etait deja ecrit.
--
-- CE QUI CHANGE. Sur le modele du nettoyage S3 (20261222100000) : pour les
-- seules lignes ecrites par le middleware d'audit (elles portent `requestId`
-- et `originalUrl`), chaque cle de la liste ci-dessous prend la valeur
-- "[REDACTED]", a tout niveau. Les lignes ecrites par les services ne sont
-- pas touchees.
--
-- CE QUI NE CHANGE PAS. Aucune ligne n'est supprimee. Qui, quand, quelle
-- action, quelle ressource, quel patient, quel code HTTP : tout reste. Les
-- constantes elles-memes restent dans leur table (constantes_vitales).
--
-- LA REGLE D'AJOUT SEUL. Comme S3, le declencheur qui refuse les UPDATE est
-- coupe le temps de cette transaction, puis remis. La date d'application de
-- cette migration, dans `_prisma_migrations`, tient lieu de trace.
--
-- La liste est confrontee a celle du code par
-- tests/audit-constantes-nettoyage.test.ts.

CREATE OR REPLACE FUNCTION constantes_masquer_cles(v JSONB, cles TEXT[]) RETURNS JSONB AS $$
BEGIN
  IF jsonb_typeof(v) = 'object' THEN
    RETURN COALESCE(
      (SELECT jsonb_object_agg(
                k,
                CASE WHEN k = ANY (cles) THEN to_jsonb('[REDACTED]'::TEXT) ELSE constantes_masquer_cles(val, cles) END)
         FROM jsonb_each(v) AS e(k, val)),
      '{}'::JSONB);
  ELSIF jsonb_typeof(v) = 'array' THEN
    RETURN COALESCE(
      (SELECT jsonb_agg(constantes_masquer_cles(x, cles) ORDER BY i)
         FROM jsonb_array_elements(v) WITH ORDINALITY AS a(x, i)),
      '[]'::JSONB);
  END IF;
  RETURN v;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

ALTER TABLE "journal_audit" DISABLE TRIGGER "trg_journal_audit_immutable";

WITH liste AS (
  SELECT ARRAY[
    -- Le formulaire des constantes (cabinet, infirmier, triage, lot T4).
    'temperature', 'poidsKg', 'tailleCm', 'perimetreBrachial',
    'tensionSystolique', 'tensionDiastolique', 'frequenceCardiaque',
    'frequenceRespiratoire', 'spo2', 'glycemie'
  ]::TEXT[] AS cles
)
UPDATE "journal_audit" j
SET "metadonnees" = constantes_masquer_cles(j."metadonnees", liste.cles)
FROM liste
WHERE j."metadonnees" ? 'requestId'
  AND j."metadonnees" ? 'originalUrl'
  AND constantes_masquer_cles(j."metadonnees", liste.cles) IS DISTINCT FROM j."metadonnees";

ALTER TABLE "journal_audit" ENABLE TRIGGER "trg_journal_audit_immutable";

DROP FUNCTION constantes_masquer_cles(JSONB, TEXT[]);
