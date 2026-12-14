// Les demandes RGPD, cote administration nationale.
//
// Ce que ce fichier tient : l'ecran s'ouvre sur ce qui attend encore une
// reponse (recues et en cours) ; les demandes closes se retrouvent en
// choisissant « Tous les etats ».
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { DemandesRgpdComponent } from './demandes-rgpd.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter() {
  const service = {
    demandesRgpd: vi.fn(() => of({
      success: true,
      data: { demandes: [], ouvertes: 0, enRetard: 0, delaiJours: 30 },
    })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DemandesRgpdComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(DemandesRgpdComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, service };
}

describe('les demandes RGPD (administration)', () => {
  it("s'ouvre sur les seules demandes a traiter", () => {
    const { service } = monter();
    expect(service.demandesRgpd).toHaveBeenCalledWith({ statut: 'OUVERTES', type: undefined });
  });

  it('retrouve toutes les demandes en le demandant', () => {
    const { c, service } = monter();
    c.statut.set('');
    c.charger();
    expect(service.demandesRgpd).toHaveBeenLastCalledWith({ statut: undefined, type: undefined });
  });
});
