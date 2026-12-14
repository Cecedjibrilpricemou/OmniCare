// B3 : desactiver un produit propre a l'officine se confirme dans la fenetre
// de l'application, plus dans celle du navigateur (window.confirm).
//
// Ce que ce fichier tient :
//   - la fenetre de l'application s'ouvre, en rouge, avec le nom du produit ;
//   - « Annuler » n'envoie rien ;
//   - « Desactiver » envoie la desactivation ;
//   - un produit de la base commune ne s'y prete pas ;
//   - window.confirm n'est plus appele.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { MedicamentTarifeView } from '@baobaoheath/shared-types';

import { PharmacienStocksComponent } from './stocks.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';

const PRODUIT = { id: 'p1', libelle: 'Savon doux maison', estPropreOfficine: true } as unknown as MedicamentTarifeView;

function monter(reponse: boolean) {
  const desactiver = vi.fn(() => of({ success: true }));
  const open = vi.fn(() => ({ afterClosed: () => of(reponse) }));
  TestBed.configureTestingModule({
    imports: [PharmacienStocksComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PharmacienService,
        useValue: {
          getStocks: () => of({ success: true, data: [] }),
          getRayons: () => of({ success: true, data: [] }),
          getMedicaments: () => of({ success: true, data: [] }),
          getMouvementsStock: () => of({ success: true, data: [] }),
          desactiverProduitOfficine: desactiver,
        },
      },
      { provide: AuthService, useValue: { currentUser: signal({ roleOfficine: 'TITULAIRE' }) } },
    ],
  });
  // La fenetre est remplacee apres la creation : le composant l'importe
  // lui-meme (MatDialogModule), et sa propre instance l'emporterait.
  const fixture = TestBed.createComponent(PharmacienStocksComponent);
  const c = fixture.componentInstance;
  (c as unknown as { dialog: { open: typeof open } }).dialog = { open };
  fixture.detectChanges();
  return { c, open, desactiver };
}

describe('stocks pharmacien : desactiver un produit', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => vi.restoreAllMocks());

  it('ouvre la fenetre de l application, en rouge, avec le nom du produit', () => {
    const confirmNavigateur = vi.spyOn(window, 'confirm');
    const { c, open } = monter(false);

    c.desactiverProduit(PRODUIT);

    expect(confirmNavigateur).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
    const [composant, options] = open.mock.calls[0] as unknown as [unknown, { data: { texte: string; danger: boolean } }];
    expect(composant).toBe(ConfirmDialogComponent);
    expect(options.data.danger).toBe(true);
    expect(options.data.texte).toContain('Savon doux maison');
  });

  it('« Annuler » n envoie rien', () => {
    const { c, desactiver } = monter(false);
    c.desactiverProduit(PRODUIT);
    expect(desactiver).not.toHaveBeenCalled();
  });

  it('« Desactiver » envoie la desactivation', () => {
    const { c, desactiver } = monter(true);
    c.desactiverProduit(PRODUIT);
    expect(desactiver).toHaveBeenCalledWith('p1');
  });

  it('un produit de la base commune ne s y prete pas', () => {
    const { c, open, desactiver } = monter(true);
    c.desactiverProduit({ ...PRODUIT, estPropreOfficine: false } as MedicamentTarifeView);
    expect(open).not.toHaveBeenCalled();
    expect(desactiver).not.toHaveBeenCalled();
  });
});
