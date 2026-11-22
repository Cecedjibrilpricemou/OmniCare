// L'espace d'ou vient une demande (V2, docs/V2-TROIS-ESPACES.md).
//
// Ce que ce fichier tient :
//   - sans en-tete, c'est la V1 : tout le monde entre, rien ne change ;
//   - une valeur inconnue ne vaut pas un espace ;
//   - chaque role n'entre que dans son espace ;
//   - le refus dit l'espace du compte, sauf quand c'est l'administration ;
//   - les liens des courriels menent a l'espace du destinataire, ou au site
//     unique tant que son adresse n'est pas posee.
jest.mock('../src/config/env', () => ({ env: { FRONTEND_URL: 'https://omnicare.pariso.tech/', PRO_URL: 'https://pro.omnicare.pariso.tech', ADMIN_URL: undefined } }));

import { adresseDeLEspaceDuRole, espaceDeLaDemande, HorsEspaceError, roleDansLEspace, verifierEspace } from '../src/utils/espace';

describe("l'espace de la demande", () => {
  it("sans en-tete, ou avec une valeur inconnue : la V1", () => {
    expect(espaceDeLaDemande({})).toBeNull();
    expect(espaceDeLaDemande({ 'x-espace': 'root' })).toBeNull();
    expect(espaceDeLaDemande({ 'x-espace': '' })).toBeNull();
  });

  it('les trois espaces, sans tenir compte de la casse', () => {
    expect(espaceDeLaDemande({ 'x-espace': 'front' })).toBe('front');
    expect(espaceDeLaDemande({ 'x-espace': ' PRO ' })).toBe('pro');
    expect(espaceDeLaDemande({ 'x-espace': ['admin', 'front'] })).toBe('admin');
  });
});

describe('chaque role dans son espace', () => {
  it('en V1, tout le monde entre', () => {
    for (const role of ['PATIENT', 'MEDECIN', 'SUPER_ADMIN']) expect(roleDansLEspace(null, role)).toBe(true);
  });

  it('en V2, chacun dans le sien', () => {
    expect(roleDansLEspace('front', 'PATIENT')).toBe(true);
    expect(roleDansLEspace('front', 'MEDECIN')).toBe(false);
    expect(roleDansLEspace('pro', 'ADMIN_STRUCTURE')).toBe(true);
    expect(roleDansLEspace('pro', 'SUPER_ADMIN')).toBe(false);
    expect(roleDansLEspace('admin', 'SUPER_ADMIN')).toBe(true);
    expect(roleDansLEspace('admin', 'PATIENT')).toBe(false);
  });
});

describe('le refus', () => {
  it("un professionnel apprend son espace ; un administrateur, non", () => {
    const pro = new HorsEspaceError('PHARMACIEN');
    expect(pro.statusCode).toBe(403);
    expect(pro.details).toEqual({ code: 'HORS_ESPACE', espace: 'pro' });
    expect(new HorsEspaceError('SUPER_ADMIN').details).toEqual({ code: 'HORS_ESPACE' });
    expect(() => verifierEspace('front', 'PHARMACIEN')).toThrow(HorsEspaceError);
    expect(() => verifierEspace(null, 'PHARMACIEN')).not.toThrow();
  });
});

describe('les liens des courriels', () => {
  it("menent a l'espace du destinataire, ou au site unique sans adresse posee", () => {
    expect(adresseDeLEspaceDuRole('MEDECIN')).toBe('https://pro.omnicare.pariso.tech');
    expect(adresseDeLEspaceDuRole('PATIENT')).toBe('https://omnicare.pariso.tech');
    // ADMIN_URL n'est pas posee : le site unique.
    expect(adresseDeLEspaceDuRole('SUPER_ADMIN')).toBe('https://omnicare.pariso.tech');
  });
});
