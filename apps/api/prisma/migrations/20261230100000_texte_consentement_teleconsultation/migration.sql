-- Decision du 2026-12-12 : publier les conditions de la consultation en
-- ligne, version validee par le responsable (avec la phrase sur le paiement,
-- lot T6).
--
-- POURQUOI UNE MIGRATION. Le texte vit dans prisma/seed-textes-consentement.ts,
-- mais l'image de production n'a pas tsx : le script n'y tourne pas, et aucun
-- ecran ne publie un texte. Sans texte publie, la teleconsultation reste
-- fermee aux patients, meme ouverte dans les parametres.
--
-- CE QUI CHANGE. Une version de plus du texte TELECONSULTATION, en francais
-- et en anglais, publiee maintenant, au nom du premier super admin actif.
-- Seulement si la derniere version publiee n'a pas deja exactement ce corps :
-- rejouer ce fichier, ou le script de preparation, ne cree pas de doublon.
--
-- CE QUI NE CHANGE PAS. Aucun autre texte de consentement n'est touche.
-- Aucune ligne n'est modifiee ni supprimee : publier, c'est ajouter une
-- version.
--
-- Le corps est le meme, caractere pour caractere, que celui du script de
-- preparation (tests/texte-consentement-teleconsultation.test.ts).

-- fr
INSERT INTO "textes_consentement" ("id", "scope", "langue", "version", "titre", "corps", "publieLe", "idPubliePar", "creeLe")
SELECT
  gen_random_uuid()::TEXT,
  'TELECONSULTATION'::"ConsentScope",
  'fr',
  COALESCE((SELECT MAX("version") FROM "textes_consentement" WHERE "scope" = 'TELECONSULTATION' AND "langue" = 'fr'), 0) + 1,
  $titre$Conditions de la consultation en ligne$titre$,
  $texte$Vous demandez une consultation en ligne : vous verrez le médecin par
vidéo, depuis votre téléphone ou votre ordinateur.

La consultation se paie en ligne avant la séance. Les règles
d’annulation et de remboursement de la clinique vous sont montrées
avant le paiement.

Rien n’est enregistré. Ni l’image ni le son de la consultation ne sont
gardés, ni par la plateforme, ni par le médecin. Le médecin écrit ses
notes dans votre dossier, comme au cabinet.

Si le médecin vous prescrit des médicaments, l’ordonnance est numérique :
elle arrive dans votre compte, et vous pouvez l’envoyer à une pharmacie
de la plateforme. Certains médicaments ne se prescrivent pas à distance.

Une consultation en ligne a des limites : le médecin ne peut pas vous
toucher ni vous examiner comme au cabinet. S’il le juge nécessaire, il
vous demandera de venir. En cas d’urgence, n’attendez pas la
consultation : rendez-vous aux urgences.

Pour que la consultation se passe bien, installez-vous seul, dans un
endroit calme, avec une bonne connexion.

Si vous refusez ces conditions, vous pouvez toujours demander un
rendez-vous au cabinet.$texte$,
  CURRENT_TIMESTAMP,
  (SELECT "id" FROM "utilisateurs" WHERE "role" = 'SUPER_ADMIN' AND "estActif" = true ORDER BY "creeLe" ASC LIMIT 1),
  CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "textes_consentement"
  WHERE "scope" = 'TELECONSULTATION' AND "langue" = 'fr' AND "publieLe" IS NOT NULL
    AND btrim("corps") = btrim($texte$Vous demandez une consultation en ligne : vous verrez le médecin par
vidéo, depuis votre téléphone ou votre ordinateur.

La consultation se paie en ligne avant la séance. Les règles
d’annulation et de remboursement de la clinique vous sont montrées
avant le paiement.

Rien n’est enregistré. Ni l’image ni le son de la consultation ne sont
gardés, ni par la plateforme, ni par le médecin. Le médecin écrit ses
notes dans votre dossier, comme au cabinet.

Si le médecin vous prescrit des médicaments, l’ordonnance est numérique :
elle arrive dans votre compte, et vous pouvez l’envoyer à une pharmacie
de la plateforme. Certains médicaments ne se prescrivent pas à distance.

Une consultation en ligne a des limites : le médecin ne peut pas vous
toucher ni vous examiner comme au cabinet. S’il le juge nécessaire, il
vous demandera de venir. En cas d’urgence, n’attendez pas la
consultation : rendez-vous aux urgences.

Pour que la consultation se passe bien, installez-vous seul, dans un
endroit calme, avec une bonne connexion.

Si vous refusez ces conditions, vous pouvez toujours demander un
rendez-vous au cabinet.$texte$)
);

-- en
INSERT INTO "textes_consentement" ("id", "scope", "langue", "version", "titre", "corps", "publieLe", "idPubliePar", "creeLe")
SELECT
  gen_random_uuid()::TEXT,
  'TELECONSULTATION'::"ConsentScope",
  'en',
  COALESCE((SELECT MAX("version") FROM "textes_consentement" WHERE "scope" = 'TELECONSULTATION' AND "langue" = 'en'), 0) + 1,
  $titre$Terms of the online consultation$titre$,
  $texte$You are asking for an online consultation: you will see the doctor by
video, from your phone or your computer.

The consultation is paid online before the session. The cancellation
and refund rules of the clinic are shown to you before you pay.

Nothing is recorded. Neither the picture nor the sound of the
consultation is kept, by the platform or by the doctor. The doctor
writes notes in your record, as in the practice.

If the doctor prescribes medicines, the prescription is digital: it
arrives in your account, and you can send it to a pharmacy on the
platform. Some medicines cannot be prescribed remotely.

An online consultation has limits: the doctor cannot touch or examine
you as in the practice. If needed, the doctor will ask you to come in.
In an emergency, do not wait for the consultation: go to the emergency
department.

For the consultation to go well, sit alone, in a quiet place, with a
good connection.

If you refuse these terms, you can still ask for an appointment at the
practice.$texte$,
  CURRENT_TIMESTAMP,
  (SELECT "id" FROM "utilisateurs" WHERE "role" = 'SUPER_ADMIN' AND "estActif" = true ORDER BY "creeLe" ASC LIMIT 1),
  CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "textes_consentement"
  WHERE "scope" = 'TELECONSULTATION' AND "langue" = 'en' AND "publieLe" IS NOT NULL
    AND btrim("corps") = btrim($texte$You are asking for an online consultation: you will see the doctor by
video, from your phone or your computer.

The consultation is paid online before the session. The cancellation
and refund rules of the clinic are shown to you before you pay.

Nothing is recorded. Neither the picture nor the sound of the
consultation is kept, by the platform or by the doctor. The doctor
writes notes in your record, as in the practice.

If the doctor prescribes medicines, the prescription is digital: it
arrives in your account, and you can send it to a pharmacy on the
platform. Some medicines cannot be prescribed remotely.

An online consultation has limits: the doctor cannot touch or examine
you as in the practice. If needed, the doctor will ask you to come in.
In an emergency, do not wait for the consultation: go to the emergency
department.

For the consultation to go well, sit alone, in a quiet place, with a
good connection.

If you refuse these terms, you can still ask for an appointment at the
practice.$texte$)
);
