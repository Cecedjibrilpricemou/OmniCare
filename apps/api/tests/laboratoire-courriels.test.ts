// Les courriels du laboratoire remplacent les SMS simules (jamais de SMS).
// Ni etablissement, ni examen, ni resultat : un courriel se lit parfois
// par-dessus une epaule.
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

import { envoyerCourrielLaboratoire } from '../src/services/email.service';
import { motInterditDans } from '../src/services/message-sortant.service';

const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as { envoyerCourriel: jest.Mock };

const base = { destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah' };

beforeEach(() => envoyerCourriel.mockReset());

const texte = () => {
  const c = envoyerCourriel.mock.calls[0][0] as { sujet: string; html: string };
  return `${c.sujet} ${c.html}`;
};

it('information : dit qu une information attend, pas laquelle', async () => {
  await envoyerCourrielLaboratoire({ ...base, type: 'INFORMATION' });
  expect(texte()).toContain('Une information vous attend dans votre espace');
  expect(texte().toLowerCase()).not.toMatch(/analyse|labo|r[ée]sultat/);
  expect(texte()).toContain('/patient/parcours');
});

it('rendez-vous ailleurs qu a domicile : le lieu reste dans l espace du patient', async () => {
  await envoyerCourrielLaboratoire({ ...base, type: 'RENDEZ_VOUS', quand: '20 décembre à 10:00' });
  expect(texte()).toContain('20 décembre à 10:00');
  expect(texte()).toContain('Le lieu et les consignes sont dans votre espace');
});

it('urgent pour un professionnel : le numero opaque, un lien de connexion, aucun mot de soin', async () => {
  await envoyerCourrielLaboratoire({ ...base, type: 'URGENT', numero: 'DA-2026-000001' });
  expect(texte()).toContain('DA-2026-000001');
  expect(texte()).toMatch(/attention immédiate/);
  expect(texte()).toContain('/auth/login');
  expect(motInterditDans(texte())).toBeNull();
});

it('intervention en anglais', async () => {
  await envoyerCourrielLaboratoire({ ...base, type: 'INTERVENTION', numero: 'DA-2026-000002', langue: 'en' });
  expect(texte()).toContain('Request <strong>DA-2026-000002</strong> requires action');
  expect(texte()).toContain('lang="en"');
});

it('echappe le nom et le numero', async () => {
  await envoyerCourrielLaboratoire({ ...base, prenomNom: '<a href="x">Bah</a>', type: 'INTERVENTION', numero: '<b>1</b>' });
  expect(texte()).not.toContain('<a href="x">');
  expect(texte()).not.toContain('<b>1</b>');
});
