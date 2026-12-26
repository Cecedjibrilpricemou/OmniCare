// Les documents signes (A3) : le medecin signe un certificat, un arret de
// travail ou le compte rendu de sortie ; il annule le sien avec un motif.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { DocumentMedicalView } from '@baobaoheath/shared-types';

import { DocumentsMedicauxComponent, aujourdhui, joursArret } from './documents-medicaux.component';
import { DocumentsMedicauxService } from '../../../core/services/documents-medicaux.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const doc = (d: Partial<DocumentMedicalView>): DocumentMedicalView => ({
  id: 'dm-1', numero: 'DM-1', type: 'CERTIFICAT_MEDICAL', contenu: 'Apte', diagnostic: null, traitement: null, suivi: null,
  dateDebut: null, dateFin: null, signeLe: '2026-12-26T10:00:00.000Z', auteur: 'Dr Bah', structure: 'Hopital Donka',
  annule: false, motifAnnulation: null, peutAnnuler: true, ...d,
});

function monter(entrees: { idSejour?: string; idConsultation?: string; sortieDecidee?: boolean }, docs: DocumentMedicalView[] = []) {
  const service = {
    documentsDu: vi.fn(() => of({ success: true, data: docs })),
    creer: vi.fn((dto: { type: string }) => of({ success: true, data: doc({ id: 'dm-2', type: dto.type as DocumentMedicalView['type'] }) })),
    annuler: vi.fn(() => of({ success: true, data: doc({ annule: true, peutAnnuler: false, motifAnnulation: 'erreur de patient' }) })),
    ouvrir: vi.fn(),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DocumentsMedicauxComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: DocumentsMedicauxService, useValue: service },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(DocumentsMedicauxComponent);
  for (const [k, v] of Object.entries(entrees)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service };
}

describe('documents signes : les utilitaires', () => {
  it('joursArret compte les jours, bornes comprises', () => {
    expect(joursArret('2026-12-26', '2026-12-26')).toBe(1);
    expect(joursArret('2026-12-26', '2027-01-04')).toBe(10);
    expect(joursArret('2026-12-26', '2026-12-25')).toBe(0);
    expect(joursArret('', '2026-12-25')).toBe(0);
  });
  it('aujourdhui donne AAAA-MM-JJ', () => {
    expect(aujourdhui(new Date(2026, 11, 6, 9))).toBe('2026-12-06');
  });
});

describe('documents signes', () => {
  it('une consultation : pas de compte rendu de sortie, la liste se charge', () => {
    const { el, service } = monter({ idConsultation: 'c1' }, [doc({})]);
    expect(service.documentsDu).toHaveBeenCalledWith({ idConsultation: 'c1' });
    expect(el.querySelector('[data-action="nouveau-COMPTE_RENDU_SORTIE"]')).toBeNull();
    expect(el.querySelectorAll('[data-role="document"]').length).toBe(1);
  });

  it('une hospitalisation sans sortie decidee : compte rendu grise, message', () => {
    const { el } = monter({ idSejour: 'ho-1', sortieDecidee: false });
    const b = el.querySelector('[data-action="nouveau-COMPTE_RENDU_SORTIE"]') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(el.querySelector('[data-role="sortie-non-decidee"]')).not.toBeNull();
  });

  it('un compte rendu deja signe : on n en signe pas un second', () => {
    const { el } = monter({ idSejour: 'ho-1', sortieDecidee: true }, [doc({ type: 'COMPTE_RENDU_SORTIE' })]);
    expect((el.querySelector('[data-action="nouveau-COMPTE_RENDU_SORTIE"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('signe un compte rendu de sortie avec ses rubriques', () => {
    const { c, service } = monter({ idSejour: 'ho-1', sortieDecidee: true });
    c.ouvrirFormulaire('COMPTE_RENDU_SORTIE');
    c.contenu.set('Paludisme grave, bonne evolution');
    c.traitement.set('ACT 3 jours');
    c.signer();
    expect(service.creer).toHaveBeenCalledWith({ type: 'COMPTE_RENDU_SORTIE', idSejour: 'ho-1', contenu: 'Paludisme grave, bonne evolution', traitement: 'ACT 3 jours' });
    expect(c.documents()[0].id).toBe('dm-2');
    expect(c.formulaire()).toBe(false);
  });

  it('arret de travail : dates envoyees, plus de 90 jours refuse', () => {
    const { c, service } = monter({ idConsultation: 'c1' });
    c.ouvrirFormulaire('ARRET_TRAVAIL');
    c.contenu.set('Repos necessaire');
    c.dateDebut.set('2026-12-26'); c.dateFin.set('2027-04-30');
    expect(c.valide()).toBe(false);
    c.dateFin.set('2026-12-30');
    c.signer();
    expect(service.creer).toHaveBeenCalledWith({ type: 'ARRET_TRAVAIL', idConsultation: 'c1', contenu: 'Repos necessaire', dateDebut: '2026-12-26', dateFin: '2026-12-30' });
  });

  it('texte trop court : pas d envoi', () => {
    const { c, service } = monter({ idConsultation: 'c1' });
    c.ouvrirFormulaire('CERTIFICAT_MEDICAL');
    c.contenu.set('ok');
    c.signer();
    expect(service.creer).not.toHaveBeenCalled();
  });

  it('annule avec un motif, puis imprime', () => {
    const { c, service } = monter({ idConsultation: 'c1' }, [doc({})]);
    c.motif.set('erreur de patient');
    c.annuler(c.documents()[0]);
    expect(service.annuler).toHaveBeenCalledWith('dm-1', 'erreur de patient');
    expect(c.documents()[0].annule).toBe(true);
    c.imprimer(c.documents()[0]);
    expect(service.ouvrir).toHaveBeenCalledWith('dm-1');
  });
});
