// S2b, règles 1 et 2 : un patient ne lit jamais le dossier d'un autre, une
// structure ne voit jamais les données d'une autre.
//
// **Ce que la revue S2a a appris.** Les trois défauts graves (D2, D3, D4)
// avaient le même visage : une route gardée par un rôle, mais dont le code
// ne regardait jamais **qui** appelait. Un rôle dit « un soignant », pas « ce
// soignant-là, de cette structure-là ». Une route qui ignore l'appelant ne
// peut rien cloisonner : elle sert la même chose à tout le monde.
//
// D'où deux règles, vérifiées sur toutes les routes montées :
// 1. toute route ouverte à un compte qui n'est pas l'administration de la
//    plateforme lit l'appelant, ou figure ci-dessous avec sa raison ;
// 2. toute route où un patient passe un identifiant est inscrite avec le
//    contrôle qui vérifie que l'objet est bien le sien.
// Une route nouvelle qui ne respecte ni l'une ni l'autre bloque la CI.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

import { ADMINISTRATION_PLATEFORME, inventaireDesRoutes, ouverteA } from './outils/inventaire-routes';

/** Les routes qui servent la même chose à tout le monde, et pourquoi c'est juste. */
const SANS_APPELANT: Record<string, string> = {
  'consentement GET /': 'textes des consentements, les memes pour tous',
  'consentement GET /en-vigueur': 'le texte en vigueur, le meme pour tous',
  'hopital GET /examens': 'catalogue national des examens',
  'medicament GET /': 'catalogue national des medicaments',
  'messagerie GET /appels/serveurs': 'adresses des serveurs d appel, les memes pour tous',
  // Lot T1 : le test de l'appareil avant une consultation en ligne.
  'patient GET /me/teleconsultation/serveurs': 'adresses des serveurs d appel, les memes pour tous',
  'patient GET /me/teleconsultation/test-debit': 'octets au hasard pour mesurer la connexion, rien n est lu',
  'sync GET /config': 'reglages de synchronisation, les memes pour tous',
  'triage POST /evaluer': 'calcul sur les signes envoyes, rien n est lu en base',
  // S3 : le nom du fichier ne porte plus l'identifiant du compte. La route
  // enregistre l'image et rend son adresse ; c'est la mise a jour du profil,
  // qui lit l'appelant, qui la rattache a quelqu'un.
  'upload POST /avatar': 'enregistre une image sous un nom aleatoire ; le profil la rattache',
  'vaccination GET /stats': 'chiffres agreges par vaccin, aucun nom',
};

/** Les routes où un patient passe un identifiant, et le contrôle qui vérifie que c'est le sien. */
const PATIENT_AVEC_IDENTIFIANT: Record<string, string> = {
  'auth DELETE /sessions/:id': 'fermerSession : filtre sur idUtilisateur',
  // A3 : le document imprimable, le patient pour les siens seulement.
  'documents-medicaux GET /:id/document': 'documentImprimable : le patient du document, ou un praticien de la structure',
  // Lot T3 : la salle d'attente de la seance en ligne.
  'patient POST /me/teleconsultations/:id/salle': 'entrerDansLaSalle : rendez-vous du patient connecte',
  'patient POST /me/teleconsultations/:id/salle/quitter': 'quitterLaSalle : rendez-vous du patient connecte',
  // Lot T4 : ce que le patient declare lui-meme avant la seance.
  'patient POST /me/teleconsultations/:id/constantes': 'declarerConstantes : rendez-vous du patient connecte',
  // Lot T6 : annuler, demander une autre heure, choisir apres une annulation.
  'patient POST /me/teleconsultations/:id/annuler': 'annulerParPatient : rendez-vous du patient connecte',
  'patient POST /me/teleconsultations/:id/autre-heure': 'demanderAutreHeure : rendez-vous du patient connecte',
  'patient POST /me/teleconsultations/:id/seconde-chance': 'demanderSecondeChance : rendez-vous du patient connecte',
  'patient POST /me/teleconsultations/:id/seconde-chance/vue': 'marquerSecondeChanceVue : rendez-vous du patient connecte',
  'patient POST /me/teleconsultations/:id/choix': 'choisirApresAnnulation : rendez-vous du patient connecte',
  'commande POST /:id/reponse-partielle': 'repondrePropositionPartielle : patient de la commande',
  'commande POST /:id/mode-remise': 'choisirModeRemise : patient de la commande',
  'commande POST /:id/heure-livraison': 'changerHeureLivraison : patient de la commande',
  'commande POST /:id/payer': 'initierPaiementCommande : patient de la commande',
  'commande POST /:id/annuler': 'annulerCommande : assertPeutLireCommande',
  'commande GET /:id/alternatives': 'pharmaciesAlternatives : patient ou prescripteur',
  'commande GET /:id': 'assertPeutLireCommande',
  'consultation GET /:id/compte-rendu': 'documentConsultation : assertCanAccessConsultation',
  'course GET /commande/:idCommande/offres': 'offresDeMaCommande : patient de la commande',
  'course GET /:id/suivi': 'suiviDeLaCourse : patient de la commande',
  'course POST /commande/:idCommande/choisir': 'choisirOffre : commandeDuPatient',
  'course POST /:id/recu': 'confirmerReception : patient de la commande',
  'course POST /:id/relancer': 'relancerCourse : commandeDuPatient',
  'course POST /:id/renoncer': 'renoncerALaLivraison : commandeDuPatient',
  'fhir GET /patients/:id': 'assertCanAccessPatient',
  'fhir GET /patients/:id/bundle': 'assertCanAccessPatient',
  'fhir GET /consultations/:id': 'assertCanAccessConsultation',
  'notification PUT /:id/lire': 'marquerLue : filtre sur idUtilisateur',
  'ordonnance GET /:id': 'assertCanAccessConsultation',
  'ordonnance GET /:id/document': 'assertCanAccessConsultation',
  'paiement GET /factures/:id/recu': 'documentRecu : facture du patient',
  'paiement GET /:id/statut': 'verifierStatutPaiement : facture du patient',
  'paiement POST /:id/annuler': 'annulerPaiement : facture du patient',
  'patient POST /me/demandes-rendez-vous/:id/annuler': 'annulerDemande : filtre sur idPatient',
  'patient POST /me/acces-dossier/:id/accorder': 'autorisationDuPatient',
  'patient PUT /me/acces-dossier/:id/parties': 'autorisationDuPatient',
  'patient POST /me/acces-dossier/:id/refuser': 'autorisationDuPatient',
  'patient POST /me/acces-dossier/:id/retirer': 'autorisationDuPatient',
  'patient GET /me/demandes-analyse/:id/document': 'documentDemandePourPatient : filtre sur le patient',
  'patient GET /me/demandes-analyse/:id/compte-rendu': 'compteRenduPatient : filtre sur le patient',
  'patient POST /factures-visite/:id/payer': 'payerFactureVisite : filtre sur le patient',
  'patient POST /paiements-visite/:id/verifier': 'verifierPaiementVisite : filtre sur le patient',
};

const routes = inventaireDesRoutes();
const lisentLAppelant = (code: string) => /\.user\b/.test(code);
const reserveeALaPlateforme = (roles: string[] | null) =>
  roles !== null && roles.every((r) => ADMINISTRATION_PLATEFORME.includes(r));

describe('toute route lit son appelant', () => {
  it('le parcours trouve bien les routes', () => {
    expect(routes.length).toBeGreaterThan(400);
  });

  it('aucune route ouverte hors administration ne sert sans regarder qui appelle', () => {
    const fautives = routes
      .filter((r) => r.connectee && !reserveeALaPlateforme(r.roles) && !lisentLAppelant(r.code))
      .map((r) => r.clef)
      .filter((clef) => !SANS_APPELANT[clef]);
    expect(fautives).toEqual([]);
  });

  it('chaque exception existe encore et ignore encore l appelant', () => {
    for (const clef of Object.keys(SANS_APPELANT)) {
      const r = routes.find((x) => x.clef === clef);
      expect({ clef, existe: !!r }).toEqual({ clef, existe: true });
      expect({ clef, ignore: !lisentLAppelant(r!.code) }).toEqual({ clef, ignore: true });
    }
  });
});

describe('un patient ne passe que ses propres identifiants', () => {
  const ouvertesAuPatient = routes.filter((r) => ouverteA(r, 'PATIENT') && r.chemin.includes(':'));

  it('chaque route est inscrite avec son controle', () => {
    const nonInscrites = ouvertesAuPatient.map((r) => r.clef).filter((clef) => !PATIENT_AVEC_IDENTIFIANT[clef]);
    expect(nonInscrites).toEqual([]);
  });

  it('la liste ne garde pas de route disparue', () => {
    const presentes = new Set(ouvertesAuPatient.map((r) => r.clef));
    expect(Object.keys(PATIENT_AVEC_IDENTIFIANT).filter((clef) => !presentes.has(clef))).toEqual([]);
  });

  it('chacune lit l appelant pour faire son controle', () => {
    expect(ouvertesAuPatient.filter((r) => !lisentLAppelant(r.code)).map((r) => r.clef)).toEqual([]);
  });
});
