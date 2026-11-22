// L'ecran d'export (chiffres agreges, decision du 2026-11-22).
//
// Ce que ce fichier tient :
//   - le CSV se telecharge en fichier : il etait lu comme du JSON, et
//     l'export CSV ne fonctionnait pas ;
//   - DHIS2 telecharge le jeu de valeurs seul, pret a importer ;
//   - la periode choisie part avec la demande ;
//   - le texte de l'ecran ne promet plus une anonymisation qu'il n'y avait pas.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpResponse } from '@angular/common/http';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ExportComponent } from './export.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

/** Le contenu d'un Blob : jsdom n'a pas `Blob.text()`. */
function lire(b: Blob): Promise<string> {
  return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsText(b); });
}

function monter() {
  const service = {
    exporterAnalyticsCsv: vi.fn(() => of(new HttpResponse({ body: new Blob(['Periode;Prefecture;Indicateur;Valeur']) }))),
    exportAnalytics: vi.fn(() => of({ success: true, data: { format: 'DHIS2', contenu: { dataValues: [{ dataElement: 'CONSULTATIONS', value: 2 }] }, meta: { lignes: 1 } } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ExportComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ExportComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, service };
}

describe("l'ecran d'export", () => {
  let blobs: Blob[];
  beforeEach(() => {
    blobs = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { blobs.push(b as Blob); return 'blob:x'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  it('le CSV se telecharge en fichier, avec la periode choisie', () => {
    const { c, service } = monter();
    c.formatSelectionne = 'csv';
    c.periodeSelectionnee = '3m';
    c.exporter();
    expect(service.exporterAnalyticsCsv).toHaveBeenCalledWith('3m');
    expect(service.exportAnalytics).not.toHaveBeenCalled();
    expect(blobs).toHaveLength(1);
    expect(c.isExporting()).toBe(false);
  });

  it('DHIS2 telecharge le jeu de valeurs seul', async () => {
    const { c, service } = monter();
    c.formatSelectionne = 'dhis2';
    c.exporter();
    expect(service.exportAnalytics).toHaveBeenCalledWith('dhis2', '30j');
    expect(JSON.parse(await lire(blobs[0]!))).toEqual({ dataValues: [{ dataElement: 'CONSULTATIONS', value: 2 }] });
  });

  it("le texte de l'ecran ne promet plus une anonymisation, et dit ce que contient l'export", () => {
    const fr = JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', 'fr.json'), 'utf8'));
    expect(fr.ADMIN.EXPORT.INFO_TEXT).not.toMatch(/anonymis/i);
    expect(fr.ADMIN.EXPORT.INFO_TEXT).toMatch(/agrégés/);
  });
});
