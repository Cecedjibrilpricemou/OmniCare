// Un serveur injoignable n'est pas un mauvais mot de passe.
//
// En production, nginx relaie /api : une API arretee ne donne pas un statut 0
// mais un 502 (ou 503/504) avec une page HTML. Sans ce cas, la connexion
// affichait « identifiants incorrects » a quelqu'un dont le mot de passe etait
// juste.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { messageErreurConnexion } from './login.component';

const fr = JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', 'fr.json'), 'utf8'));
const t = (cle: string) => cle.split('.').reduce<any>((o, k) => o?.[k], fr) ?? cle;
const INJOIGNABLE = fr.AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE;

describe('message d\'erreur de connexion', () => {
  // 2026-12-13 : la personne ne sait pas ce qu'est un serveur ni une API. On
  // lui dit quoi faire : verifier sa connexion internet.
  it('le message de reseau ne parle ni de serveur ni d API, en francais comme en anglais', () => {
    const en = JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', 'en.json'), 'utf8'));
    for (const catalogue of [fr, en]) {
      for (const texte of [catalogue.AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE, catalogue.AUTH.FORGOT.ERR_RESEAU]) {
        expect(texte).not.toMatch(/serveur|server|\bAPI\b/i);
        expect(texte).toMatch(/internet/i);
      }
    }
  });

  it('status 0 : serveur injoignable', () => {
    expect(messageErreurConnexion(t, { status: 0 }, 'AUTH.LOGIN.ERR_CREDENTIALS')).toBe(INJOIGNABLE);
  });

  for (const status of [502, 503, 504]) {
    it(`${status} renvoyé par le relais : serveur injoignable, pas « identifiants incorrects »`, () => {
      const err = { status, error: '<html><body>Bad Gateway</body></html>' };
      expect(messageErreurConnexion(t, err, 'AUTH.LOGIN.ERR_CREDENTIALS')).toBe(INJOIGNABLE);
    });
  }

  // L'API elle-meme peut repondre 503, avec un message precis : le mot de
  // passe est juste mais le code OTP n'a pas pu partir. Afficher « serveur
  // injoignable » faisait chercher une panne de reseau qui n'existait pas
  // (constate le 2026-11-06).
  it('503 renvoyé par l’API avec son message : affiche ce message, pas « serveur injoignable »', () => {
    const message = "Mot de passe correct, mais l'envoi du code OTP a echoue. Verifiez l'email du compte ou reessayez";
    const err = { status: 503, error: { success: false, error: message } };
    expect(messageErreurConnexion(t, err, 'AUTH.LOGIN.ERR_CREDENTIALS')).toBe(message);
  });

  it('500 renvoyé par l’API avec son message : affiche ce message', () => {
    const err = { status: 500, error: { success: false, error: 'Erreur interne du serveur' } };
    expect(messageErreurConnexion(t, err, 'AUTH.LOGIN.ERR_CREDENTIALS')).toBe('Erreur interne du serveur');
  });

  it('503 sans message exploitable : serveur injoignable', () => {
    expect(messageErreurConnexion(t, { status: 503, error: { success: false } }, 'AUTH.LOGIN.ERR_CREDENTIALS'))
      .toBe(INJOIGNABLE);
    expect(messageErreurConnexion(t, { status: 503, error: { error: '   ' } }, 'AUTH.LOGIN.ERR_CREDENTIALS'))
      .toBe(INJOIGNABLE);
  });

  it('401 : garde le message du serveur', () => {
    const err = { status: 401, error: { error: 'Identifiants invalides' } };
    expect(messageErreurConnexion(t, err, 'AUTH.LOGIN.ERR_CREDENTIALS')).toBe('Identifiants invalides');
  });

  it('429 : trop de tentatives', () => {
    expect(messageErreurConnexion(t, { status: 429, error: 'Too many' }, 'AUTH.LOGIN.ERR_CREDENTIALS'))
      .toBe(fr.AUTH.LOGIN.ERR_TROP_DE_TENTATIVES);
  });
});

// S1b (2026-12-06) : un compte bloque apres des essais rates. Le message vient
// des traductions (francais ou anglais), avec la duree que donne l'API.
describe('compte bloque', () => {
  const tp = (cle: string, p?: Record<string, string | number>) =>
    Object.entries(p ?? {}).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), t(cle) as string);
  const bloque = (minutes: number) => ({ status: 429, error: { error: 'texte du serveur', code: 'COMPTE_BLOQUE', minutes } });

  it('en minutes sous une heure', () => {
    const m = messageErreurConnexion(tp, bloque(12), 'AUTH.LOGIN.ERR_CREDENTIALS');
    expect(m).toContain('12 min');
    expect(m).toContain('Mot de passe oublié');
  });

  it('en heures au-dela', () => {
    expect(messageErreurConnexion(tp, bloque(1440), 'AUTH.LOGIN.ERR_CREDENTIALS')).toContain('24 h');
  });

  it('le limiteur par adresse garde son propre message', () => {
    expect(messageErreurConnexion(tp, { status: 429 }, 'AUTH.LOGIN.ERR_CREDENTIALS')).toBe(fr.AUTH.LOGIN.ERR_TROP_DE_TENTATIVES);
  });
});
