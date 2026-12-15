// Les donnees de la structure en CSV (lot C des parametres, 2026-12-15).
import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { RubriqueExportStructure } from '@baobaoheath/shared-types';

import { ExportStructureComponent } from './export-structure.component';
import { ExportStructureService } from '../../services/export-structure.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(rubriques: RubriqueExportStructure[], telechargement = of(new HttpResponse({
  body: new Blob(['x']), headers: new HttpHeaders({ 'Content-Disposition': 'attachment; filename="caisse-2026-12-01-au-2026-12-15.csv"' }),
}))) {
  const service = {
    rubriques: vi.fn(() => of({ success: true, data: { rubriques, maxLignes: 10000 } })),
    telecharger: vi.fn(() => telechargement),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ExportStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ExportStructureService, useValue: service },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ExportStructureComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service };
}

describe('l export des donnees de la structure', () => {
  beforeEach(() => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('les rubriques de la structure, et la mention : aucun contenu medical', () => {
    const { el } = monter(['personnel', 'caisse', 'stock', 'lots', 'connexions']);
    expect([...el.querySelectorAll('[data-rubrique]')].map((n) => n.getAttribute('data-rubrique')))
      .toEqual(['personnel', 'caisse', 'stock', 'lots', 'connexions']);
    expect(el.querySelector('[data-role="sans-medical"]')?.textContent).toContain('PARAMETRES.EXPORT.SANS_MEDICAL');
    expect(el.querySelector('[data-role="periode"]')).not.toBeNull();
  });

  it('sans rubrique datee, pas de periode', () => {
    const { el } = monter(['personnel']);
    expect(el.querySelector('[data-role="periode"]')).toBeNull();
  });

  it('une rubrique datee part avec la periode ; une autre sans', () => {
    const { c, service } = monter(['personnel', 'caisse']);
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    c.du.set('2026-12-01');
    c.au.set('2026-12-15');
    c.telecharger('caisse');
    expect(service.telecharger).toHaveBeenCalledWith('caisse', { du: '2026-12-01', au: '2026-12-15' });
    expect(clic).toHaveBeenCalled();
    c.telecharger('personnel');
    expect(service.telecharger).toHaveBeenLastCalledWith('personnel', undefined);
  });

  it('une periode a l envers : rien ne part', () => {
    const { c, service } = monter(['caisse']);
    c.du.set('2026-12-15');
    c.au.set('2026-12-01');
    c.telecharger('caisse');
    expect(service.telecharger).not.toHaveBeenCalled();
  });

  it('un export trop large : le message du serveur s affiche', async () => {
    const corps = new Blob([JSON.stringify({ error: 'L’export dépasse 10 000 lignes : choisissez une période plus courte.' })]);
    const { c, fixture, el } = monter(['connexions'], throwError(() => new HttpErrorResponse({ status: 400, error: corps })));
    c.telecharger('connexions');
    await vi.waitFor(() => expect(c.erreur()).toContain('10 000 lignes'));
    fixture.detectChanges();
    expect(el.querySelector('[data-role="erreur"]')?.textContent).toContain('période plus courte');
    expect(c.enCours()).toBeNull();
  });
});
