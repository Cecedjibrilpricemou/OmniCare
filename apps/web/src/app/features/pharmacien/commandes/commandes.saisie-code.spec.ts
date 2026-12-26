// Sans camera, la pharmacie tape le code ecrit sous le QR du livreur.
// « Saisir le code a la main » fermait le scanner sans rien proposer : le
// colis ne pouvait plus etre remis (trouve par le parcours e2e de livraison).
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CommandeView } from '@baobaoheath/shared-types';

import { PharmacienCommandesComponent } from './commandes.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { CourseService } from '../../../core/services/course.service';

function commande(): CommandeView {
  return {
    id: 'cmd-1', statut: 'PRETE_POUR_LIVRAISON', modeRemise: 'LIVRAISON',
    idCourse: 'course-1', statutCourse: 'ATTRIBUEE',
    creeLe: '2026-11-06T08:00:00.000Z', numeroOrdonnance: 'OR-2026-000001',
    patient: { id: 'p-1', prenom: 'Fanta', nom: 'Camara' },
    lignes: [], reponses: [], estLaMienne: true,
  } as CommandeView;
}

function monter() {
  const remettreAuMotard = vi.fn(() => of({ success: true }));
  TestBed.configureTestingModule({
    imports: [PharmacienCommandesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: { commandesDeLaPharmacie: () => of({ success: true, data: [commande()] }) } },
      { provide: CourseService, useValue: { remettreAuMotard } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(PharmacienCommandesComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, remettreAuMotard };
}

describe('pharmacie : remettre au livreur sans camera', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('fermer le scanner ouvre le champ du code, sous la bonne commande', () => {
    const { fixture, c, el } = monter();
    expect(el.querySelector('[data-role="code-livreur"]')).toBeNull();

    c.ouvrirScanner(commande());
    c.passerALaSaisie();
    fixture.detectChanges();

    expect(c.scannerPour()).toBeNull();
    expect(el.querySelector('[data-role="code-livreur"] input')).not.toBeNull();
  });

  it('le code tape part au serveur comme un scan, sans les espaces autour', () => {
    const { fixture, c, el, remettreAuMotard } = monter();
    c.ouvrirScanner(commande());
    c.passerALaSaisie();
    fixture.detectChanges();

    const champ = el.querySelector<HTMLInputElement>('[data-role="code-livreur"] input')!;
    champ.value = '  clcodedumotard0001  ';
    champ.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-role="code-livreur"] button[type="submit"]')!.click();

    expect(remettreAuMotard).toHaveBeenCalledWith('course-1', { qrCodeScanne: 'clcodedumotard0001' });
    fixture.detectChanges();
    expect(c.saisiePour()).toBeNull();
  });

  it('rien ne part tant que le champ est vide', () => {
    const { fixture, c, el, remettreAuMotard } = monter();
    c.ouvrirScanner(commande());
    c.passerALaSaisie();
    fixture.detectChanges();

    const bouton = el.querySelector<HTMLButtonElement>('[data-role="code-livreur"] button[type="submit"]')!;
    expect(bouton.disabled).toBe(true);
    c.validerCodeSaisi(commande());
    expect(remettreAuMotard).not.toHaveBeenCalled();
  });
});
