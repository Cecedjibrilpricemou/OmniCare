-- A3 (2026-12-26) : compte rendu de sortie, certificat medical, arret de travail.

CREATE TYPE "TypeDocumentMedical" AS ENUM ('COMPTE_RENDU_SORTIE', 'CERTIFICAT_MEDICAL', 'ARRET_TRAVAIL');

CREATE TABLE "documents_medicaux" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "type" "TypeDocumentMedical" NOT NULL,
    "idPatient" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "idEpisode" TEXT,
    "idConsultation" TEXT,
    "idAuteur" TEXT NOT NULL,
    "contenu" TEXT NOT NULL,
    "diagnostic" TEXT,
    "traitement" TEXT,
    "suivi" TEXT,
    "dateDebut" DATE,
    "dateFin" DATE,
    "signeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "annuleLe" TIMESTAMP(3),
    "motifAnnulation" TEXT,
    "idAnnulePar" TEXT,

    CONSTRAINT "documents_medicaux_pkey" PRIMARY KEY ("id"),
    -- Rattache a une visite ou a une consultation.
    CONSTRAINT "documents_medicaux_contexte_check" CHECK ("idEpisode" IS NOT NULL OR "idConsultation" IS NOT NULL),
    -- Un arret de travail a ses deux dates, dans l'ordre ; les autres n'en ont pas.
    CONSTRAINT "documents_medicaux_dates_check" CHECK (
        ("type" = 'ARRET_TRAVAIL' AND "dateDebut" IS NOT NULL AND "dateFin" IS NOT NULL AND "dateFin" >= "dateDebut")
        OR ("type" <> 'ARRET_TRAVAIL' AND "dateDebut" IS NULL AND "dateFin" IS NULL)
    ),
    -- Annule : la date, le motif et l'auteur vont ensemble.
    CONSTRAINT "documents_medicaux_annulation_check" CHECK (
        ("annuleLe" IS NULL AND "motifAnnulation" IS NULL AND "idAnnulePar" IS NULL)
        OR ("annuleLe" IS NOT NULL AND "motifAnnulation" IS NOT NULL AND "idAnnulePar" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "documents_medicaux_numero_key" ON "documents_medicaux"("numero");
CREATE INDEX "documents_medicaux_idPatient_signeLe_idx" ON "documents_medicaux"("idPatient", "signeLe" DESC);
CREATE INDEX "documents_medicaux_idEpisode_idx" ON "documents_medicaux"("idEpisode");
CREATE INDEX "documents_medicaux_idConsultation_idx" ON "documents_medicaux"("idConsultation");

ALTER TABLE "documents_medicaux" ADD CONSTRAINT "documents_medicaux_idPatient_fkey" FOREIGN KEY ("idPatient") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documents_medicaux" ADD CONSTRAINT "documents_medicaux_idStructure_fkey" FOREIGN KEY ("idStructure") REFERENCES "structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documents_medicaux" ADD CONSTRAINT "documents_medicaux_idEpisode_fkey" FOREIGN KEY ("idEpisode") REFERENCES "episodes_soins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documents_medicaux" ADD CONSTRAINT "documents_medicaux_idConsultation_fkey" FOREIGN KEY ("idConsultation") REFERENCES "consultations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documents_medicaux" ADD CONSTRAINT "documents_medicaux_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documents_medicaux" ADD CONSTRAINT "documents_medicaux_idAnnulePar_fkey" FOREIGN KEY ("idAnnulePar") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
