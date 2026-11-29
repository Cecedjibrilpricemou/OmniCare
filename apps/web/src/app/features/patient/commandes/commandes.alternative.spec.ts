// La pharmacie alternative (EF-07-06, 2026-11-29).
//
// Quand aucune pharmacie n'a pris la commande, l'ecran dit ou trouver les
// medicaments : des officines qui ont tout, ou a defaut deux officines qui, a
// elles deux, ont tout. Le patient s'y rend avec son ordonnance ; l'ecran
// conseille d'appeler avant.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CommandeView, PharmacieAlternativeView, PharmaciesAlternativesView } from '@baobaoheath/shared-types';

import { PatientCommandesComponent } from './commandes.component';
import { PatientService } from '../../../core/services/patient.service';
import { CourseService } from '../../../core/services/course.service';

function commande(etat: Partial<CommandeView> = {}): CommandeView {
  return {
    id: 'cmd-1', statut: 'SANS_PHARMACIE', creeLe: '2026-11-29T08:00:00.000Z', numeroOrdonnance: 'OR-2026-000001',
    pharmacie: null, lignes: [], reponses: [],
    ...etat,
  } as unknown as CommandeView;
}

function officine(id: string, proximite: PharmacieAlternativeView['proximite'], produits: string[] = []): PharmacieAlternativeView {
  return {
    id, nom: `Pharmacie ${id}`, prefecture: 'Conakry', commune: 'Ratoma', quartier: 'Kipé', telephone: '620000000',
    ouverture: { ouvert: true, fermeA: '20:00', prochaine: null }, proximite, produits,
  };
}

function monter(commandes: CommandeView[], alternatives: PharmaciesAlternativesView) {
  const appels: string[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PatientCommandesComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      {
        provide: PatientService,
        useValue: {
          mesCommandes: () => of({ success: true, data: commandes }),
          alternativesCommande: (id: string) => { appels.push(id); return of({ success: true, data: alternatives }); },
        },
      },
      { provide: CourseService, useValue: { offresCommande: () => of({ success: true, data: [] }) } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(PatientCommandesComponent);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, appels };
}

const VIDE: PharmaciesAlternativesView = { produits: [], completes: [], paires: [] };

describe('patient : ou trouver ses medicaments', () => {
  it('cherche les alternatives des seules commandes sans pharmacie', () => {
    const { appels } = monter([commande(), commande({ id: 'cmd-2', statut: 'PRISE_EN_CHARGE' })], VIDE);
    expect(appels).toEqual(['cmd-1']);
  });

  it('des officines qui ont tout : nom, proximite, telephone, lien vers la page', () => {
    const { el } = monter([commande()], { ...VIDE, completes: [officine('kipe', 'QUARTIER'), officine('kaloum', 'PREFECTURE')] });
    const officines = el.querySelectorAll('.bb-alt__officine');
    expect(officines).toHaveLength(2);
    expect(officines[0]!.textContent).toContain('Pharmacie kipe');
    expect(officines[0]!.textContent).toContain('Dans votre quartier');
    expect(officines[0]!.querySelector('a[href="tel:620000000"]')).not.toBeNull();
    expect(officines[0]!.querySelector('a[href="/pharmacie/kipe"]')).not.toBeNull();
    // Le conseil d'appeler avant de se deplacer.
    expect(el.querySelector('.bb-alt__conseil')).not.toBeNull();
  });

  it('a defaut, une paire, avec ce que chacune a', () => {
    const { el } = monter([commande()], {
      ...VIDE,
      paires: [{ pharmacies: [officine('a', 'QUARTIER', ['Doliprane 500 mg']), officine('b', 'COMMUNE', ['Amoxicilline 500 mg'])] }],
    });
    expect(el.querySelector('.bb-alt__liste--paire')).not.toBeNull();
    expect(el.querySelector('.bb-alt')!.textContent).toContain('ensemble, ont tout');
    expect(el.querySelector('.bb-alt')!.textContent).toContain('Amoxicilline 500 mg');
  });

  it('personne : le dit, sans conseil d appeler', () => {
    const { el } = monter([commande()], VIDE);
    expect(el.querySelector('.bb-alt')!.textContent).toContain('aucune pharmacie qui a vos médicaments');
    expect(el.querySelector('.bb-alt__conseil')).toBeNull();
  });

  it('chaque cle existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    const cles = Object.keys(fr.PATIENT.COMMANDES).filter((k) => k.startsWith('ALT_'));
    expect(cles.length).toBeGreaterThan(5);
    for (const k of cles) expect(typeof en.PATIENT.COMMANDES[k], k).toBe('string');
  });
});
