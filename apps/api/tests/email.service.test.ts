// Deux defauts constates le 2026-11-18 en debranchant Gmail :
//
//  - l'objet du courriel de reinitialisation etait ecrit entre guillemets
//    simples, « '...${nom}' » : les destinataires recevaient la variable en
//    toutes lettres dans l'objet du message.
//  - les deux courriels de bienvenue pointaient vers
//    http://localhost:4200/auth/login, ecrit en dur. En production, le bouton
//    « Se connecter » menait nulle part, alors que FRONTEND_URL existait.
//
// Les deux se voient depuis ce qui part reellement : le sujet et le HTML.
jest.mock('../src/config/env', () => ({
  env: { FRONTEND_URL: 'https://sante.exemple.gn' },
}));
jest.mock('../src/services/courriel.service', () => ({ envoyerCourriel: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn(),
}));

import {
  envoyerAccuseCandidatureLivreur,
  envoyerAnnonceCodeApplication,
  envoyerAccuseDemandeAgrement,
  envoyerDemandeAccesDossier,
  envoyerRefusCandidatureLivreur,
  envoyerRefusDemandeAgrement,
  envoyerSuiviDemandeAgrement,
  envoyerSuiviPharmacieHospitaliere,
  envoyerEmailAdminStructure,
  envoyerEmailAgent,
  envoyerEmailResetMotDePasse,
  envoyerIdentifiantsLivreur,
  envoyerOtpConnexion,
  envoyerReinitialisationAgent,
  envoyerValidationDemandeAgrement,
} from '../src/services/email.service';

const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as {
  envoyerCourriel: jest.Mock;
};
const { getIdentitePlateforme } = jest.requireMock('../src/services/parametres.service') as {
  getIdentitePlateforme: jest.Mock;
};

const IDENTITE = {
  nom: 'Lead Health',
  slogan: 'La sante a portee de main',
  copyright: '(c) Lead Health',
  emailExpediteur: '',
};

/** Le dernier message confie au transport. */
const dernierEnvoi = () => envoyerCourriel.mock.calls.at(-1)![0] as { sujet: string; html: string };

beforeEach(() => {
  jest.clearAllMocks();
  getIdentitePlateforme.mockResolvedValue(IDENTITE);
});

describe('courriels : objet du message', () => {
  it("nomme la plateforme dans l'objet de la reinitialisation, sans laisser la variable", async () => {
    await envoyerEmailResetMotDePasse({
      destinataire: 'pro@exemple.gn',
      prenomNom: 'Awa Diallo',
      code: '123456',
      expireDansMinutes: 15,
    });

    const { sujet, html } = dernierEnvoi();
    expect(sujet).toContain('Lead Health');
    expect(sujet).not.toContain('${nom}');
    // Le code est dans le message, pas dans l'objet (ecran verrouille), et
    // le message ne porte plus de lien.
    expect(sujet).not.toContain('123456');
    expect(html).toContain('123456');
    expect(html).not.toMatch(/href=/);
  });

  it("met le code dans l'objet du courriel de connexion", async () => {
    await envoyerOtpConnexion({
      destinataire: 'pro@exemple.gn',
      prenomNom: 'Awa Diallo',
      code: '123456',
      expireDansMinutes: 10,
    });

    const { sujet, html } = dernierEnvoi();
    expect(sujet).toContain('123456');
    expect(html).toContain('123456');
  });
});

describe('courriels : lien de connexion', () => {
  const bienvenueAdmin = () =>
    envoyerEmailAdminStructure({
      destinataire: 'admin@exemple.gn',
      prenomNom: 'Awa Diallo',
      nomStructure: 'Pharmacie du Port',
      telephone: '+224600000000',
      motDePasseTemporaire: 'temporaire',
    });

  const bienvenueAgent = () =>
    envoyerEmailAgent({
      destinataire: 'agent@exemple.gn',
      prenomNom: 'Awa Diallo',
      role: 'PHARMACIEN',
      nomStructure: 'Pharmacie du Port',
      telephone: '+224600000000',
      motDePasseTemporaire: 'temporaire',
    });

  it.each([
    ["l'admin de structure", bienvenueAdmin],
    ["l'agent", bienvenueAgent],
  ])('mene a l adresse deployee dans le courriel de %s', async (_titre, envoyer) => {
    await envoyer();

    const { html } = dernierEnvoi();
    expect(html).toContain('https://sante.exemple.gn/auth/login');
    expect(html).not.toContain('localhost:4200');
  });
});

// P9 : le registre des envois garde le contenu d'un courriel en echec pour le
// relancer. Un courriel qui porte un secret - code, lien de reinitialisation,
// mot de passe - doit etre marque sensible, ou le secret finirait en base.
describe('courriels : ceux qui portent un secret sont sensibles', () => {
  const SECRET = 'Secret-7Qx';
  const base = { destinataire: 'pro@exemple.gn', prenomNom: 'Awa Diallo' };

  it.each([
    ['le code de connexion', () => envoyerOtpConnexion({ ...base, code: SECRET, expireDansMinutes: 10 })],
    ['la reinitialisation', () => envoyerEmailResetMotDePasse({ ...base, code: SECRET, expireDansMinutes: 15 })],
    ["les identifiants d'un admin", () => envoyerEmailAdminStructure({ ...base, nomStructure: 'P', telephone: '6', motDePasseTemporaire: SECRET })],
    ["les identifiants d'un agent", () => envoyerEmailAgent({ ...base, role: 'PHARMACIEN', nomStructure: 'P', telephone: '6', motDePasseTemporaire: SECRET })],
    ["l'acceptation d'un dossier", () => envoyerValidationDemandeAgrement({ ...base, nomStructure: 'P', numero: 'D-1', motif: 'ok', telephone: '6', motDePasseTemporaire: SECRET })],
    ["les identifiants d'un livreur", () => envoyerIdentifiantsLivreur({ ...base, telephone: '6', motDePasseTemporaire: SECRET })],
    ["le nouveau mot de passe d'un agent", () => envoyerReinitialisationAgent({ ...base, nomStructure: 'P', motDePasseTemporaire: SECRET })],
  ])('%s', async (_titre, envoyer) => {
    await envoyer();
    const envoi = envoyerCourriel.mock.calls.at(-1)![0] as { html: string; sensible?: boolean };
    expect(envoi.html).toContain(SECRET);
    expect(envoi.sensible).toBe(true);
  });

  it("un simple accuse de reception ne l'est pas : il peut etre relance", async () => {
    await envoyerAccuseDemandeAgrement({ ...base, nomStructure: 'P', numero: 'D-1' });
    expect((envoyerCourriel.mock.calls.at(-1)![0] as { sensible?: boolean }).sensible).toBeUndefined();
  });
});

// P9 : la reponse a sa propre demande part meme si la personne a coupe les
// courriels ; une simple notification suit son choix.
describe('courriels : ceux qui partent quel que soit le choix de la personne', () => {
  const base = { destinataire: 'pro@exemple.gn', prenomNom: 'Awa Diallo' };
  const dernier = () => envoyerCourriel.mock.calls.at(-1)![0] as { obligatoire?: boolean; sensible?: boolean };

  it.each([
    ["l'accuse d'une demande d'agrement", () => envoyerAccuseDemandeAgrement({ ...base, nomStructure: 'P', numero: 'D-1' })],
    ["le refus d'une demande d'agrement", () => envoyerRefusDemandeAgrement({ ...base, nomStructure: 'P', numero: 'D-1', motif: 'pieces illisibles' })],
    ["le suivi d'une demande d'agrement", () => envoyerSuiviDemandeAgrement({ ...base, nomStructure: 'P', numero: 'D-1', motif: 'en cours' })],
    ["le suivi d'une pharmacie hospitaliere", () => envoyerSuiviPharmacieHospitaliere({ ...base, nomPharmacie: 'P', nomHopital: 'H', numero: 'D-1', etape: 'RECUE' })],
    ["l'accuse d'une candidature de livreur", () => envoyerAccuseCandidatureLivreur({ ...base, numero: 'L-1' })],
    ["le refus d'une candidature de livreur", () => envoyerRefusCandidatureLivreur({ ...base, numero: 'L-1', motif: 'permis expire' })],
  ])('%s', async (_t, envoyer) => {
    await envoyer();
    expect(dernier().obligatoire).toBe(true);
  });

  it("une demande d'acces au dossier suit le choix de la personne (elle la voit aussi dans l'application)", async () => {
    await envoyerDemandeAccesDossier({ ...base, medecin: 'Dr Camara', quand: 'demain 10 h' });
    expect(dernier().obligatoire).toBeUndefined();
    expect(dernier().sensible).toBeUndefined();
  });
});

// 2026-12-28 : l'application d'authentification devient obligatoire. Le
// courriel dit qui decide, quoi installer, les etapes, et a qui s'adresser.
describe('courriels : annonce de l application d authentification', () => {
  const base = { destinataire: 'a@exemple.gn', prenomNom: 'Mariama Sylla' };

  it('exigee par la structure : son nom, les deux applications, les etapes, le recours au directeur', async () => {
    await envoyerAnnonceCodeApplication({ ...base, evenement: 'EXIGE', structure: 'Clinique <Ratoma>' });
    const { sujet, html } = dernierEnvoi();
    expect(sujet).toBe('Lead Health : l’application d’authentification devient obligatoire');
    expect(html).toContain('Clinique &lt;Ratoma&gt; exige désormais');
    expect(html).not.toContain('<Ratoma>');
    expect(html).toContain('Google Authenticator');
    expect(html).toContain('Microsoft Authenticator');
    expect(html).toContain('codes de secours');
    expect(html).toContain('l’administrateur de Clinique &lt;Ratoma&gt;');
    expect(html).toContain('https://sante.exemple.gn/auth/login');
  });

  it('exigee par la plateforme : le recours est le super administrateur', async () => {
    await envoyerAnnonceCodeApplication({ ...base, evenement: 'EXIGE' });
    expect(dernierEnvoi().html).toContain('administrateur de structure');
    expect(dernierEnvoi().html).toContain('le super administrateur');
  });

  it('levee : retour au code par e-mail ; en anglais pour qui lit l anglais', async () => {
    await envoyerAnnonceCodeApplication({ ...base, evenement: 'LEVE', structure: 'Labo', langue: 'en' });
    const { sujet, html } = dernierEnvoi();
    expect(sujet).toBe('Lead Health: the authenticator app is no longer required');
    expect(html).toContain('you will again receive a code by email');
  });
});
