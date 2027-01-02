// Lot T2 (2026-12-11) : les courriels de la consultation en ligne.
//
// Ni etablissement, ni motif de la demande, ni motif du refus : un courriel
// se lit parfois par-dessus une epaule. Une seance non payee dit « A payer
// avant l'heure de la seance » et mene a la page des paiements.
process.env['DATABASE_URL'] ??= 'postgresql://u:p@localhost:5432/test';
process.env['JWT_SECRET'] ??= 'secret-de-test-au-moins-32-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'autre-secret-de-test-au-moins-32-car';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/courriel.service', () => ({ envoyerCourriel: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'Keneya', slogan: 'La sante', nomCourt: 'Keneya' }),
}));

import { envoyerCourrielTeleconsultation } from '../src/services/email.service';

const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as { envoyerCourriel: jest.Mock };

const base = { destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', medecin: 'Dr Mamadou Diallo', quand: '20 décembre à 10:00' };

beforeEach(() => envoyerCourriel.mockReset());

const envoye = () => envoyerCourriel.mock.calls[0][0] as { sujet: string; html: string; sensible?: boolean };

it('seance fixee non payee : a payer avant l heure, lien vers les paiements', async () => {
  await envoyerCourrielTeleconsultation({ ...base, type: 'FIXEE', resteGnf: 150_000 });
  const { html, sujet } = envoye();
  expect(sujet).toContain('consultation en ligne est fixée');
  expect(html).toContain('À payer avant l’heure de la séance');
  expect(html).toContain('/patient/paiements');
  expect(html).toContain('Dr Mamadou Diallo');
});

it('seance payee : pas de ligne a payer, lien vers les rendez-vous', async () => {
  await envoyerCourrielTeleconsultation({ ...base, type: 'RAPPEL_VEILLE', resteGnf: 0 });
  const { html } = envoye();
  expect(html).not.toContain('À payer');
  expect(html).toContain('/patient/rendez-vous');
});

it('en anglais pour un patient anglophone', async () => {
  await envoyerCourrielTeleconsultation({ ...base, type: 'RAPPEL_1H', resteGnf: 5000, langue: 'en' });
  const { html, sujet } = envoye();
  expect(sujet).toContain('starts in one hour');
  expect(html).toContain('To pay before the time of the session');
  expect(html).toContain('lang="en"');
});

it('refus : ni motif ni medecin, renvoie a l espace du patient', async () => {
  await envoyerCourrielTeleconsultation({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', type: 'REFUSEE' });
  const { html } = envoye();
  expect(html).toContain('Le motif est dans votre espace');
  expect(html).not.toContain('Dr ');
});

it('echappe le nom du patient', async () => {
  await envoyerCourrielTeleconsultation({ ...base, prenomNom: '<a href="x">Bah</a>', type: 'FIXEE' });
  expect(envoye().html).not.toContain('<a href="x">');
});

it('lot T4 : seance interrompue, sans motif ni montant, la clinique propose une autre heure sans nouveau paiement', async () => {
  await envoyerCourrielTeleconsultation({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', type: 'INTERROMPUE', resteGnf: 5000 });
  const { html, sujet } = envoye();
  expect(sujet).toContain('n’a pas pu avoir lieu');
  expect(html).toContain('sans nouveau paiement');
  expect(html).not.toContain('À payer');
});

it('lot T6 : annulee par la clinique, le delai de 7 jours est dit ; sans choix, remboursement automatique sans montant', async () => {
  await envoyerCourrielTeleconsultation({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', type: 'ANNULEE_CLINIQUE' });
  expect(envoye().html).toContain('Sans choix sous 7 jours');
  envoyerCourriel.mockReset();
  await envoyerCourrielTeleconsultation({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', type: 'REMBOURSEMENT_AUTOMATIQUE', resteGnf: 5000, langue: 'en' });
  const { html, sujet } = envoye();
  expect(sujet).toContain('full refund has been requested');
  expect(html).toContain('/patient/rendez-vous');
  expect(html).not.toMatch(/GNF|To pay/);
});

it('seconde chance : la refaire une fois sans payer, 7 jours pour les disponibilites, sans montant ni medecin', async () => {
  await envoyerCourrielTeleconsultation({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', type: 'SECONDE_CHANCE', resteGnf: 5000 });
  const { html, sujet } = envoye();
  expect(sujet).toContain('vous pouvez la refaire');
  expect(html).toContain('une fois, sans payer');
  expect(html).toContain('sous 7 jours');
  expect(html).toContain('/patient/rendez-vous');
  expect(html).not.toMatch(/GNF|À payer|Dr /);
  envoyerCourriel.mockReset();
  await envoyerCourrielTeleconsultation({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', type: 'SECONDE_CHANCE', langue: 'en' });
  expect(envoye().sujet).toContain('you can do it again');
});

it('lot T6 : paiement arrive trop tard, rendu en entier, sans montant ni medecin', async () => {
  await envoyerCourrielTeleconsultation({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', type: 'PAIEMENT_TARDIF', resteGnf: 5000 });
  const { html, sujet } = envoye();
  expect(sujet).toContain('arrivé trop tard');
  expect(html).toContain('remboursé en entier');
  expect(html).not.toMatch(/GNF|À payer|Dr /);
});
