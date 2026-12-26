// Les parametres de la pharmacie et de l'assureur (lot A, 2026-12-15).
import { entreesParametres, parametresAssureur, parametresPharmacie } from './parametres-structure';

describe('les parametres de la pharmacie', () => {
  it('ses reglages, ranges par theme', () => {
    expect(Object.fromEntries(parametresPharmacie().map((g) => [g.id, g.cartes.map((c) => c.route)]))).toEqual({
      IDENTITE: ['/pharmacien/profil', '/pharmacien/apparence', '/pharmacien/entete'],
      NOTIFICATIONS: ['/pharmacien/notifications'],
      PUBLIC: ['/pharmacien/horaires', '/pharmacien/position'],
      ORGANISATION: ['/pharmacien/equipes'],
      STOCK: ['/pharmacien/seuils'],
      ARGENT: ['/pharmacien/argent', '/pharmacien/assurances'],
      SECURITE: ['/pharmacien/connexions', '/pharmacien/appareils'],
      DONNEES: ['/pharmacien/export'],
      DOSSIER: ['/pharmacien/dossier'],
    });
  });
});

describe('les parametres de l assureur', () => {
  it('son profil, ses couleurs, ses avis par courriel, les appareils de son equipe et ses donnees', () => {
    expect(entreesParametres(parametresAssureur()).map((e) => e.route))
      .toEqual(['/assureur/profil', '/assureur/apparence', '/assureur/notifications', '/assureur/appareils', '/assureur/export']);
  });
});

describe('les cartes a plat, pour le fil d Ariane', () => {
  it('gardent libelle, icone et route, sans la phrase', () => {
    const [premiere] = entreesParametres(parametresPharmacie());
    expect(premiere).toEqual({ labelKey: 'PROFIL_STRUCTURE.NAV', icon: 'pi-id-card', route: '/pharmacien/profil' });
  });
});
