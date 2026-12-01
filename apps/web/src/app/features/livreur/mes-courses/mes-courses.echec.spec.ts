// L'echec d'une livraison (EF-10-08) : le livreur signale, avec un motif,
// qu'il n'a pas pu remettre le colis ; « autre » se precise.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CourseLivreurView } from '@baobaoheath/shared-types';

import { LivreurMesCoursesComponent } from './mes-courses.component';
import { CourseService } from '../../../core/services/course.service';

const COURSE = {
  id: 'course-1', numero: 'LV-2026-000001', statut: 'EN_COURS', quartier: 'Kipé', prefecture: 'Conakry',
  prixGnf: 15000, delaiAnnonceMinutes: 25, creeeLe: '2026-11-11T09:00:00.000Z',
  attribueeLe: null, remiseLe: null, livreeLe: null, pharmacie: { id: 'ph-1', nom: 'Pharmacie Nounie' },
  patient: { prenom: 'Awa', nom: 'Diallo', telephone: '+224600000000' },
} as CourseLivreurView;

function monter(course: CourseLivreurView) {
  const signalerEchec = vi.fn(() => of({ success: true, data: {} }));
  const mesCourses = vi.fn(() => of({ success: true, data: { qrCode: '', courses: [course] } }));
  TestBed.configureTestingModule({
    imports: [LivreurMesCoursesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: CourseService, useValue: { mesCourses, signalerEchec } },
      { provide: ToastrService, useValue: { success() {}, error() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(LivreurMesCoursesComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, signalerEchec, mesCourses };
}

describe('mes courses : je n ai pas pu livrer', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('le bouton n apparait que pendant la livraison', () => {
    expect(monter(COURSE).el.querySelector('[data-action="echec"]')).not.toBeNull();
    TestBed.resetTestingModule();
    expect(monter({ ...COURSE, statut: 'ATTRIBUEE' }).el.querySelector('[data-action="echec"]')).toBeNull();
  });

  it('envoie le motif choisi, puis recharge la liste', () => {
    const { fixture, el, signalerEchec, mesCourses } = monter(COURSE);
    el.querySelector<HTMLButtonElement>('[data-action="echec"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLInputElement>('[data-motif="INJOIGNABLE"]')!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-action="confirmer-echec"]')!.click();

    expect(signalerEchec).toHaveBeenCalledWith('course-1', { motif: 'INJOIGNABLE' });
    expect(mesCourses).toHaveBeenCalledTimes(2);
  });

  it('« autre » attend une precision avant d envoyer', () => {
    const { c, signalerEchec } = monter(COURSE);
    c.ouvrirEchec(COURSE);
    c.motifEchec.set('AUTRE');
    expect(c.peutSignalerEchec()).toBe(false);
    c.signalerEchec();
    expect(signalerEchec).not.toHaveBeenCalled();

    c.detailEchec.set('Portail ferme, personne');
    c.signalerEchec();
    expect(signalerEchec).toHaveBeenCalledWith('course-1', { motif: 'AUTRE', detail: 'Portail ferme, personne' });
  });

  it('en echec, le livreur garde le colis et attend la pharmacie', () => {
    const { el } = monter({ ...COURSE, statut: 'ECHEC_LIVRAISON' });
    expect(el.querySelector('[data-action="echec"]')).toBeNull();
    expect(el.querySelector('[data-role="attente-pharmacie"]')).not.toBeNull();
  });
});
