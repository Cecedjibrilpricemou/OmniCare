// Le partage de position pendant la livraison (EF-10-10) : seulement pour une
// course en cours, une position toutes les vingt secondes au plus, et le
// livreur voit ce qui se passe.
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
} as CourseLivreurView;

type Succes = (p: { coords: { latitude: number; longitude: number } }) => void;
type Echec = (e: { code: number }) => void;

function monter(course: CourseLivreurView) {
  const surveillance: { succes?: Succes; echec?: Echec } = {};
  const geo = {
    watchPosition: vi.fn((succes: Succes, echec: Echec) => { surveillance.succes = succes; surveillance.echec = echec; return 7; }),
    clearWatch: vi.fn(),
  };
  vi.stubGlobal('navigator', { ...navigator, geolocation: geo });
  const envoyerPosition = vi.fn(() => of({ success: true, data: { enregistreeLe: '' } }));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [LivreurMesCoursesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: CourseService, useValue: { mesCourses: () => of({ success: true, data: { qrCode: '', courses: [course] } }), envoyerPosition } },
      { provide: ToastrService, useValue: { success() {}, error() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(LivreurMesCoursesComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, geo, surveillance, envoyerPosition };
}

describe('mes courses : partager sa position pendant la livraison', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('envoie la position de la course en cours, une fois toutes les vingt secondes', () => {
    const { fixture, c, geo, surveillance, envoyerPosition } = monter(COURSE);
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    surveillance.succes!({ coords: { latitude: 9.6, longitude: -13.6 } });
    c.positionRecue(9.61, -13.6, Date.now() + 5_000);
    expect(envoyerPosition).toHaveBeenCalledTimes(1);
    expect(envoyerPosition).toHaveBeenCalledWith('course-1', { latitude: 9.6, longitude: -13.6 });
    c.positionRecue(9.62, -13.6, Date.now() + 25_000);
    expect(envoyerPosition).toHaveBeenCalledTimes(2);

    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-role="partage"]')!.getAttribute('data-etat')).toBe('actif');
  });

  it('dit au livreur que la localisation est refusee', () => {
    const { fixture, surveillance } = monter(COURSE);
    surveillance.echec!({ code: 1 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-role="partage"]')!.getAttribute('data-etat')).toBe('refuse');
  });

  it('rien sans course en cours ; arret quand l ecran se ferme', () => {
    const attribuee = monter({ ...COURSE, statut: 'ATTRIBUEE' });
    expect(attribuee.geo.watchPosition).not.toHaveBeenCalled();
    attribuee.fixture.destroy();

    const { fixture, geo } = monter(COURSE);
    fixture.destroy();
    expect(geo.clearWatch).toHaveBeenCalledWith(7);
  });
});
