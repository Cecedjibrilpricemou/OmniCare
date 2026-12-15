// L'en-tete des documents imprimes (lot C des parametres, 2026-12-15).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { EnteteDocumentsDto, EnteteDocumentsView } from '@baobaoheath/shared-types';

import { EnteteDocumentsComponent } from './entete-documents.component';
import { EnteteDocumentsService } from '../../services/entete-documents.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const VERIF = 'Émis par Clinique du Fleuve · vérifiable sur https://keneya.gn';
const VUE: EnteteDocumentsView = {
  ligneSousNom: null,
  mentionPied: 'Ouvert 24 h/24',
  apercu: { nom: 'Clinique du Fleuve', logoUrl: '', telephone: '+224620000001', emailContact: 'contact@fleuve.gn', copyright: `Ouvert 24 h/24 · ${VERIF}` },
};

function monter() {
  const service = {
    lire: vi.fn(() => of({ success: true, data: VUE })),
    modifier: vi.fn((dto: EnteteDocumentsDto) => of({ success: true, data: { ...VUE, ...dto } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [EnteteDocumentsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: EnteteDocumentsService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(EnteteDocumentsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

describe('l en-tete des documents', () => {
  it('l apercu suit la saisie ; la ligne de verification reste toujours', () => {
    const { c, el, fixture } = monter();
    expect(el.querySelector('[data-role="apercu-nom"]')?.textContent).toContain('Clinique du Fleuve');
    expect(el.querySelector('[data-role="apercu-ligne"]')).toBeNull();
    expect(c.piedApercu()).toBe(`Ouvert 24 h/24 · ${VERIF}`);

    c.ligne.set('Agrément n° 042/MS');
    c.mention.set('');
    fixture.detectChanges();
    expect(el.querySelector('[data-role="apercu-ligne"]')?.textContent).toContain('Agrément n° 042/MS');
    expect(el.querySelector('[data-role="apercu-pied"]')?.textContent).toBe(VERIF);
  });

  it('rien de change : le bouton reste grise ; sinon il enregistre, vide devenant null', () => {
    const { c, el, fixture, service, toastr } = monter();
    const bouton = () => el.querySelector('[data-action="enregistrer-entete"]') as HTMLButtonElement;
    expect(bouton().disabled).toBe(true);
    c.ligne.set('  Agrément n° 042/MS ');
    c.mention.set('   ');
    fixture.detectChanges();
    expect(bouton().disabled).toBe(false);
    c.enregistrer();
    expect(service.modifier).toHaveBeenCalledWith({ ligneSousNom: 'Agrément n° 042/MS', mentionPied: null });
    expect(toastr.success).toHaveBeenCalledWith('PARAMETRES.ENTETE.ENREGISTREE');
  });

  it('trop long : pas d enregistrement', () => {
    const { c, service } = monter();
    c.ligne.set('x'.repeat(121));
    c.enregistrer();
    expect(service.modifier).not.toHaveBeenCalled();
  });
});
