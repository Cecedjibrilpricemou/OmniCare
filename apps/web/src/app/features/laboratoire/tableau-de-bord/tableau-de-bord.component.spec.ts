// Tableau de bord du laboratoire : 7 cartes dans une seule grille
// automatique tombaient en 5 + 2 sur un ecran moyen, sans ordre lisible.
//
// Deux groupes : le circuit d'une demande (4 etapes, dans l'ordre du
// travail) et les points d'attention (3 cartes). Chaque groupe a sa grille.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';

import { LaboTableauDeBordComponent } from './tableau-de-bord.component';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { AuthService } from '../../../core/services/auth.service';

const DONNEES = {
  aRecevoir: 3, aPrelever: 2, enAnalyse: 5, aValider: 1,
  urgentes: 1, critiquesNonAccusees: 0, valideesDuJour: 7,
  aConfier: 4, miennes: 2,
  fileUrgente: [], prochainsPrelevements: [],
};

function monter(role = 'ADMIN_STRUCTURE') {
  TestBed.configureTestingModule({
    imports: [LaboTableauDeBordComponent],
    providers: [
      provideZonelessChangeDetection(), provideRouter([]),
      { provide: LaboratoireService, useValue: { tableauDeBord: () => of({ success: true, data: DONNEES }) } },
      { provide: AuthService, useValue: { currentUser: signal({ id: 'u-1', role }) } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(LaboTableauDeBordComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const valeurs = (g: Element) => [...g.querySelectorAll('.bb-stat__value')].map((v) => v.textContent!.trim());

describe('laboratoire : tableau de bord', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('range les cartes en groupes titrés, 4 + 3, puis les laborantins (lot O1)', () => {
    const el = monter();
    const groupes = [...el.querySelectorAll('.bb-labo-groupe')];
    expect(groupes.length).toBe(3);
    expect(groupes.map((g) => g.querySelectorAll('.bb-stat').length)).toEqual([4, 3, 1]);
    for (const g of groupes) expect(g.querySelector('h2')!.textContent!.trim().length).toBeGreaterThan(3);
  });

  it('suit le circuit d’une demande, dans l’ordre du travail', () => {
    const el = monter();
    const [circuit] = el.querySelectorAll('.bb-labo-groupe');
    // à recevoir, à prélever, en analyse, à valider
    expect(valeurs(circuit)).toEqual(['3', '2', '5', '1']);
  });

  it('met à part ce qui demande de l’attention', () => {
    const el = monter();
    const [, attention] = el.querySelectorAll('.bb-labo-groupe');
    // urgentes, critiques non accusées, validées du jour
    expect(valeurs(attention)).toEqual(['1', '0', '7']);
  });

  it('lot O1 : ce qui attend un laborantin ; le laborantin voit aussi les siennes', () => {
    const admin = monter();
    expect(admin.querySelector('[data-role="stat-a-confier"] .bb-stat__value')!.textContent!.trim()).toBe('4');
    expect(admin.querySelector('[data-role="stat-miennes"]')).toBeNull();
    TestBed.resetTestingModule();
    const labo = monter('TECHNICIEN_LABO');
    expect(labo.querySelector('[data-role="stat-miennes"] .bb-stat__value')!.textContent!.trim()).toBe('2');
  });

  it('donne à chaque groupe une grille au nombre de cartes', () => {
    const el = monter();
    const [circuit, attention] = el.querySelectorAll('.bb-labo-groupe .bb-stats');
    expect(circuit.classList).toContain('bb-labo-stats--4');
    expect(attention.classList).toContain('bb-labo-stats--3');
  });
});
