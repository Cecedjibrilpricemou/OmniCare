// L'echec d'une livraison (EF-10-08) : la pharmacie voit le motif et decide,
// nouvelle tentative ou retour du colis.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CommandeView } from '@baobaoheath/shared-types';

import { PharmacienCommandesComponent } from './commandes.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { CourseService } from '../../../core/services/course.service';

function commande(etat: Partial<CommandeView> = {}): CommandeView {
  return {
    id: 'cmd-1', statut: 'RETIREE', modeRemise: 'LIVRAISON',
    idCourse: 'course-1', statutCourse: 'ECHEC_LIVRAISON',
    echecLivraison: { motif: 'ABSENT', detail: 'Personne au portail', tentatives: 1 },
    creeLe: '2026-11-06T08:00:00.000Z', numeroOrdonnance: 'OR-2026-000001',
    patient: { id: 'p-1', prenom: 'Fanta', nom: 'Camara' },
    lignes: [], reponses: [], estLaMienne: true,
    ...etat,
  } as CommandeView;
}

function monter(commandes: CommandeView[]) {
  const nouvelleTentative = vi.fn(() => of({ success: true, data: {} }));
  const retourColis = vi.fn(() => of({ success: true, data: {} }));
  TestBed.configureTestingModule({
    imports: [PharmacienCommandesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: { commandesDeLaPharmacie: () => of({ success: true, data: commandes }) } },
      { provide: CourseService, useValue: { nouvelleTentative, retourColis } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(PharmacienCommandesComponent);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, nouvelleTentative, retourColis };
}

describe('pharmacie : la livraison n a pas abouti', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('montre le detail donne par le livreur et les deux choix', () => {
    const { el } = monter([commande()]);
    expect(el.querySelector('[data-role="echec-livraison"]')!.textContent).toContain('Personne au portail');
    expect(el.querySelector('[data-action="nouvelle-tentative"]')).not.toBeNull();
    expect(el.querySelector('[data-action="retour-colis"]')).not.toBeNull();
    // Le bon de remise ne se reimprime pas pendant l'echec.
    expect(el.querySelector('[data-action="bon-de-remise"]')).toBeNull();
  });

  it('nouvelle tentative et retour appellent la course', () => {
    const { el, nouvelleTentative, retourColis } = monter([commande()]);
    el.querySelector<HTMLButtonElement>('[data-action="nouvelle-tentative"]')!.click();
    expect(nouvelleTentative).toHaveBeenCalledWith('course-1');
    el.querySelector<HTMLButtonElement>('[data-action="retour-colis"]')!.click();
    expect(retourColis).toHaveBeenCalledWith('course-1');
  });

  it('rien de tout cela pendant une livraison normale', () => {
    const { el } = monter([commande({ statutCourse: 'EN_COURS', echecLivraison: null })]);
    expect(el.querySelector('[data-role="echec-livraison"]')).toBeNull();
    expect(el.querySelector('[data-action="nouvelle-tentative"]')).toBeNull();
  });
});
