// La page publique « Nos partenaires » : les pharmacies et les assurances
// inscrites, chacune dans son onglet.
//
// Ce qui est verrouille ici : l'onglet ouvert vient de l'adresse et y
// retourne (on partage le lien des assurances) ; le filtre trouve un lieu
// ecrit sans accent ; l'etat d'ouverture a trois valeurs, jamais deux ; une
// panne de l'API le dit au lieu de pretendre qu'il n'y a aucun partenaire.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { PartenairesView, PharmacieTrouveeView } from '@baobaoheath/shared-types';

import { PartenairesComponent } from './partenaires.component';
import { RechercheService } from '../../../core/services/recherche.service';

const SANS_HORAIRES = { ouvert: null, fermeA: null, prochaine: null };

function pharmacie(sur: Partial<PharmacieTrouveeView> = {}): PharmacieTrouveeView {
  return {
    id: 'ph-1',
    nom: 'Pharmacie Pricemou',
    prefecture: 'Conakry',
    commune: 'Ratoma',
    quartier: 'Kipé',
    telephone: '620000000',
    nombreProduits: 42,
    latitude: 9.6,
    longitude: -13.6,
    ouverture: SANS_HORAIRES,
    ...sur,
  };
}

const DONNEES: PartenairesView = {
  pharmacies: [
    pharmacie(),
    pharmacie({ id: 'ph-2', nom: 'Pharmacie du Port', commune: 'Kaloum', quartier: 'Boulbinet', latitude: null, longitude: null }),
  ],
  assureurs: [{ id: 'as-1', nom: 'Assurance Pricemou', telephone: '621000000' }],
};

function monter(options: { onglet?: string | null; erreur?: boolean } = {}) {
  const { onglet = null, erreur = false } = options;
  const navigations: unknown[] = [];

  TestBed.configureTestingModule({
    imports: [PartenairesComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { queryParamMap: { get: (nom: string) => (nom === 'onglet' ? onglet : null) } } },
      },
      { provide: Router, useValue: { navigate: (...args: unknown[]) => { navigations.push(args); return Promise.resolve(true); } } },
      {
        provide: RechercheService,
        useValue: {
          partenaires: () => (erreur ? throwError(() => new Error('panne')) : of({ success: true, data: DONNEES })),
        },
      },
    ],
  });
  TestBed.overrideComponent(PartenairesComponent, { set: { template: '' } });
  const fixture = TestBed.createComponent(PartenairesComponent);
  fixture.detectChanges();
  return { composant: fixture.componentInstance, navigations };
}

describe('page Nos partenaires : les onglets', () => {
  it('ouvre les pharmacies par defaut, et charge les deux listes', () => {
    const { composant } = monter();
    expect(composant.onglet()).toBe('pharmacies');
    expect(composant.pharmacies().length).toBe(2);
    expect(composant.assureurs().length).toBe(1);
    expect(composant.chargement()).toBe(false);
  });

  it('ouvre les assurances quand l adresse le demande', () => {
    const { composant } = monter({ onglet: 'assurances' });
    expect(composant.onglet()).toBe('assurances');
  });

  it('ignore un onglet inconnu dans l adresse', () => {
    const { composant } = monter({ onglet: 'laboratoires' });
    expect(composant.onglet()).toBe('pharmacies');
  });

  it('met l onglet choisi dans l adresse, sans empiler l historique', () => {
    const { composant, navigations } = monter();
    composant.choisir('assurances');
    expect(composant.onglet()).toBe('assurances');
    const [, extras] = navigations[0] as [unknown, { queryParams: Record<string, unknown>; replaceUrl: boolean }];
    expect(extras.queryParams).toEqual({ onglet: 'assurances' });
    expect(extras.replaceUrl).toBe(true);

    composant.choisir('pharmacies');
    const [, retour] = navigations[1] as [unknown, { queryParams: Record<string, unknown> }];
    expect(retour.queryParams).toEqual({ onglet: null });
  });
});

describe('page Nos partenaires : le filtre', () => {
  it('trouve un quartier ecrit sans accent', () => {
    const { composant } = monter();
    composant.q.set('kipe');
    expect(composant.pharmaciesFiltrees().map((p) => p.id)).toEqual(['ph-1']);
  });

  it('cherche aussi par commune', () => {
    const { composant } = monter();
    composant.q.set('KALOUM');
    expect(composant.pharmaciesFiltrees().map((p) => p.id)).toEqual(['ph-2']);
  });

  it('filtre les assurances par leur nom', () => {
    const { composant } = monter();
    composant.q.set('pricemou');
    expect(composant.assureursFiltres().length).toBe(1);
    composant.q.set('inconnue');
    expect(composant.assureursFiltres().length).toBe(0);
  });

  it('ne pose sur la carte que les officines situees', () => {
    const { composant } = monter();
    expect(composant.pharmaciesSituees().map((p) => p.id)).toEqual(['ph-1']);
  });
});

describe('page Nos partenaires : ce qui est affiche', () => {
  it('ecrit le lieu du plus precis au plus large, sans doublon', () => {
    const { composant } = monter();
    expect(composant.lieuDe({ quartier: 'Kipé', commune: 'Ratoma', prefecture: 'Conakry' })).toBe('Kipé · Ratoma · Conakry');
    expect(composant.lieuDe({ quartier: null, commune: 'Conakry', prefecture: 'Conakry' })).toBe('Conakry');
  });

  it('distingue ouvert, ferme et horaires non renseignes', () => {
    const { composant } = monter();
    expect(composant.etatDe(SANS_HORAIRES).ton).toBe('inconnu');
    expect(composant.etatDe({ ouvert: false, fermeA: null, prochaine: null }).ton).toBe('ferme');
    const ouvert = composant.etatDe({ ouvert: true, fermeA: '20:00', prochaine: null });
    expect(ouvert).toEqual({ cle: 'PUBLIC.MAP.OPEN_UNTIL', heure: '20:00', ton: 'ouvert' });
    // 2026-12-16 : les urgences ouvertes toute la semaine.
    expect(composant.etatDe({ ouvert: true, fermeA: null, permanent: true, prochaine: null }))
      .toEqual({ cle: 'PUBLIC.MAP.OPEN_ALWAYS', ton: 'ouvert' });
  });

  it('une panne de l API est dite, pas confondue avec une liste vide', () => {
    const { composant } = monter({ erreur: true });
    expect(composant.erreur()).toBe(true);
    expect(composant.chargement()).toBe(false);
  });
});
