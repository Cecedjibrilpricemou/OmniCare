-- Une vente payee par le QR code marchand Orange ou MTN de la pharmacie
-- (2026-11-30) : le client a paye avec son application, hors de la
-- plateforme, et l'argent est alle directement a l'officine.

ALTER TABLE "ventes_comptoir" ADD COLUMN "encaisseParQrMarchand" BOOLEAN NOT NULL DEFAULT false;

-- Sa seule preuve est la reference du SMS : sans elle, « paye par QR
-- marchand » ne serait qu'une case cochee. Elle n'est jamais en especes ni
-- passee par la passerelle de la plateforme.
ALTER TABLE "ventes_comptoir" ADD CONSTRAINT "ventes_comptoir_qr_marchand_prouve"
  CHECK (
    "encaisseParQrMarchand" = false
    OR ("referenceTransaction" IS NOT NULL AND "modePaiement" <> 'ESPECES' AND "idOperation" IS NULL)
  );
