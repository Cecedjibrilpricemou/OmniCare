// Les adresses de l'espace pro et du back-office (PRO_URL, ADMIN_URL).
//
// Le 2026-11-22, ces deux adresses mal saisies dans Dokploy ont arrete toute
// la plateforme : l'API refusait de demarrer pour de simples liens de
// courriel. Ce fichier tient :
//   - une adresse juste passe, sans barre finale ;
//   - les guillemets et les espaces autour sont retires ;
//   - une adresse invalide est ignoree avec un avertissement, sans jamais
//     empecher le demarrage ;
//   - une ligne vide ou absente ne dit rien.
import { z } from 'zod';
import { adresseFacultative } from '../src/config/adresse-facultative';

const PRO = adresseFacultative('PRO_URL');

describe('les adresses facultatives des espaces', () => {
  let avertir: jest.SpyInstance;
  beforeEach(() => { avertir = jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
  afterEach(() => avertir.mockRestore());

  it('une adresse juste passe, sans barre finale', () => {
    expect(PRO.parse('https://pro.omnicare.pariso.tech/')).toBe('https://pro.omnicare.pariso.tech');
    expect(avertir).not.toHaveBeenCalled();
  });

  it('les guillemets et les espaces autour sont retires', () => {
    expect(PRO.parse(' "https://pro.omnicare.pariso.tech" ')).toBe('https://pro.omnicare.pariso.tech');
    expect(PRO.parse("'https://pro.omnicare.pariso.tech'")).toBe('https://pro.omnicare.pariso.tech');
  });

  it('une adresse invalide est ignoree avec un avertissement', () => {
    expect(PRO.parse('pro.omnicare.pariso.tech')).toBeUndefined();
    expect(PRO.parse('ftp://pro.omnicare.pariso.tech')).toBeUndefined();
    expect(avertir).toHaveBeenCalledTimes(2);
    expect(avertir.mock.calls[0][0]).toMatch(/PRO_URL ignoree/);
  });

  // Comme dans env.ts : dans l'objet de configuration, la variable peut
  // manquer tout a fait. La premiere version la refusait, et toute la CI
  // tombait faute de PRO_URL.
  it("dans la configuration, une variable absente est permise", () => {
    const schema = z.object({ PRO_URL: adresseFacultative('PRO_URL'), ADMIN_URL: adresseFacultative('ADMIN_URL') });
    expect(schema.parse({})).toEqual({ PRO_URL: undefined, ADMIN_URL: undefined });
    expect(schema.parse({ PRO_URL: 'nimporte quoi', ADMIN_URL: 'https://admin.omnicare.pariso.tech' }))
      .toEqual({ PRO_URL: undefined, ADMIN_URL: 'https://admin.omnicare.pariso.tech' });
  });

  it('une ligne vide ou absente ne dit rien', () => {
    expect(PRO.parse('')).toBeUndefined();
    expect(PRO.parse(undefined)).toBeUndefined();
    expect(avertir).not.toHaveBeenCalled();
  });

});
