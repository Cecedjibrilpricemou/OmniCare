// L'import du registre des medicaments, cote super admin.
//
// Ce que ce fichier tient :
//   - le fichier est lu et ses colonnes devinees, en-tete sous un titre compris ;
//   - la verification part en simulation ;
//   - **on n'importe qu'apres une verification faite avec les memes colonnes** :
//     changer une colonne apres coup oblige a verifier de nouveau ;
//   - les lignes refusees s'affichent avec leur numero et leur motif.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { RapportImportView } from '@baobaoheath/shared-types';

import { CatalogueNationalComponent } from './catalogue.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const CSV = '﻿REGISTRE NATIONAL DES MEDICAMENTS\n\nN° AMM;Dénomination;DCI;Forme;Dosage\nGN-1;Amoxicilline 500 mg;amoxicilline;gélule;500 mg\nGN-2;Paracétamol 500 mg;;comprimé;500 mg\n';

const rapport = (simulation: boolean): RapportImportView => ({
  type: 'medicaments', simulation, total: 2, creees: 1, misesAJour: 0, refusees: 1,
  lignes: [
    { ligne: 4, cle: 'Amoxicilline 500 mg (AMM GN-1)', statut: 'CREEE' },
    { ligne: 5, cle: 'Paracétamol 500 mg (AMM GN-2)', statut: 'REFUSEE', motif: 'un MEDICAMENT exige dci, forme et dosage' },
  ],
});

function monter() {
  const service = {
    etatCatalogue: vi.fn(() => of({ success: true, data: { nationaux: 52, medicaments: 38, avecAmm: 0, essentiels: 5, reglementes: 2 } })),
    importerCatalogue: vi.fn((_c: string, simulation: boolean) => of({ success: true, data: rapport(simulation) })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CatalogueNationalComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(CatalogueNationalComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

async function charger(c: CatalogueNationalComponent, contenu = CSV) {
  const fichier = new File([contenu], 'registre.csv', { type: 'text/csv' });
  await c.choisirFichier({ target: { files: [fichier], value: 'x' } } as unknown as Event);
}

describe('le catalogue national : import du registre', () => {
  it("montre l'etat du catalogue", () => {
    const { el } = monter();
    expect(el.querySelector('.cat-etat')!.textContent).toContain('38');
  });

  it("lit le fichier, trouve l'en-tete sous le titre et devine les colonnes", async () => {
    const { c } = monter();
    await charger(c);
    expect(c.indexEntete()).toBe(2);
    expect(c.nombreLignes()).toBe(2);
    expect(c.correspondance()).toMatchObject({ numeroAmm: 0, libelle: 1, dci: 2, forme: 3, dosage: 4 });
  });

  it("verifie en simulation, avec le CSV construit d'apres les colonnes", async () => {
    const { c, service } = monter();
    await charger(c);
    c.verifier();
    const [contenu, simulation] = service.importerCatalogue.mock.calls[0]!;
    expect(simulation).toBe(true);
    expect(contenu.split('\n').slice(0, 4)).toEqual(['', '', 'libelle;numeroAmm;dci;forme;dosage', 'Amoxicilline 500 mg;GN-1;amoxicilline;gélule;500 mg']);
  });

  it("n'importe qu'apres une verification faite avec les memes colonnes", async () => {
    const { c, service } = monter();
    await charger(c);
    expect(c.peutImporter()).toBe(false);
    c.verifier();
    expect(c.peutImporter()).toBe(true);
    // Une colonne changee apres la verification : il faut verifier de nouveau.
    c.choisirColonne('nomCommercial', 1);
    expect(c.peutImporter()).toBe(false);
    expect(c.rapport()).toBeNull();
    c.verifier();
    c.importer();
    expect(service.importerCatalogue).toHaveBeenLastCalledWith(expect.any(String), false);
    expect(service.etatCatalogue).toHaveBeenCalledTimes(2);
  });

  it('montre les lignes refusees, avec leur numero dans le fichier et le motif', async () => {
    const { c, el, fixture } = monter();
    await charger(c);
    c.verifier();
    await fixture.whenStable();
    const lignes = el.querySelectorAll('.cat-table tbody tr');
    expect(lignes).toHaveLength(1);
    expect(lignes[0]!.textContent).toContain('5');
    expect(lignes[0]!.textContent).toContain('exige dci');
  });

  it('sans colonne pour le nom du produit, la verification est impossible', async () => {
    const { c } = monter();
    await charger(c);
    c.choisirColonne('libelle', -1);
    expect(c.peutVerifier()).toBe(false);
  });

  it('un fichier vide le dit, sans planter', async () => {
    const { c } = monter();
    await charger(c, '\n\n');
    expect(c.erreurFichier()).not.toBe('');
    expect(c.correspondance()).toBeNull();
  });
});
