-- Les remboursements enregistres au comptoir (EF-08-07, 2026-12-01).
--
-- Faits a la main, en especes ou par mobile money : la plateforme les
-- consigne. Total ou partiel, jamais plus que ce que le client a paye, motif
-- obligatoire, auteur et approbateur gardes. Les boites ne reviennent pas en
-- stock (EF-07-11).

ALTER TABLE "ventes_comptoir" ADD COLUMN "montantRembourseGnf" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "remboursements_vente" (
    "id" TEXT NOT NULL,
    "idVente" TEXT NOT NULL,
    "montantGnf" INTEGER NOT NULL,
    "modePaiement" "ModePaiement" NOT NULL,
    "referenceTransaction" TEXT,
    "motif" TEXT NOT NULL,
    "idAuteur" TEXT NOT NULL,
    "idAutorisePar" TEXT,
    "idSessionCaisse" TEXT NOT NULL,
    "idStructure" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "remboursements_vente_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "remboursements_vente_idStructure_creeLe_idx" ON "remboursements_vente"("idStructure", "creeLe");
CREATE INDEX "remboursements_vente_idSessionCaisse_idx" ON "remboursements_vente"("idSessionCaisse");
CREATE INDEX "remboursements_vente_idVente_idx" ON "remboursements_vente"("idVente");

ALTER TABLE "remboursements_vente" ADD CONSTRAINT "remboursements_vente_idVente_fkey" FOREIGN KEY ("idVente") REFERENCES "ventes_comptoir"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "remboursements_vente" ADD CONSTRAINT "remboursements_vente_idAuteur_fkey" FOREIGN KEY ("idAuteur") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "remboursements_vente" ADD CONSTRAINT "remboursements_vente_idAutorisePar_fkey" FOREIGN KEY ("idAutorisePar") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "remboursements_vente" ADD CONSTRAINT "remboursements_vente_idSessionCaisse_fkey" FOREIGN KEY ("idSessionCaisse") REFERENCES "sessions_caisse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un remboursement rend de l'argent, et dit pourquoi.
ALTER TABLE "remboursements_vente" ADD CONSTRAINT "remboursements_vente_montant_motif"
  CHECK ("montantGnf" > 0 AND length(trim("motif")) >= 5);

-- **Jamais plus que ce que le client a paye.** C'est la base qui tranche :
-- deux remboursements simultanes ne peuvent pas, a eux deux, depasser le paye.
ALTER TABLE "ventes_comptoir" ADD CONSTRAINT "ventes_comptoir_rembourse_borne"
  CHECK ("montantRembourseGnf" >= 0 AND "montantRembourseGnf" <= "montantPatientGnf");
