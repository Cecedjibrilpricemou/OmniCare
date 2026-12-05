// Ce que contient un QR code (2026-12-04) : un lien pour les telephones, le
// code pour les lecteurs de l'application, et l'ancien code brut accepte.
import { codeDepuisQr, lienQr } from './lien-qr';
import { adresseDeLEspace } from '../../core/espace/adresses-espaces';

describe('les liens des QR codes', () => {
  it('fabrique un lien vers la page de verification', () => {
    expect(lienQr('carte', 'ab_C-12/x')).toBe(`${window.location.origin}/q/carte/ab_C-12%2Fx`);
    // Le QR d'une structure, affiche dans l'espace pro, mene au site public.
    expect(lienQr('structure', 'cmst1', 'https://omnicare.example')).toBe('https://omnicare.example/q/structure/cmst1');
    // Le QR du livreur, fabrique dans l'espace pro, mene aussi au site public.
    const pro = { protocol: 'https:', hostname: 'pro.omnicare.pariso.tech', port: '' };
    expect(lienQr('livreur', 'cmliv1', adresseDeLEspace('front', pro))).toBe('https://omnicare.pariso.tech/q/livreur/cmliv1');
  });

  it('relit le code d un lien, quel que soit le domaine', () => {
    expect(codeDepuisQr('https://keneya.example/q/patient/cmabc123def')).toBe('cmabc123def');
    expect(codeDepuisQr(' http://localhost:4200/q/livreur/cm999xyz000/?x=1 ')).toBe('cm999xyz000');
    expect(codeDepuisQr(lienQr('carte', 'jeton_A-1'))).toBe('jeton_A-1');
  });

  it('laisse passer l ancien code brut et les autres liens', () => {
    expect(codeDepuisQr('  cmabc123def  ')).toBe('cmabc123def');
    expect(codeDepuisQr('https://keneya.example/livraison/reception/abc')).toBe('https://keneya.example/livraison/reception/abc');
    expect(codeDepuisQr('https://keneya.example/q/ordonnance/abc')).toBe('https://keneya.example/q/ordonnance/abc');
  });
});
