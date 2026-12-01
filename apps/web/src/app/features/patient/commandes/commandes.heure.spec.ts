// L'heure de livraison (EF-10-09) : le patient choisit un jour et une heure
// precise ; il peut la changer tant que le colis n'est pas parti.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CommandeView } from '@baobaoheath/shared-types';

import { PatientCommandesComponent } from './commandes.component';
import { PatientService } from '../../../core/services/patient.service';
import { CourseService } from '../../../core/services/course.service';

function commande(etat: Partial<CommandeView> = {}): CommandeView {
  return {
    id: 'cmd-1', statut: 'PRISE_EN_CHARGE', creeLe: '2026-12-02T07:00:00.000Z', numeroOrdonnance: 'OR-2026-000001',
    pharmacie: { id: 'off-1', nom: 'Pharmacie Kipé' }, lignes: [], reponses: [], modeRemise: null,
    idCourse: null, statutCourse: null, livraisonSouhaiteeA: null,
    ...etat,
  } as unknown as CommandeView;
}

function monter(commandes: CommandeView[]) {
  const choisirModeRemise = vi.fn(() => of({ success: true, data: commandes[0] }));
  const changerHeureLivraison = vi.fn(() => of({ success: true, data: commandes[0] }));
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
          alternativesCommande: () => of({ success: true, data: { produits: [], completes: [], paires: [] } }),
          choisirModeRemise, changerHeureLivraison,
        },
      },
      { provide: CourseService, useValue: { offresCommande: () => of({ success: true, data: [] }) } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(PatientCommandesComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, rendre, choisirModeRemise, changerHeureLivraison };
}

describe('patient : l heure de livraison', () => {
  it('« livraison » ouvre le choix de l heure ; rien ne part sans heure', () => {
    const { c, rendre, choisirModeRemise } = monter([commande()]);
    rendre().querySelector<HTMLButtonElement>('[data-mode="LIVRAISON"]')!.click();
    const el = rendre();
    expect(el.querySelector('[data-role="choix-heure"]')).not.toBeNull();
    expect(c.heureChoisie()).toBe('');
    expect(el.querySelector<HTMLButtonElement>('[data-action="confirmer-heure"]')!.disabled).toBe(true);
    expect(choisirModeRemise).not.toHaveBeenCalled();
  });

  it('envoie le jour et l heure choisis avec la livraison', () => {
    const { c, choisirModeRemise } = monter([commande()]);
    c.ouvrirHeure(commande(), false);
    const jour = c.jours().at(-1)!;
    c.choisirJour(jour);
    c.heureChoisie.set('10:00');
    c.confirmerHeure();
    expect(choisirModeRemise).toHaveBeenCalledWith('cmd-1', 'LIVRAISON', `${jour}T10:00:00.000Z`);
  });

  it('montre l heure prevue et permet de la changer avant le depart du colis', () => {
    const prevue = commande({ statut: 'PAYEE', modeRemise: 'LIVRAISON', livraisonSouhaiteeA: '2026-12-02T08:45:00.000Z' } as Partial<CommandeView>);
    const { c, rendre, changerHeureLivraison } = monter([prevue]);
    const el = rendre();
    expect(el.querySelector('[data-role="heure-prevue"]')!.textContent).toContain('8 h 45');
    expect(el.querySelector('[data-action="changer-heure"]')).not.toBeNull();

    c.ouvrirHeure(prevue, true);
    const jour = c.jours().at(-1)!;
    c.choisirJour(jour);
    c.heureChoisie.set('09:15');
    c.confirmerHeure();
    expect(changerHeureLivraison).toHaveBeenCalledWith('cmd-1', `${jour}T09:15:00.000Z`);
  });

  it('plus de changement une fois le colis parti', () => {
    const { rendre } = monter([commande({ statut: 'RETIREE', modeRemise: 'LIVRAISON', livraisonSouhaiteeA: '2026-12-02T08:45:00.000Z' } as Partial<CommandeView>)]);
    expect(rendre().querySelector('[data-action="changer-heure"]')).toBeNull();
  });
});
