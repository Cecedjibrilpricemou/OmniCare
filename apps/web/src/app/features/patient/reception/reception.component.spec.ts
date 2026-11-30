// La page ouverte par le QR code du bon de remise (EF-10-06) : le jeton du
// lien part au serveur avec « tout recu » ou « il y a un probleme ».
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { ConfirmerReceptionDto } from '@baobaoheath/shared-types';

import { PatientReceptionComponent } from './reception.component';
import { CourseService } from '../../../core/services/course.service';

function monter(jeton: string | null, reponse: Record<string, unknown> = { idCourse: 'co-1', statut: 'LIVREE', numeroCommande: 'CM-1' }) {
  const envoyes: ConfirmerReceptionDto[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PatientReceptionComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(jeton ? { j: jeton } : {}) } } },
      { provide: CourseService, useValue: { confirmerReception: (dto: ConfirmerReceptionDto) => { envoyes.push(dto); return of({ success: true, data: reponse }); } } },
    ],
  });
  const fixture = TestBed.createComponent(PatientReceptionComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, envoyes, rendre };
}

describe('la page de reception', () => {
  it('« tout recu » envoie le jeton du lien, puis le confirme', () => {
    const { envoyes, rendre } = monter('JETON-SECRET');
    rendre().querySelector<HTMLButtonElement>('[data-action="tout-recu"]')!.click();
    expect(envoyes).toEqual([{ jeton: 'JETON-SECRET', resultat: 'TOUT_RECU' }]);
    expect(rendre().querySelector('.bb-recep__fin')!.textContent).toContain('CM-1');
  });

  it('un probleme se decrit avant de partir', () => {
    const { c, envoyes, rendre } = monter('JETON-SECRET', { idCourse: 'co-1', statut: 'EN_COURS', numeroCommande: 'CM-1', problemeSignale: true });
    rendre().querySelector<HTMLButtonElement>('[data-action="probleme"]')!.click();
    c.detail.set('Il manque une boite');
    c.envoyer('PROBLEME');
    expect(envoyes).toEqual([{ jeton: 'JETON-SECRET', resultat: 'PROBLEME', detail: 'Il manque une boite' }]);
  });

  it('un lien sans jeton le dit, et n envoie rien', () => {
    const { c, envoyes, rendre } = monter(null);
    expect(rendre().querySelector('.bb-recep__erreur')).not.toBeNull();
    c.envoyer('TOUT_RECU');
    expect(envoyes).toEqual([]);
  });
});
