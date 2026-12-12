// Un medecin accepte une demande au cabinet : le patient recoit un e-mail,
// plus jamais de SMS. Ni etablissement ni motif : le lieu est dans son espace.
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

import { envoyerCourrielRendezVousCabinet } from '../src/services/email.service';

const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as { envoyerCourriel: jest.Mock };

const base = { destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', medecin: 'Dr Mamadou Diallo', quand: '20 décembre à 10:00' };

beforeEach(() => envoyerCourriel.mockReset());

const envoye = () => envoyerCourriel.mock.calls[0][0] as { destinataire: string; sujet: string; html: string };

it('dit l heure et le medecin, renvoie a l espace du patient pour le lieu', async () => {
  await envoyerCourrielRendezVousCabinet(base);
  const { destinataire, html, sujet } = envoye();
  expect(destinataire).toBe('a@exemple.gn');
  expect(sujet).toContain('votre rendez-vous est fixé');
  expect(html).toContain('20 décembre à 10:00');
  expect(html).toContain('Dr Mamadou Diallo');
  expect(html).toContain('Le lieu et les détails sont dans votre espace');
  expect(html).toContain('/patient/parcours');
});

it('en anglais pour un patient anglophone', async () => {
  await envoyerCourrielRendezVousCabinet({ ...base, langue: 'en' });
  const { html, sujet } = envoye();
  expect(sujet).toContain('your appointment is booked');
  expect(html).toContain('lang="en"');
});

it('echappe le nom du patient et celui du medecin', async () => {
  await envoyerCourrielRendezVousCabinet({ ...base, prenomNom: '<a href="x">Bah</a>', medecin: '<b>Dr</b>' });
  const { html } = envoye();
  expect(html).not.toContain('<a href="x">');
  expect(html).not.toContain('<b>Dr</b>');
});
