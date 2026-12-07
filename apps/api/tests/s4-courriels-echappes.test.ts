// S4 : un texte venu d'une personne n'entre jamais tel quel dans le HTML d'un
// courriel.
//
// Le nom d'un compte accepte tout caractere. Insere tel quel, un prenom ecrit
// `<a href="https://piege.example">Cliquez ici</a>` devenait un lien dans un
// courriel signe de la plateforme - le code de connexion, le mot de passe
// oublie, les identifiants d'un nouveau compte. Les courriels ecrits apres le
// 2026-11 echappaient deja ; ces quatre-la, non.
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../src/config/env', () => ({ env: { FRONTEND_URL: 'https://sante.exemple.gn' } }));
jest.mock('../src/services/courriel.service', () => ({ envoyerCourriel: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({ getIdentitePlateforme: jest.fn() }));

import {
  envoyerEmailAdminStructure,
  envoyerEmailAgent,
  envoyerEmailResetMotDePasse,
  envoyerOtpConnexion,
} from '../src/services/email.service';

const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as { envoyerCourriel: jest.Mock };
const { getIdentitePlateforme } = jest.requireMock('../src/services/parametres.service') as {
  getIdentitePlateforme: jest.Mock;
};

const PIEGE = '<a href="https://piege.example">Cliquez ici</a>';
const html = () => (envoyerCourriel.mock.calls.at(-1)![0] as { html: string }).html;
const sujet = () => (envoyerCourriel.mock.calls.at(-1)![0] as { sujet: string }).sujet;

beforeEach(() => {
  jest.clearAllMocks();
  getIdentitePlateforme.mockResolvedValue({ nom: 'Lead Health', slogan: 's', copyright: 'c', emailExpediteur: '' });
});

describe('S4 courriels : le nom d une personne reste du texte', () => {
  it.each([
    ['le code de connexion', () => envoyerOtpConnexion({ destinataire: 'a@b.gn', prenomNom: PIEGE, code: '123456', expireDansMinutes: 10 })],
    ['le code de connexion, en anglais', () => envoyerOtpConnexion({ destinataire: 'a@b.gn', prenomNom: PIEGE, code: '123456', expireDansMinutes: 10, langue: 'en' })],
    ['le mot de passe oublie', () => envoyerEmailResetMotDePasse({ destinataire: 'a@b.gn', prenomNom: PIEGE, code: '123456', expireDansMinutes: 15 })],
    ['le mot de passe oublie, en anglais', () => envoyerEmailResetMotDePasse({ destinataire: 'a@b.gn', prenomNom: PIEGE, code: '123456', expireDansMinutes: 15, langue: 'en' })],
    ['les identifiants d un responsable', () => envoyerEmailAdminStructure({
      destinataire: 'a@b.gn', prenomNom: PIEGE, nomStructure: PIEGE, telephone: PIEGE, motDePasseTemporaire: 'Temp-1234',
    })],
    ['les identifiants d un agent', () => envoyerEmailAgent({
      destinataire: 'a@b.gn', prenomNom: PIEGE, role: 'MEDECIN', nomStructure: PIEGE, telephone: PIEGE, motDePasseTemporaire: 'Temp-1234',
    })],
  ])('%s', async (_nom, envoyer) => {
    await envoyer();
    expect(html()).not.toContain(PIEGE);
    expect(html()).not.toContain('<a href="https://piege.example"');
    expect(html()).toContain('&lt;a href=&quot;https://piege.example&quot;&gt;Cliquez ici&lt;/a&gt;');
  });

  it('l objet, du texte simple, garde le nom de la structure lisible', async () => {
    await envoyerEmailAdminStructure({
      destinataire: 'a@b.gn', prenomNom: 'Awa', nomStructure: 'Clinique Sainte & Fils', telephone: '620000000', motDePasseTemporaire: 'Temp-1234',
    });
    expect(sujet()).toContain('Clinique Sainte & Fils');
    expect(html()).toContain('Clinique Sainte &amp; Fils');
  });
});

describe('S4 courriels : aucune insertion brute dans le fichier', () => {
  // Les champs qui viennent d'une personne ou de son appareil. Dans l'objet
  // et le nom d'expediteur (du texte simple, que le transport encode), ils
  // restent tels quels ; partout ailleurs, `echapperHtml`.
  const CHAMPS = ['prenomNom', 'nomStructure', 'telephone', 'nomPharmacie', 'nomHopital', 'reponse',
    'nomDestinataire', 'appareil', 'quand', 'ipAdresse', 'motif', 'sujet', 'libelle', 'message'];

  it('chaque texte venu d une personne passe par echapperHtml', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'services', 'email.service.ts'), 'utf8');
    const brutes = source.split(/\r?\n/).flatMap((ligne, i) => {
      if (/^\s*(sujet|nomExpediteur):/.test(ligne)) return [];
      return [...ligne.matchAll(/\$\{dto\.([a-zA-Z]+)\}/g)]
        .filter((m) => CHAMPS.includes(m[1]!))
        .map((m) => `ligne ${i + 1} : dto.${m[1]}`);
    });
    expect(brutes).toEqual([]);
  });
});
