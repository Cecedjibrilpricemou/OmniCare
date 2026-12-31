// Le super admin renomme directement une structure (2026-12-31) : nouveau
// nom, objectif et explication, comme pour une demande.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { StructureAdminView } from '@baobaoheath/shared-types';

import { RenommerStructureDialogComponent } from './renommer-structure-dialog.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const STRUCTURE = { id: 'st-1', nom: 'Clinique Reelle', type: 'CLINIQUE' } as unknown as StructureAdminView;

function monter() {
  const service = { renommerStructure: vi.fn(() => of({ success: true, data: {} })) };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RenommerStructureDialogComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const f = TestBed.createComponent(RenommerStructureDialogComponent);
  f.componentRef.setInput('structure', STRUCTURE);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, service, toastr };
}

describe('renommer une structure (super admin)', () => {
  it("s'ouvre sur l'objectif phase de test, avec les quatre objectifs", () => {
    const { c, el } = monter();
    expect(c.objectif()).toBe('PHASE_TEST');
    const options = Array.from(el.querySelectorAll('[data-champ="objectif"] option')).map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(['PHASE_TEST', 'ERREUR_NOM', 'CHANGEMENT_OFFICIEL', 'AUTRE']);
  });

  it('pas d envoi sans explication suffisante, ni avec le meme nom', () => {
    const { c } = monter();
    c.nom.set('Clinique Test');
    c.explication.set('court');
    expect(c.peutEnvoyer()).toBe(false);
    c.nom.set(' clinique reelle ');
    c.explication.set('Phase de test : pas de vrai nom.');
    expect(c.peutEnvoyer()).toBe(false);
  });

  it('envoie nom, objectif, explication ; annonce le nouveau nom', () => {
    const { c, service, toastr } = monter();
    const renommee = vi.fn();
    c.renommee.subscribe(renommee);
    c.nom.set('  Clinique Test ');
    c.explication.set('Phase de test : pas de vrai nom.');
    c.envoyer();
    expect(service.renommerStructure).toHaveBeenCalledWith('st-1', { nom: 'Clinique Test', objectif: 'PHASE_TEST', explication: 'Phase de test : pas de vrai nom.' });
    expect(toastr.success).toHaveBeenCalledWith('NOM_STRUCTURE.ADMIN.RENOMMEE');
    expect(renommee).toHaveBeenCalledWith({ id: 'st-1', nom: 'Clinique Test' });
  });
});
