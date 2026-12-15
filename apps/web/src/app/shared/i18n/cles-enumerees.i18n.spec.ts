import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const I18N = join(process.cwd(), 'src', 'app', 'shared', 'i18n');

function fichiers(racine: string, extensions: string[]): string[] {
  const trouves: string[] = [];
  for (const entree of readdirSync(racine)) {
    const chemin = join(racine, entree);
    if (statSync(chemin).isDirectory()) trouves.push(...fichiers(chemin, extensions));
    else if (extensions.some((extension) => entree.endsWith(extension))) trouves.push(chemin);
  }
  return trouves;
}

function valeur(table: Record<string, unknown>, clef: string): unknown {
  return clef.split('.').reduce<unknown>(
    (noeud, partie) => (
      noeud && typeof noeud === 'object'
        ? (noeud as Record<string, unknown>)[partie]
        : undefined
    ),
    table,
  );
}

const LANGUES = ['fr', 'en'] as const;
const FAMILLES: { prefixe: string; valeurs: readonly string[] }[] = [
  { prefixe: 'ADMIN.CATALOGUE.CHAMP_', valeurs: ['libelle', 'numeroAmm', 'dci', 'forme', 'dosage', 'nomCommercial', 'categorie', 'classeTherapeutique', 'codeAtc', 'prixUnitaireGnf', 'listeEssentielle', 'estReglemente', 'contreIndications'] },
  { prefixe: 'PHARMACIEN.STOCKS.FILTRE_', valeurs: ['TOUS', 'CRITIQUE', 'FAIBLE', 'NORMAL', 'PEREMPTION', 'A_COMMANDER', 'SANS_VENTE'] },
  { prefixe: 'PHARMACIEN.STOCKS.AIDE_', valeurs: ['A_COMMANDER', 'SANS_VENTE'] },
  { prefixe: 'PHARMACIEN.APPRO.SCAN_LU_PAR_', valeurs: ['LOCAL', 'IA'] },
  { prefixe: 'PHARMACIEN.APPRO.SCAN_DOUTE_', valeurs: ['PRODUIT', 'QUANTITE', 'PRIX', 'PEREMPTION'] },
  { prefixe: 'PHARMACIEN.APPRO.SCAN_AVERT_', valeurs: ['AUCUNE_LIGNE', 'PDF_ILLISIBLE', 'IA_INDISPONIBLE', 'ENTETE_INCOMPLET'] },
  { prefixe: 'ADMIN.MESSAGES.FILTRE_', valeurs: ['NON_LUS', 'TOUS', 'ARCHIVES'] },
  { prefixe: 'ADMIN.DEMANDES_PRODUIT.FILTRE_', valeurs: ['EN_ATTENTE', 'ACCEPTEE', 'REFUSEE'] },
  { prefixe: 'PHARMACIEN.DEMANDES_PRODUIT.STATUT_', valeurs: ['EN_ATTENTE', 'ACCEPTEE', 'REFUSEE'] },
  { prefixe: 'ADMIN.ENVOIS.STATUT_', valeurs: ['ENVOYE', 'ECHEC', 'ABANDONNE'] },
  { prefixe: 'ADMIN.ENVOIS.CANAL_', valeurs: ['SMS', 'EMAIL'] },
  { prefixe: 'LIVREUR.STATUT_', valeurs: ['APPEL_OFFRES', 'ATTRIBUEE', 'EN_COURS', 'LIVREE', 'SANS_MOTARD', 'ANNULEE', 'ECHEC_LIVRAISON', 'RETOURNEE'] },
  { prefixe: 'LIVREUR.PARTAGE.', valeurs: ['ACTIF', 'REFUSE', 'INDISPONIBLE'] },
  { prefixe: 'LIVREUR.ECHEC.MOTIF_', valeurs: ['ABSENT', 'INJOIGNABLE', 'REFUS', 'ADRESSE_INTROUVABLE', 'AUTRE'] },
  { prefixe: 'PHARMACIEN.TDB.PERIODE_', valeurs: ['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE'] },
  { prefixe: 'HOPITAL.IDENTITES.PIECE_', valeurs: ['CARTE_NATIONALE', 'PASSEPORT', 'ACTE_NAISSANCE', 'CARTE_CONSULAIRE', 'PERMIS_CONDUIRE', 'AUTRE'] },
  { prefixe: 'HOPITAL.IDENTITES.TRAIT_', valeurs: ['NOM_IDENTIQUE', 'NOM_PROCHE', 'NOM_VARIANTE', 'MERE_IDENTIQUE', 'LIEU_IDENTIQUE', 'DATE_IDENTIQUE', 'DATE_PAR_DEFAUT', 'TELEPHONE_IDENTIQUE', 'SANS_CONCORDANCE_DE_NOM', 'ORTHOGRAPHE_A_CONFIRMER'] },
  { prefixe: 'HOPITAL.IDENTITES.FUSION_OP_', valeurs: ['DEPLACEMENT', 'RESTRICTION_CONSENTEMENT'] },
  { prefixe: 'HOPITAL.IDENTITES.FUSION_STATUT_', valeurs: ['ACTIVE', 'ANNULEE'] },
  { prefixe: 'HOPITAL.EPISODES.FILTRE_', valeurs: ['TOUS', 'OUVERT', 'EN_COURS', 'CLOS', 'ANNULE'] },
  { prefixe: 'HOPITAL.DEMANDE_STATUT_', valeurs: ['TRANSMISE', 'RECUE', 'PRELEVEE', 'EN_ANALYSE', 'VALIDEE', 'ANNULEE'] },
  { prefixe: 'ADMIN.STRUCTURES.TYPE_', valeurs: ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'PHARMACIE', 'LABORATOIRE', 'ASSURANCE'] },
  { prefixe: 'INFIRMIER.CONSTANTE.', valeurs: ['temperature', 'tensionSystolique', 'tensionDiastolique', 'frequenceCardiaque', 'frequenceRespiratoire', 'spo2', 'poidsKg', 'glycemie'] },
  { prefixe: 'PATIENT.FIL.', valeurs: ['DEMANDE_RDV', 'VISITE_OUVERTE', 'RENDEZ_VOUS', 'ARRIVEE', 'ANALYSE_PRESCRITE', 'PRELEVEMENT', 'RESULTATS', 'ANALYSE_ANNULEE', 'CONSULTATION', 'ORDONNANCE', 'COMMANDE', 'PHARMACIE_TROUVEE', 'SANS_PHARMACIE', 'PAIEMENT', 'PRETE', 'REMISE_LIVREUR', 'LIVREE', 'RETIREE', 'COMMANDE_ANNULEE', 'VISITE_CLOSE', 'VISITE_ANNULEE', 'MODE_LIVRAISON', 'MODE_RETRAIT'] },
  { prefixe: 'PATIENT.CONSENTS.SENS_', valeurs: ['ACCORDE', 'RETIRE'] },
  { prefixe: 'SPECIALITE.', valeurs: ['MEDECINE_GENERALE', 'DENTAIRE', 'PEDIATRIE', 'GYNECO_OBSTETRIQUE', 'CHIRURGIE_GENERALE', 'CARDIOLOGIE', 'MEDECINE_INTERNE', 'ORL', 'OPHTALMOLOGIE', 'DERMATOLOGIE', 'PSYCHIATRIE', 'NEUROLOGIE', 'RADIOLOGIE', 'ANESTHESIE_REANIMATION', 'TRAUMATO_ORTHOPEDIE', 'UROLOGIE', 'GASTRO_ENTEROLOGIE', 'PNEUMOLOGIE', 'NEPHROLOGIE', 'ENDOCRINOLOGIE', 'INFECTIOLOGIE', 'URGENCES'] },
  { prefixe: 'ADMIN_STRUCTURE.AGENTS.METIER_', valeurs: ['MEDECIN_GENERALISTE', 'MEDECIN_SPECIALISTE', 'CHIRURGIEN_DENTISTE', 'SAGE_FEMME', 'INFIRMIER', 'AGENT_ACCUEIL', 'CAISSIER', 'TECHNICIEN_LABO', 'ASC', 'ASC_SUPERVISOR'] },
  { prefixe: 'ADMIN.SETTINGS.VISUEL_', valeurs: ['ACCUEIL', 'CONNEXION', 'ETAPE_1', 'ETAPE_2', 'ETAPE_3', 'ETAPE_4', 'ETAPE_5', 'ETAPE_6', 'ETAPE_7'] },
  { prefixe: 'APPARENCE.PALETTE_', valeurs: ['EMERAUDE', 'OCEAN', 'INDIGO', 'SARCELLE', 'AMETHYSTE', 'ARDOISE'] },
  { prefixe: 'APPARENCE.USAGE_', valeurs: ['EMERAUDE', 'OCEAN', 'INDIGO', 'SARCELLE', 'AMETHYSTE', 'ARDOISE'] },
  { prefixe: 'PATIENT.ACCES_DOSSIER.STATUT_', valeurs: ['DEMANDEE', 'ACCORDEE', 'REFUSEE', 'RETIREE', 'EXPIREE'] },
  { prefixe: 'MEDECIN.DOSSIER.HISTORIQUE.ETAT_', valeurs: ['AUCUNE', 'DEMANDEE', 'ACCORDEE', 'REFUSEE', 'RETIREE', 'EXPIREE'] },
  { prefixe: 'MEDECIN.DOSSIER.HISTORIQUE.BADGE_', valeurs: ['AUCUNE', 'DEMANDEE', 'ACCORDEE', 'REFUSEE', 'RETIREE', 'EXPIREE'] },
  { prefixe: 'PATIENT.CONSENTS.RGPD_TYPE_', valeurs: ['ACCES', 'RECTIFICATION', 'EFFACEMENT', 'PORTABILITE', 'OPPOSITION', 'LIMITATION'] },
  { prefixe: 'PATIENT.CONSENTS.RGPD_EXPLAIN_', valeurs: ['ACCES', 'RECTIFICATION', 'EFFACEMENT', 'PORTABILITE', 'OPPOSITION', 'LIMITATION'] },
  { prefixe: 'PATIENT.CONSENTS.RGPD_STATUT_', valeurs: ['RECUE', 'EN_COURS', 'SATISFAITE', 'REFUSEE'] },
  { prefixe: 'ADMIN.JOURNAL.GRAVITE_', valeurs: ['SIGNAL', 'ALERTE'] },
  { prefixe: 'ADMIN.JOURNAL.ANOMALIE_', valeurs: ['REFUS_REPETES', 'VOLUME_DOSSIERS', 'ADRESSES_MULTIPLES'] },
  { prefixe: 'ADMIN.RGPD.STATUT_', valeurs: ['RECUE', 'EN_COURS', 'SATISFAITE', 'REFUSEE'] },
  { prefixe: 'ADMIN.RGPD.TYPE_', valeurs: ['ACCES', 'RECTIFICATION', 'EFFACEMENT', 'PORTABILITE', 'OPPOSITION', 'LIMITATION'] },
  { prefixe: 'ADMIN.ANALYTICS.ALERTE_NIVEAU_', valeurs: ['ATTENTION', 'ALERTE', 'URGENCE'] },
  { prefixe: 'BRIS_DE_GLACE.MOTIF_', valeurs: ['URGENCE_VITALE', 'PATIENT_HORS_ETAT', 'CONTINUITE_DES_SOINS', 'VERIFICATION_AVANT_PRESCRIPTION', 'AUTRE'] },
  { prefixe: 'BRIS_DE_GLACE.REVUE_', valeurs: ['A_REVOIR', 'JUSTIFIE', 'INJUSTIFIE'] },
  { prefixe: 'MEDECIN.REFERENCEMENTS.FILTRE_', valeurs: ['EN_ATTENTE', 'ACCEPTE', 'REFUSE'] },
  { prefixe: 'MEDECIN.REFERENCEMENTS.URGENCE_', valeurs: ['ROUTINE', 'URGENT', 'URGENCE_VITALE'] },
  { prefixe: 'MEDECIN.REFERENCEMENTS.STATUT_', valeurs: ['EN_ATTENTE', 'ACCEPTE', 'REFUSE', 'COMPLETE'] },
  { prefixe: 'QR_SCANNER.ERR_', valeurs: ['INSECURE', 'PERMISSION', 'NO_CAMERA', 'GENERIC'] },
  { prefixe: 'PHARMACIEN.STOCKS.MOVEMENT_', valeurs: ['ENTREE', 'SORTIE', 'AJUSTEMENT', 'CORRECTION'] },
  { prefixe: 'ASSUREUR.CAT_', valeurs: ['MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE'] },
  { prefixe: 'ASSUREUR.MODE_', valeurs: ['MANUEL', 'PORTAIL', 'API'] },
  { prefixe: 'ASSUREUR.STATUT_', valeurs: ['ACTIF', 'SUSPENDU', 'RESILIE', 'EXPIRE'] },
  { prefixe: 'PATIENT.PROFILE.STRUCTURE_TYPE_', valeurs: ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'] },
  { prefixe: 'PATIENT.PAIEMENTS.MODE_', valeurs: ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'] },
  { prefixe: 'PHARMACIEN.COMMANDES.ETAT_', valeurs: ['RECHERCHE_PHARMACIE', 'PRISE_EN_CHARGE', 'ATTENTE_ACCORD_PATIENT', 'A_PAYER', 'PAYEE', 'EN_PREPARATION', 'PRETE_POUR_RETRAIT', 'PRETE_POUR_LIVRAISON', 'RETIREE', 'CLOTUREE', 'SANS_PHARMACIE', 'ANNULEE'] },
  { prefixe: 'PHARMACIEN.COMMANDES.MODE_', valeurs: ['RETRAIT_PHARMACIE', 'LIVRAISON'] },
  // La prise partielle : le bilan du stock, l'etat d'une ligne, les reponses
  // du patient et la raison d'un retour au quartier.
  { prefixe: 'PHARMACIEN.COMMANDES.STOCK_', valeurs: ['COMPLETE', 'PARTIELLE', 'AUCUNE'] },
  { prefixe: 'PHARMACIEN.COMMANDES.LIGNE_', valeurs: ['DISPONIBLE', 'INSUFFISANT', 'ABSENT'] },
  { prefixe: 'PATIENT.COMMANDES.PARTIEL_OK_', valeurs: ['ACCEPTER_ET_RELANCER', 'ACCEPTER_SEUL', 'REFUSER'] },
  { prefixe: 'PATIENT.COMMANDES.PARTIEL_RETOUR_', valeurs: ['REFUSE', 'EXPIRE'] },
  { prefixe: 'PATIENT.COMMANDES.ETAT_', valeurs: ['RECHERCHE_PHARMACIE', 'PRISE_EN_CHARGE', 'ATTENTE_ACCORD_PATIENT', 'A_PAYER', 'PAYEE', 'EN_PREPARATION', 'PRETE_POUR_RETRAIT', 'PRETE_POUR_LIVRAISON', 'RETIREE', 'CLOTUREE', 'SANS_PHARMACIE', 'ANNULEE'] },
  { prefixe: 'PATIENT.COMMANDES.CHOISI_', valeurs: ['RETRAIT_PHARMACIE', 'LIVRAISON'] },
  { prefixe: 'PATIENT.COMMANDES.MODE_', valeurs: ['RETRAIT_PHARMACIE', 'LIVRAISON'] },
  { prefixe: 'ADMIN.ASSURANCE.CAT_', valeurs: ['MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE'] },
  { prefixe: 'ADMIN_STRUCTURE.TARIFS.CAT_', valeurs: ['CONSULTATION', 'SOIN', 'URGENCE', 'ACCOUCHEMENT', 'CHIRURGIE', 'IMAGERIE', 'AUTRE'] },
  // Le tableau financier (lot 4, 2026-12-04).
  { prefixe: 'ADMIN_STRUCTURE.FINANCES.PERIODE_', valeurs: ['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE'] },
  { prefixe: 'ADMIN_STRUCTURE.FINANCES.GRAPHIQUE_', valeurs: ['HEURE', 'JOUR', 'MOIS'] },
  { prefixe: 'ADMIN_STRUCTURE.FINANCES.CANAL_', valeurs: ['GUICHET', 'TELEPHONE', 'EN_LIGNE'] },
  // Les chambres et les lits (lot 6a, 2026-12-04).
  { prefixe: 'ADMIN_STRUCTURE.CHAMBRES.GENRE_', valeurs: ['MIXTE', 'HOMMES', 'FEMMES'] },
  { prefixe: 'ADMIN_STRUCTURE.CHAMBRES.ETAT_', valeurs: ['LIBRE', 'A_NETTOYER', 'HORS_SERVICE'] },
  // Les metiers de l'etablissement (2026-12-04).
  { prefixe: 'METIERS.ROLE_', valeurs: ['AGENT_ACCUEIL', 'CAISSIER', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN'] },
  // Lot O1 : les filtres de la file du laboratoire.
  { prefixe: 'LABO.CONFIER.FILTRE_', valeurs: ['MOI', 'PERSONNE'] },
  // Lot O2 : le chemin du medecin responsable, et le dialogue qui le change.
  // Lot M6a : le genre d un fichier joint, dans l apercu des conversations.
  { prefixe: 'MESSAGERIE.FICHIER.GENRE.', valeurs: ['IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'VOCAL'] },
  { prefixe: 'MESSAGERIE.APPEL.DUREE_', valeurs: ['AUDIO', 'VIDEO'] },
  { prefixe: 'MESSAGERIE.APPEL.MANQUE_', valeurs: ['AUDIO', 'VIDEO'] },
  { prefixe: 'MESSAGERIE.APPEL.SANS_REPONSE_', valeurs: ['AUDIO', 'VIDEO'] },
  { prefixe: 'HOPITAL.ORIENTATION.TYPE.', valeurs: ['ORIENTEE', 'CHANGEE', 'ANNULEE', 'PRISE', 'PASSEE'] },
  { prefixe: 'HOPITAL.ORIENTATION.TITRE_', valeurs: ['CHANGER', 'PASSER', 'ANNULER'] },
  { prefixe: 'HOPITAL.ORIENTATION.AIDE_', valeurs: ['CHANGER', 'PASSER', 'ANNULER'] },
  { prefixe: 'HOPITAL.ORIENTATION.CONFIRMER_', valeurs: ['CHANGER', 'PASSER', 'ANNULER'] },
  { prefixe: 'METIERS.PERM_', valeurs: ['ACCUEIL_ADMISSION', 'ACCUEIL_RENDEZ_VOUS', 'ACCUEIL_FACTURE', 'CAISSE_ENCAISSER', 'CAISSE_REMISE', 'CAISSE_ASSURANCE', 'LITS_VOIR', 'LITS_MENAGE', 'GESTION_FINANCES', 'GESTION_TARIFS', 'GESTION_CHAMBRES', 'GESTION_STOCK', 'HOSPI_INSTALLER', 'MESSAGERIE_PUBLIER', 'BOITE_STRUCTURE', 'ACCUEIL_LABO'] },
  // L'hospitalisation (lot 7a, 2026-12-04).
  { prefixe: 'HOSPI.MODE_', valeurs: ['NORMALE', 'TRANSFERT_EXTERNE', 'CONTRE_AVIS_MEDICAL', 'DECES'] },
  // Le stock de la clinique (lot 9a, 2026-12-04).
  { prefixe: 'STOCK_CLINIQUE.ALERTE_', valeurs: ['RUPTURE', 'SOUS_SEUIL'] },
  { prefixe: 'STOCK_CLINIQUE.PEREMPTION_', valeurs: ['PERIME', 'BIENTOT'] },
  // La releve des equipes de soins (lot 8b, 2026-12-04).
  { prefixe: 'RELEVE.EQUIPE_', valeurs: ['JOUR', 'NUIT'] },
  { prefixe: 'EQUIPES_OFFICINE.CHOIX_', valeurs: ['JOUR', 'NUIT'] },
  // Profil de la structure (2026-12-05).
  { prefixe: 'PROFIL_STRUCTURE.TYPE_', valeurs: ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'LABORATOIRE', 'PHARMACIE', 'ASSURANCE'] },
  { prefixe: 'PROFIL_STRUCTURE.CHAMP_', valeurs: ['telephone', 'telephone2', 'telephoneUrgence', 'email', 'adresse', 'quartier', 'commune'] },
  // La page ouverte par un QR code (2026-12-04).
  { prefixe: 'VERIF_QR.VALIDE_', valeurs: ['PATIENT', 'CARTE', 'LIVREUR', 'STRUCTURE'] },
  { prefixe: 'VERIF_QR.INVALIDE_', valeurs: ['PATIENT', 'CARTE', 'LIVREUR', 'STRUCTURE'] },
  { prefixe: 'VERIF_QR.AIDE_', valeurs: ['PATIENT', 'CARTE', 'LIVREUR', 'STRUCTURE'] },
  { prefixe: 'BOITE_STRUCTURE.FILTRE_', valeurs: ['NON_LUS', 'TOUS', 'ARCHIVES'] },
  { prefixe: 'VERIF_QR.STATUT_', valeurs: ['ACTIF', 'SUSPENDU', 'RESILIE', 'EXPIRE'] },
  // Le plan de soins (lot 8a, 2026-12-06).
  { prefixe: 'PLAN_SOINS.VOIE_', valeurs: ['ORALE', 'INTRAVEINEUSE', 'INTRAMUSCULAIRE', 'SOUS_CUTANEE', 'PERFUSION', 'CUTANEE', 'RECTALE', 'INHALEE', 'AUTRE'] },
  { prefixe: 'PLAN_SOINS.ETAT_', valeurs: ['EN_RETARD', 'A_FAIRE', 'A_VENIR', 'FAIT', 'NON_FAIT'] },
  { prefixe: 'PLAN_SOINS.NOUVEAU_', valeurs: ['MEDICAMENT', 'SOIN', 'CONSIGNE'] },
  { prefixe: 'METIERS.DOMAINE_', valeurs: ['ACCUEIL', 'CAISSE', 'LITS', 'GESTION'] },
  { prefixe: 'METIERS.MODELE_', valeurs: ['SECRETAIRE', 'MAJOR', 'CAISSIER_SANS_REMISE', 'CAISSIER_COMPTABLE'] },
  { prefixe: 'MEDECIN.AGENDA.PAIEMENT_', valeurs: ['PAYE', 'A_PAYER'] },
  { prefixe: 'LANDING.STRUCT_TYPE_', valeurs: ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'PHARMACIE', 'LABORATOIRE', 'ASSURANCE'] },
  // Les trois groupes du choix de laboratoire, et les types que ce choix peut
  // rendre : le badge de l'ecran des conseillees construit sa cle a partir du
  // type renvoye par l'API, donc TYPES_RECEVEURS doit etre couvert en entier.
  { prefixe: 'LABO.CHOIX.GROUPE.', valeurs: ['INTERNE', 'CONSEILLE', 'AUTRE'] },
  // Le gabarit des pieces d'agrement construit `AGREMENT.PIECE.<TYPE>` **et**
  // `AGREMENT.PIECE.<TYPE>_AIDE` a l'execution : un suffixe oublie s'afficherait
  // en clair a l'ecran, au milieu d'un formulaire bloquant.
  { prefixe: 'AGREMENT.PIECE.', valeurs: ['AGREMENT_CREATION', 'AGREMENT_EXPLOITATION', 'DIPLOME_RESPONSABLE', 'INSCRIPTION_ORDRE', 'AGREMENT_ASSURANCE', 'EXTRAIT_RCCM', 'PIECE_IDENTITE_RESPONSABLE', 'CERTIFICAT_RESIDENCE_RESPONSABLE', 'STATUTS_SOCIETE', 'PASSEPORT_RESPONSABLE', 'CASIER_JUDICIAIRE_RESPONSABLE', 'MANDAT_RESPONSABLE', 'PHOTO_RESPONSABLE', 'AUTRE'] },
  { prefixe: 'AGREMENT.PIECE.', valeurs: ['AGREMENT_CREATION_AIDE', 'AGREMENT_EXPLOITATION_AIDE', 'DIPLOME_RESPONSABLE_AIDE', 'INSCRIPTION_ORDRE_AIDE', 'AGREMENT_ASSURANCE_AIDE', 'EXTRAIT_RCCM_AIDE', 'PIECE_IDENTITE_RESPONSABLE_AIDE', 'CERTIFICAT_RESIDENCE_RESPONSABLE_AIDE', 'STATUTS_SOCIETE_AIDE', 'PASSEPORT_RESPONSABLE_AIDE', 'CASIER_JUDICIAIRE_RESPONSABLE_AIDE', 'MANDAT_RESPONSABLE_AIDE', 'PHOTO_RESPONSABLE_AIDE', 'AUTRE_AIDE'] },
  // L'examen d'une demande construit ses libelles a partir de l'action, et
  // la liste a partir du type : un oubli s'afficherait en clair a l'agent.
  { prefixe: 'ADMIN.AGREMENT_REQUESTS.REASON_', valeurs: ['ANALYSE', 'VALIDATION', 'REFUS'] },
  { prefixe: 'ADMIN.AGREMENT_REQUESTS.CONFIRM_', valeurs: ['ANALYSE', 'VALIDATION', 'REFUS'] },
  { prefixe: 'ADMIN.AGREMENT_REQUESTS.ACTION_', valeurs: ['MISE_EN_VERIFICATION', 'VALIDATION', 'REFUS'] },
  { prefixe: 'ADMIN.AGREMENT_REQUESTS.STATE_', valeurs: ['TOUTES', 'RECUE', 'EN_ANALYSE', 'VALIDEE', 'REFUSEE'] },
  { prefixe: 'PUBLIC.STRUCTURE_REQUEST.TYPE_', valeurs: ['PHARMACIE', 'CLINIQUE', 'LABORATOIRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'ASSURANCE'] },
  // Lot A (2026-12-15) : les themes de la page Parametres.
  { prefixe: 'PARAMETRES.GROUPE_', valeurs: ['IDENTITE', 'NOTIFICATIONS', 'PUBLIC', 'ORGANISATION', 'STOCK', 'ARGENT', 'EN_LIGNE', 'LABO', 'SECURITE', 'DONNEES', 'DOSSIER'] },
];

const cheminsLangues = Object.fromEntries(
  fichiers(I18N, ['.json'])
    .filter((chemin) => LANGUES.some((langue) => chemin.endsWith(`${langue}.json`)))
    .map((chemin) => [LANGUES.find((langue) => chemin.endsWith(`${langue}.json`))!, chemin]),
) as Record<(typeof LANGUES)[number], string>;

const tables = Object.fromEntries(
  LANGUES.map((langue) => [langue, JSON.parse(readFileSync(cheminsLangues[langue], 'utf8'))]),
) as Record<(typeof LANGUES)[number], Record<string, unknown>>;

function clesFeuilles(table: Record<string, unknown>, prefixe = ''): string[] {
  return Object.entries(table).flatMap(([clef, element]) => {
    const chemin = prefixe ? `${prefixe}.${clef}` : clef;
    return element && typeof element === 'object' && !Array.isArray(element)
      ? clesFeuilles(element as Record<string, unknown>, chemin)
      : [chemin];
  }).sort();
}

describe('les cles i18n construites a partir de valeurs enumerees', () => {
  it('trouve les deux catalogues sur disque', () => {
    expect(Object.keys(cheminsLangues).sort()).toEqual([...LANGUES].sort());
  });

  for (const langue of LANGUES) {
    it(`contient chaque suffixe dynamique en ${langue}`, () => {
      const manquantes = FAMILLES.flatMap(({ prefixe, valeurs }) =>
        valeurs.flatMap((suffixe) => {
          const clef = `${prefixe}${suffixe}`;
          const texte = valeur(tables[langue], clef);
          return typeof texte === 'string' && texte.trim() ? [] : [clef];
        }),
      );
      expect(manquantes).toEqual([]);
    });
  }

  it('maintient les catalogues francais et anglais a parite exacte', () => {
    expect(clesFeuilles(tables.fr)).toEqual(clesFeuilles(tables.en));
  });
});
