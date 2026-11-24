// L'historique des mouvements, lisible par tout le monde (2026-11-24) : « -1 »
// et « +1000 » ne disaient rien a un nouveau pharmacien. L'ecran dit Entree ou
// Sortie, la quantite avec son unite, sans signe, et la raison en phrase.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { of } from 'rxjs';

import { mouvementLisible } from './mouvement-lisible';
import { PharmacienStocksComponent } from './stocks.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { AuthService } from '../../../core/services/auth.service';

const mvt = (id: string, type: string, quantite: number, motif: string | null, unite = 'boite') => ({
  id, type, quantite, motif, reference: null, creeLe: '2026-11-24T10:00:00.000Z', unite,
  medicament: { id: 'p', libelle: 'Paracetamole' }, lot: null, utilisateur: { id: 'u', prenom: 'Pharmacie', nom: 'Kolopono' },
});

describe('un mouvement en clair', () => {
  it('une vente : Sortie, 1, « vendu au comptoir » avec le numero du reçu', () => {
    expect(mouvementLisible(mvt('a', 'SORTIE', -1, 'Vente VE-2026-000002') as never)).toEqual({
      sens: 'SORTIE', quantite: 1, raison: 'PHARMACIEN.STOCKS.MVT.VENTE', valeurs: { numero: 'VE-2026-000002' },
    });
  });

  it('un reapprovisionnement : Entree, 1000, sans signe', () => {
    expect(mouvementLisible(mvt('b', 'ENTREE', 1000, 'Reapprovisionnement rapide') as never))
      .toMatchObject({ sens: 'ENTREE', quantite: 1000, raison: 'PHARMACIEN.STOCKS.MVT.REAPPRO_RAPIDE' });
  });

  it('une livraison, une ordonnance, une vente annulee, un inventaire', () => {
    expect(mouvementLisible(mvt('c', 'ENTREE', 20, 'Approvisionnement AP-2026-000004') as never))
      .toMatchObject({ raison: 'PHARMACIEN.STOCKS.MVT.LIVRAISON', valeurs: { numero: 'AP-2026-000004' } });
    expect(mouvementLisible(mvt('d', 'SORTIE', -2, 'Delivrance ordonnance cmw123') as never))
      .toMatchObject({ sens: 'SORTIE', quantite: 2, raison: 'PHARMACIEN.STOCKS.MVT.ORDONNANCE' });
    expect(mouvementLisible(mvt('e', 'CORRECTION', 1, 'Annulation vente cmw456: Erreur de saisie') as never))
      .toMatchObject({ sens: 'ENTREE', raison: 'PHARMACIEN.STOCKS.MVT.VENTE_ANNULEE', valeurs: { motif: 'Erreur de saisie' } });
    expect(mouvementLisible(mvt('f', 'AJUSTEMENT', -3, 'Boites abimees') as never))
      .toMatchObject({ sens: 'SORTIE', quantite: 3, raison: 'PHARMACIEN.STOCKS.MVT.INVENTAIRE', valeurs: { motif: 'Boites abimees' } });
  });

  it('un mouvement inconnu garde son texte', () => {
    expect(mouvementLisible(mvt('g', 'ENTREE', 5, 'Don ONG') as never))
      .toMatchObject({ raison: 'PHARMACIEN.STOCKS.MVT.AUTRE', valeurs: { motif: 'Don ONG' } });
  });
});

describe("l'historique a l'ecran", () => {
  function monter() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PharmacienStocksComponent],
      providers: [
        provideZonelessChangeDetection(),
        {
          provide: PharmacienService,
          useValue: {
            getStocks: () => of({ success: true, data: [] }),
            getRayons: () => of({ success: true, data: [] }),
            getMedicaments: () => of({ success: true, data: [] }),
            getMouvementsStock: () => of({ success: true, data: [
              mvt('1', 'SORTIE', -1, 'Vente VE-2026-000002'),
              mvt('2', 'SORTIE', -1, 'Vente VE-2026-000001'),
              mvt('3', 'ENTREE', 1000, 'Reapprovisionnement rapide'),
            ] }),
          },
        },
        { provide: AuthService, useValue: { currentUser: signal({ roleOfficine: 'TITULAIRE' }) } },
      ],
    });
    const fixture = TestBed.createComponent(PharmacienStocksComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { c: fixture.componentInstance, rendre: () => { fixture.detectChanges(); return el; } };
  }

  const lignes = (el: HTMLElement) => [...el.querySelectorAll('.bb-ph-stocks__movement-row')];

  it('plus de « -1 » ni de « +1000 » : la quantite et son unite, sans signe', () => {
    const { rendre } = monter();
    const quantites = lignes(rendre()).map((l) => l.querySelector('.bb-ph-stocks__movement-quantity')!.textContent!.replace(/\s+/g, ' ').trim());
    expect(quantites.every((q) => !/^[+-]/.test(q))).toBe(true);
    expect(quantites[0]).toMatch(/^1 \S+/);
    // « 1 000 » en francais, « 1,000 » avec la langue par defaut des tests.
    expect(quantites[2]).toMatch(/^1[\s,. ]?000 \S+/);
  });

  it('filtre les entrees et les sorties, avec leur nombre', () => {
    const { c, rendre } = monter();
    expect(c.compteParSens()).toEqual({ TOUS: 3, ENTREE: 1, SORTIE: 2 });
    c.sensMouvement.set('ENTREE');
    expect(lignes(rendre())).toHaveLength(1);
    c.sensMouvement.set('SORTIE');
    expect(lignes(rendre())).toHaveLength(2);
  });

  it('chaque cle existe en francais et en anglais', () => {
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr').PHARMACIEN.STOCKS.MVT, en = lire('en').PHARMACIEN.STOCKS.MVT;
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    for (const cle of ['ENTREE', 'SORTIE', 'FILTRE_TOUS', 'FILTRE_ENTREE', 'FILTRE_SORTIE', 'LEGENDE', 'VENTE', 'ORDONNANCE',
      'LIVRAISON', 'REAPPRO_RAPIDE', 'VENTE_ANNULEE', 'INVENTAIRE', 'AUTRE']) {
      expect(typeof fr[cle], cle).toBe('string');
    }
  });
});
