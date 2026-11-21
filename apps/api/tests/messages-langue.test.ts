// P9 : les messages sortants dans la langue du destinataire.
//
// Ce que ce fichier tient :
//   - chaque texte de SMS existe en anglais, et le francais reste le defaut ;
//   - un SMS en anglais ne fuit pas plus qu'un SMS en francais : les mots de
//     soin anglais sont refuses au point de sortie, comme les francais ;
//   - les quatre courriels envoyes a un compte existant (code de connexion,
//     mot de passe oublie, mot de passe reinitialise, demande d'acces au
//     dossier) partent dans sa langue, sujet compris.
jest.mock('../src/config/env', () => ({ env: { FRONTEND_URL: 'https://sante.exemple.gn' } }));
jest.mock('../src/services/courriel.service', () => ({ envoyerCourriel: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KENEYA', slogan: 'La sante', copyright: '(c) KENEYA', emailExpediteur: '' }),
}));
jest.mock('../src/config/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn(), debug: jest.fn(), info: jest.fn() } }));

import {
  formaterQuand,
  langueDe,
  messageCodeChangementNumero,
  messageDeRepli,
  messageDemarche,
  messageEcheance,
  messageNotificationEnAttente,
  messageNumeroRemplace,
  messagePatientInformation,
  messageProfessionnelIntervention,
  messageProfessionnelUrgent,
  messageRendezVous,
  messageStockCritique,
  motInterditDans,
} from '../src/services/message-sortant.service';
import {
  envoyerDemandeAccesDossier,
  envoyerEmailResetMotDePasse,
  envoyerOtpConnexion,
  envoyerReinitialisationAgent,
} from '../src/services/email.service';

const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as { envoyerCourriel: jest.Mock };
const dernier = () => envoyerCourriel.mock.calls.at(-1)![0] as { sujet: string; html: string; sensible?: boolean };

const N = 'KENEYA';
const EN: [string, string][] = [
  ['repli', messageDeRepli(N, 'en')],
  ['information', messagePatientInformation(N, 'en')],
  ['en attente', messageNotificationEnAttente(N, 'en')],
  ['rendez-vous avec lieu', messageRendezVous(N, '12 November at 10:30', 'Clinique du Port', 'en')],
  ['rendez-vous sans lieu', messageRendezVous(N, '12 November at 10:30', undefined, 'en')],
  ['demarche acceptee', messageDemarche(N, true, 'CHU Donka', 'en')],
  ['demarche refusee', messageDemarche(N, false, 'CHU Donka', 'en')],
  ['urgent', messageProfessionnelUrgent(N, 'DA-2026-000001', 'en')],
  ['intervention', messageProfessionnelIntervention(N, 'DA-2026-000001', 'en')],
  ['stock', messageStockCritique(N, 'en')],
  ['echeance', messageEcheance(N, '12 November 2026', 'en')],
  ['code', messageCodeChangementNumero('123456', 10, 'en')],
  ['numero remplace', messageNumeroRemplace('•••••99', 'en')],
];

/** Assez de mots francais courants pour reconnaitre un texte non traduit. */
const FRANCAIS = /\b(votre|vous|rendez-vous|connectez|demande|requiert|echeance|numero)\b/i;

beforeEach(() => jest.clearAllMocks());

describe('les SMS en anglais', () => {
  it.each(EN)('%s : en anglais, sans mot de soin', (_t, texte) => {
    expect(texte).not.toMatch(FRANCAIS);
    expect(motInterditDans(texte)).toBeNull();
  });

  it('le francais reste le defaut', () => {
    expect(messageDeRepli(N)).toBe(`${N}: une information vous attend dans votre espace. Connectez-vous.`);
    expect(messageRendezVous(N, '12 novembre a 10:30', 'Clinique du Port')).toBe(`${N}: rendez-vous le 12 novembre a 10:30 a Clinique du Port.`);
    expect(messageProfessionnelUrgent(N, 'DA-1')).toContain('attention immediate');
  });

  it('un lieu revelateur disparait aussi en anglais', () => {
    expect(messageRendezVous(N, '12 November', 'Centre de depistage X', 'en')).toBe(`${N}: appointment on 12 November. Place and details in your account.`);
  });

  it.each(['results', 'vaccine', 'diagnosis', 'treatment', 'pregnancy', 'medication', 'samples'])(
    "le mot de soin anglais « %s » est refuse au point de sortie, comme un mot francais",
    (mot) => expect(motInterditDans(`${N}: your ${mot} are ready.`)).toBe(mot),
  );

  it("la langue d'un compte : l'anglais seulement s'il est choisi", () => {
    expect(langueDe({ langue: 'en' })).toBe('en');
    expect(langueDe({ langue: 'fr' })).toBe('fr');
    expect(langueDe({ langue: 'es' })).toBe('fr');
    expect(langueDe({})).toBe('fr');
    expect(langueDe(null)).toBe('fr');
  });

  it("une date, dans la langue et a l'heure de Conakry", () => {
    const d = new Date('2026-11-12T10:30:00Z');
    expect(formaterQuand(d, 'en')).toBe('12 November at 10:30');
    expect(formaterQuand(d, 'fr')).toBe('12 novembre à 10:30');
    expect(formaterQuand(d, 'en', false)).toBe('12 November');
  });
});

describe('les courriels a un compte existant, dans sa langue', () => {
  const base = { destinataire: 'awa@exemple.gn', prenomNom: 'Awa Diallo' };

  it('le code de connexion', async () => {
    await envoyerOtpConnexion({ ...base, code: '482913', expireDansMinutes: 10, langue: 'en' });
    expect(dernier().sujet).toBe('KENEYA verification code: 482913');
    expect(dernier().html).toContain('<html lang="en">');
    expect(dernier().html).toContain('Hello Awa Diallo,');
    expect(dernier().html).toContain('482913');
    expect(dernier().html).not.toMatch(/Bonjour|Utilisez le code/);
    expect(dernier().sensible).toBe(true);
  });

  it('le mot de passe oublie', async () => {
    await envoyerEmailResetMotDePasse({ ...base, lienReset: 'https://sante.exemple.gn/r?jeton=abc', expireDansMinutes: 30, langue: 'en' });
    expect(dernier().sujet).toBe('Reset your KENEYA password');
    expect(dernier().html).toContain('Reset my password');
    expect(dernier().html).not.toMatch(/Bonjour|Réinitialiser mon mot de passe/);
    expect(dernier().sensible).toBe(true);
  });

  it('le mot de passe reinitialise par l administrateur', async () => {
    await envoyerReinitialisationAgent({ ...base, nomStructure: 'Pharmacie du Port', motDePasseTemporaire: 'Tmp-9x', langue: 'en' });
    expect(dernier().sujet).toBe('Your KENEYA password has been reset');
    expect(dernier().html).toContain('This message was sent to you automatically by KENEYA');
    expect(dernier().html).not.toMatch(/Bonjour|adressé automatiquement/);
    expect(dernier().sensible).toBe(true);
  });

  it("la demande d'acces au dossier", async () => {
    await envoyerDemandeAccesDossier({ ...base, medecin: 'Dr Camara', quand: '12 November at 10:30', langue: 'en' });
    expect(dernier().sujet).toBe('A doctor is asking to access your KENEYA record');
    expect(dernier().html).toContain('Answer the request');
    expect(dernier().html).not.toMatch(/Bonjour|Répondre à la demande/);
    expect(dernier().sensible).toBeUndefined();
  });

  it('sans langue, ou en francais, rien ne change', async () => {
    await envoyerOtpConnexion({ ...base, code: '482913', expireDansMinutes: 10 });
    expect(dernier().sujet).toBe('Code de verification KENEYA: 482913');
    expect(dernier().html).toContain('<html lang="fr">');
    await envoyerDemandeAccesDossier({ ...base, medecin: 'Dr Camara', quand: '12 novembre', langue: 'fr' });
    expect(dernier().html).toContain('Répondre à la demande');
    expect(dernier().html).toContain('adressé automatiquement');
  });
});
