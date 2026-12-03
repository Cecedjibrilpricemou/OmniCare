// Les chambres et les lits, cote administrateur (lot 6a, 2026-12-04) : ses
// categories nommees par lui, ses chambres rangees par service, ses lits.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { CategorieChambreView, ChambreView } from '@baobaoheath/shared-types';

import { ChambresComponent } from './chambres.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const VIP: CategorieChambreView = { id: 'cat-1', nom: 'VIP', description: 'climatisee', prixNuitGnf: 300000, actif: true, nombreChambres: 1 };
const CHAMBRE: ChambreView = {
  id: 'ch-1', numero: '101', service: { id: 'svc-1', nom: 'Maternite' }, categorie: { id: 'cat-1', nom: 'VIP', prixNuitGnf: 300000 },
  genre: 'FEMMES', actif: true,
  lits: [
    { id: 'l-a', lettre: 'A', code: '101-A', etat: 'LIBRE', motifHorsService: null, actif: true },
    { id: 'l-b', lettre: 'B', code: '101-B', etat: 'HORS_SERVICE', motifHorsService: 'sommier casse', actif: true },
  ],
};
const SANS_SERVICE: ChambreView = { ...CHAMBRE, id: 'ch-2', numero: '7', service: null, lits: [] };

function monter(categories: CategorieChambreView[] = [VIP], chambres: ChambreView[] = [CHAMBRE, SANS_SERVICE]) {
  const api = {
    get: vi.fn((url: string) => of({
      success: true,
      data: url.endsWith('categories-chambre') ? categories : url.endsWith('services') ? [{ id: 'svc-1', nom: 'Maternite', actif: true, nbMedecins: 0 }] : chambres,
    })),
    post: vi.fn((url: string, corps: Record<string, unknown>) => of({
      success: true,
      data: url.endsWith('categories-chambre')
        ? { ...VIP, id: 'cat-2', nom: corps['nom'], prixNuitGnf: corps['prixNuitGnf'], nombreChambres: 0 }
        : url.endsWith('/lits') ? { ...CHAMBRE, lits: [...CHAMBRE.lits, { id: 'l-c', lettre: 'C', code: '101-C', etat: 'LIBRE', motifHorsService: null, actif: true }] }
          : { ...CHAMBRE, id: 'ch-3', numero: corps['numero'] },
    })),
    patch: vi.fn((url: string, corps: Record<string, unknown>) => of({
      success: true,
      data: url.includes('/lits/') ? { ...CHAMBRE, lits: CHAMBRE.lits.map((l) => (l.id === 'l-a' ? { ...l, etat: corps['etat'], motifHorsService: corps['motif'] ?? null } : l)) } : CHAMBRE,
    })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ChambresComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ChambresComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('les chambres et les lits', () => {
  it('sans categorie, on cree d abord une categorie ; les suggestions se proposent', () => {
    const { el, c } = monter([], []);
    expect(el.querySelector('[data-role="sans-categorie"]')).not.toBeNull();
    expect(c.suggestions()).toEqual(['Commune', 'Individuelle', 'VIP']);
    (el.querySelector('[data-suggestion="VIP"]') as HTMLButtonElement).click();
    expect(c.nomCategorie()).toBe('VIP');
  });

  it('une suggestion deja prise ne se propose plus', () => {
    const { c } = monter();
    expect(c.suggestions()).toEqual(['Commune', 'Individuelle']);
  });

  it('cree une categorie au nom et au prix choisis', () => {
    const { c, api } = monter();
    c.nomCategorie.set('Salle commune');
    expect(c.peutCreerCategorie()).toBe(false);
    c.prixCategorie.set(50000);
    c.creerCategorie();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/categories-chambre', { nom: 'Salle commune', prixNuitGnf: 50000, description: null });
    expect(c.categories().map((x) => x.nom)).toContain('Salle commune');
  });

  it('cree une chambre avec ses lits', () => {
    const { c, api } = monter();
    c.numero.set(' 102 ');
    c.idService.set('svc-1');
    c.genre.set('HOMMES');
    c.nombreLits.set(3);
    c.creerChambre();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/chambres', { numero: '102', idCategorie: 'cat-1', idService: 'svc-1', genre: 'HOMMES', nombreLits: 3 });
  });

  it('range les chambres par service, celles sans service a la fin', () => {
    const { c, el } = monter();
    expect(c.parService().map((g) => g.nom)).toEqual(['Maternite', null]);
    expect(el.querySelector('[data-lit="101-B"]')!.getAttribute('aria-label')).toContain('ADMIN_STRUCTURE.CHAMBRES.ETAT_HORS_SERVICE');
  });

  it('un lit hors service exige un motif ; un lit de plus prend la lettre suivante', () => {
    const { c, el, fixture, api } = monter();
    (el.querySelector('[data-lit="101-A"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('[data-role="lit-actions"]')).not.toBeNull();
    c.mettreHorsService();
    expect(api.patch).not.toHaveBeenCalled();
    c.motifHorsService.set('sommier casse');
    c.mettreHorsService();
    expect(api.patch).toHaveBeenCalledWith('/admin-structure/lits/l-a', { etat: 'HORS_SERVICE', motif: 'sommier casse' });
    c.ajouterLit(CHAMBRE);
    expect(api.post).toHaveBeenCalledWith('/admin-structure/chambres/ch-1/lits', {});
    expect(c.chambres().find((x) => x.id === 'ch-1')!.lits.map((l) => l.code)).toContain('101-C');
  });
});
