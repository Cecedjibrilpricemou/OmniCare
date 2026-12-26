// Ticket pas encore paye (decision du 2026-12-26) : l'API refuse d'ouvrir la
// consultation, l'ecran le dit et laisse le medecin consulter quand meme, en
// disant pourquoi.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';

import { DossierComponent } from './dossier.component';
import { HopitalService } from '../../../core/services/hopital.service';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { ApiService } from '../../../core/services/api.service';
import { MedecinService } from '../../../core/services/medecin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const EPISODE = {
  id: 'ep-1', numero: 'EP-2026-000001', motif: 'Fièvre', statut: 'EN_COURS', service: null,
  ouvertLe: '2026-11-20T08:00:00Z', nbConsultations: 0, demandesAnalyse: [],
  structure: { id: 's-1', nom: 'Hôpital Donka' },
  patient: { id: 'pat-1', prenom: 'Awa', nom: 'Diallo', sexe: 'F', dateNaissance: '1990-05-01', telephone: '620000000' },
};

const REFUS = {
  status: 409,
  error: { success: false, code: 'PAIEMENT_AVANT_CONSULTATION', resteGnf: 50000, error: 'Le patient n a pas encore paye son ticket (50 000 GNF).' },
};

function monter() {
  const ouvrirConsultation = vi.fn((_id: string, dto: { dispensePaiement?: unknown }) => (dto.dispensePaiement
    ? of({ success: true, data: { id: 'c-1' } })
    : throwError(() => REFUS)));
  const toastr = { error: vi.fn(), success: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DossierComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'ep-1' } } } },
      {
        provide: HopitalService,
        useValue: {
          getEpisode: () => of({ success: true, data: EPISODE }), listerExamens: () => of({ success: true, data: [] }),
          soinsDeLaVisite: () => of({ success: true, data: [] }), ouvrirConsultation,
        },
      },
      { provide: LaboratoireService, useValue: {} },
      { provide: HospitalisationService, useValue: { deLaVisite: () => of({ success: true, data: null }) } },
      { provide: ApiService, useValue: { get: () => of({ success: true, data: [] }) } },
      { provide: MedecinService, useValue: { getAccesDossier: () => of({ success: true, data: { etat: 'AUCUNE', expireLe: null, peutRelancer: false, brisDeGlaceJusquau: null, peutLire: false, parties: [] } }) } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const fixture = TestBed.createComponent(DossierComponent);
  fixture.detectChanges();
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, ouvrirConsultation, toastr, navigate };
}

describe('dossier : ticket pas encore paye', () => {
  it('le refus ouvre le panneau, sans message d erreur', () => {
    const { fixture, c, el, toastr } = monter();
    c.ouvrirConsultation();
    fixture.detectChanges();
    const panneau = el.querySelector('[data-role="paiement-manquant"]');
    expect(panneau?.textContent).toContain('50 000 GNF');
    expect(toastr.error).not.toHaveBeenCalled();
  });

  it('consulter quand meme exige un motif, et l envoie', () => {
    const { fixture, c, el, ouvrirConsultation, navigate } = monter();
    c.ouvrirConsultation();
    fixture.detectChanges();
    const bouton = el.querySelector<HTMLButtonElement>('[data-action="consulter-quand-meme"]')!;
    expect(bouton.disabled).toBe(true);

    c.motifDispense.set('ENFANT');
    fixture.detectChanges();
    expect(bouton.disabled).toBe(false);
    bouton.click();

    expect(ouvrirConsultation).toHaveBeenLastCalledWith('ep-1', { dispensePaiement: { motif: 'ENFANT' } });
    expect(navigate).toHaveBeenCalledWith(['/medecin/consultations', 'c-1']);
  });

  it('« autre » attend une explication', () => {
    const { c } = monter();
    c.motifDispense.set('AUTRE');
    expect(c.dispensePrete()).toBe(false);
    c.detailDispense.set('patient sans argent ce matin');
    expect(c.dispensePrete()).toBe(true);
  });
});
