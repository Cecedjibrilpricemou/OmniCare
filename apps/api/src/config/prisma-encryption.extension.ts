import { PrismaClient } from './generated/client/client';
import { empreinteRecherche, encryptArray, encryptField, deepDecrypt } from '../utils/encryption.utils';

export interface FieldMap {
  scalar: string[];
  array: string[];
}

// Free-text medical/PII fields encrypted at rest. Deliberately excludes
// Diagnostic.libelle: it's grouped/filtered at the DB level for epidemic
// surveillance analytics (groupBy + contains), which non-deterministic
// AES-GCM ciphertext would break.
//
// Exported so prisma/backfill-encryption.ts can migrate existing plaintext
// rows using the exact same field list this extension encrypts going forward.
export const ENCRYPTED_FIELDS: Record<string, FieldMap> = {
  // R4 : l'adresse precise (point de repere, position « lat,lng ») et les
  // traits d'identite (lieu de naissance, nom de la mere) rejoignent les
  // champs chiffres. Une sauvegarde volee ne doit pas donner le domicile d'un
  // patient, ni les reponses aux questions qui servent a l'identifier.
  PatientProfile: {
    scalar: ['groupeSanguin', 'urgenceNom', 'urgenceTelephone', 'pointRepere', 'position', 'lieuNaissance', 'nomMere'],
    array: ['allergies', 'maladiesChroniques'],
  },
  Consultation: { scalar: ['motifPrincipal', 'resumeIa', 'notesAsc', 'notesMedecin'], array: ['symptomes'] },
  // La posologie et les instructions vivent sur chaque ligne, pas sur le
  // document. Declarees sous `Ordonnance`, elles n'ont jamais ete chiffrees
  // (aucune ecriture d'Ordonnance ne les porte), et le rattrapage s'arretait
  // sur un champ inconnu. `chiffrement-champs-declares.test.ts` confronte
  // desormais cette liste au schema.
  LigneOrdonnance: { scalar: ['posologie', 'instructions'], array: [] },
  Vaccination: { scalar: ['reaction'], array: [] },
  // La note de l'infirmier dit ce qui a ete fait au patient, comme la
  // conclusion du medecin : meme protection. Les constantes, des nombres, ne
  // se chiffrent pas ici.
  SoinInfirmier: { scalar: ['note'], array: [] },
  Message: { scalar: ['contenu'], array: [] },
  // La messagerie interne d une structure (2026-12-05) : meme protection.
  MessageInterne: { scalar: ['contenu'], array: [] },
  // Lot M6a : le nom d un fichier joint peut dire ce qu il contient.
  FichierMessage: { scalar: ['nom'], array: [] },
  // La boite de la structure (lot 3) : ce que le public lui ecrit, et la
  // reponse de l'equipe. Un patient y parle souvent de sa sante.
  MessageStructure: { scalar: ['message'], array: [] },
  ReponseMessageStructure: { scalar: ['contenu'], array: [] },
  PersonneAssuree: { scalar: ['lieuNaissance', 'nationalite', 'adresse'], array: [] },

  // S3 (decision du 2026-12-07) : les textes medicaux de l'hopital, du
  // laboratoire, des transferts et des rendez-vous. Aucun n'est cherche, trie
  // ni regroupe en base. Restent en clair, volontairement : le motif d'un
  // episode (la recherche de l'accueil le parcourt) et le diagnostic (les
  // statistiques des epidemies le regroupent).
  ResultatAnalyse: { scalar: ['valeur', 'commentaire'], array: [] },
  DemandeAnalyse: { scalar: ['indicationClinique', 'commentaireLaboratoire', 'commentaireMedecin'], array: [] },
  LigneDemandeAnalyse: { scalar: ['commentaire'], array: [] },
  Echantillon: { scalar: ['commentaire'], array: [] },
  EpisodeSoins: { scalar: ['notes'], array: [] },
  ReleveSoins: { scalar: ['texte'], array: [] },
  Sejour: { scalar: ['consigne'], array: [] },
  LignePlanSoins: { scalar: ['motifArret'], array: [] },
  AdministrationSoin: { scalar: ['motif'], array: [] },
  Referencement: { scalar: ['resumeClinique'], array: [] },
  RendezVous: { scalar: ['motif'], array: [] },
  DemandeRendezVous: { scalar: ['motif'], array: [] },
  // A3 (2026-12-26) : compte rendu de sortie et certificats.
  DocumentMedical: { scalar: ['contenu', 'diagnostic', 'traitement', 'suivi', 'motifAnnulation'], array: [] },
  // A4 (2026-12-26) : la maternite.
  Grossesse: { scalar: ['facteursRisque', 'detailFin'], array: [] },
  VisitePrenatale: { scalar: ['observations'], array: [] },
  // R1 (2026-12-26) : le numero qui recoit l'argent de la structure.
  CompteReversement: { scalar: ['numeroMobileMoney', 'numeroEnAttente'], array: [] },
};

/**
 * R4 : les champs chiffres qu'il faut encore pouvoir rapprocher en base, et
 * la colonne qui porte leur empreinte (voir `empreinteRecherche`).
 *
 * L'empreinte se calcule **ici**, sur la valeur en clair, juste avant le
 * chiffrement : aucun service n'a a y penser, et aucun ne peut l'oublier.
 * Une recherche, elle, compare l'empreinte (`nomMereEmpreinte`), jamais le
 * champ chiffre, qui ne correspondrait a rien.
 */
export const EMPREINTES: Record<string, Record<string, string>> = {
  PatientProfile: { nomMere: 'nomMereEmpreinte' },
};

function poserEmpreintes(record: Record<string, unknown>, empreintes: Record<string, string>): void {
  for (const [champ, colonne] of Object.entries(empreintes)) {
    const valeur = record[champ];
    if (typeof valeur === 'string') record[colonne] = empreinteRecherche(valeur);
    else if (valeur === null) record[colonne] = null;
  }
}

function encryptDataObject(data: unknown, map: FieldMap, empreintes?: Record<string, string>): void {
  if (!data || typeof data !== 'object') return;
  const record = data as Record<string, unknown>;

  // Avant le chiffrement : l'empreinte se calcule sur le clair.
  if (empreintes) poserEmpreintes(record, empreintes);
  for (const field of map.scalar) {
    if (typeof record[field] === 'string') record[field] = encryptField(record[field] as string);
  }
  for (const field of map.array) {
    if (Array.isArray(record[field])) record[field] = encryptArray(record[field] as string[]);
  }
}

function encryptArgs(args: unknown, map: FieldMap, empreintes?: Record<string, string>): void {
  if (!args || typeof args !== 'object') return;
  const record = args as Record<string, unknown>;

  if (Array.isArray(record.data)) {
    record.data.forEach((item) => encryptDataObject(item, map, empreintes));
  } else if (record.data) {
    encryptDataObject(record.data, map, empreintes);
  }
  // upsert
  if (record.create) encryptDataObject(record.create, map, empreintes);
  if (record.update) encryptDataObject(record.update, map, empreintes);
}

// Le client peut porter des omissions globales (`OMISSIONS_GLOBALES`, config/prisma.ts) :
// la contrainte doit accepter n'importe quelle configuration d'omission.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withFieldEncryption<T extends PrismaClient<never, any>>(client: T) {
  return client.$extends({
    name: 'field-encryption',
    query: {
      $allModels: {
        async $allOperations({ model, args, query }) {
          const map = model ? ENCRYPTED_FIELDS[model] : undefined;
          if (map) encryptArgs(args, map, EMPREINTES[model!]);

          const result = await query(args);
          return deepDecrypt(result);
        },
      },
    },
  });
}
