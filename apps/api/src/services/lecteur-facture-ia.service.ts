// src/services/lecteur-facture-ia.service.ts
//
// La lecture d'une facture fournisseur par Claude, quand l'exploitant a pose
// la cle de l'API (`ia.service.ts`). Inactive sinon.
//
// **Ce qui part chez Anthropic** : l'image ou le PDF de la facture - un
// fournisseur, des produits, des lots, des prix. Aucune donnee de patient : une
// facture d'approvisionnement n'en porte pas.
//
// La sortie est contrainte par un schema (sorties structurees) : on recoit les
// memes champs que la lecture locale, et rien n'entre en stock sans relecture
// du pharmacien, comme pour elle.
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

import type { FactureLue } from './analyse-facture.service';
import { clientIa, MODELE_IA } from './ia.service';

export type TypeFichierFacture = 'pdf' | 'jpeg' | 'png' | 'webp';

const SchemaFacture = z.object({
  fournisseur: z.string().nullable(),
  numeroFacture: z.string().nullable(),
  dateFacture: z.string().nullable(),
  lignes: z.array(
    z.object({
      libelle: z.string(),
      quantite: z.number().int().nullable(),
      numeroLot: z.string().nullable(),
      datePeremption: z.string().nullable(),
      prixAchatGnf: z.number().int().nullable(),
      montantGnf: z.number().int().nullable(),
    }),
  ),
});

export type SortieIa = z.infer<typeof SchemaFacture>;

const CONSIGNE = `Tu lis des factures de fournisseurs de pharmacie, en Guinee (francs guineens, GNF, sans centimes).
Extrais exactement ce qui est ecrit, sans rien inventer ni corriger :
- fournisseur : le nom de la societe qui emet la facture ;
- numeroFacture : sa reference ;
- dateFacture : la date de la facture, au format AAAA-MM-JJ ;
- lignes : une par produit livre, dans l'ordre de la facture. Pour chacune : le libelle tel qu'ecrit (nom, dosage, conditionnement), la quantite, le numero de lot, la date de peremption au format AAAA-MM-JJ (une peremption ecrite en mois, comme 11/2028, vaut le dernier jour de ce mois), le prix unitaire et le montant de la ligne, en nombres entiers.
Ignore les totaux, taxes, remises et coordonnees. Mets null pour tout champ absent ou illisible plutot que de deviner.`;

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** La sortie de Claude, ramenee a la forme de la lecture locale ; une date mal formee est ecartee. */
export function versFactureLue(s: SortieIa): FactureLue {
  const date = (d: string | null) => (d && DATE_ISO.test(d) ? d : null);
  return {
    fournisseur: s.fournisseur?.trim() || null,
    numeroFacture: s.numeroFacture?.trim() || null,
    dateFacture: date(s.dateFacture),
    lignes: s.lignes
      .filter((l) => l.libelle.trim() !== '')
      .map((l) => ({
        libelle: l.libelle.trim(),
        quantite: l.quantite !== null && l.quantite > 0 ? l.quantite : null,
        numeroLot: l.numeroLot?.trim() || null,
        datePeremption: date(l.datePeremption),
        prixAchatGnf: l.prixAchatGnf !== null && l.prixAchatGnf >= 0 ? l.prixAchatGnf : null,
        montantVerifie:
          l.quantite !== null && l.prixAchatGnf !== null && l.montantGnf !== null &&
          Math.abs(l.quantite * l.prixAchatGnf - l.montantGnf) <= Math.max(1, l.montantGnf * 0.01),
        quantiteDeduite: false,
      })),
  };
}

const MEDIA: Record<Exclude<TypeFichierFacture, 'pdf'>, 'image/jpeg' | 'image/png' | 'image/webp'> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export async function lireAvecIa(fichier: Buffer, type: TypeFichierFacture): Promise<FactureLue> {
  const data = fichier.toString('base64');
  const piece =
    type === 'pdf'
      ? { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data } }
      : { type: 'image' as const, source: { type: 'base64' as const, media_type: MEDIA[type], data } };

  const reponse = await clientIa().beta.messages.parse({
    model: MODELE_IA,
    max_tokens: 16000,
    // Si un controle de securite refuse la demande, l'API la rejoue d'elle-meme
    // sur un modele de repli adapte.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(SchemaFacture) },
    system: CONSIGNE,
    messages: [{ role: 'user', content: [piece, { type: 'text', text: 'Extrais cette facture.' }] }],
  });

  if (reponse.stop_reason === 'refusal') throw new Error('Lecture de la facture refusee par l IA');
  if (!reponse.parsed_output) throw new Error("L'IA n'a pas rendu une facture exploitable");
  return versFactureLue(reponse.parsed_output);
}
