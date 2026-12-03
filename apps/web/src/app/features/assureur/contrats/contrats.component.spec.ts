// Les regles de couverture de la compagnie, fixees par elle seule.
//
// Ce que ce fichier tient :
//   - la page des contrats montre les regles de la compagnie, pour tous ses
//     contrats ;
//   - ajouter une regle de la compagnie l'envoie a la compagnie, pas a une
//     police, puis relit les regles ;
//   - une regle de police part toujours a sa police.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { RegleCouvertureView } from '@baobaoheath/shared-types';

import { AssureurContratsComponent as ContratsComponent } from './contrats.component';
import { AssureurService } from '../../../core/services/assureur.service';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const regle = (o: Partial<RegleCouvertureView> = {}): RegleCouvertureView => ({
  id: 'rg-1', categorie: 'MEDICAMENT', exclu: false, tauxPourcent: 75, plafondLigneGnf: 0,
  dateEffet: '2026-11-01T00:00:00.000Z', ...o,
} as RegleCouvertureView);

function monter(regles: RegleCouvertureView[] = []) {
  const service = {
    maCompagnie: vi.fn(() => of({ success: true, data: { id: 'as-1', nom: 'Sunu', regles } })),
    contratsCollectifs: vi.fn(() => of({ success: true, data: [] })),
    mesAssures: vi.fn(() => of({ success: true, data: [] })),
    ajouterRegleCompagnie: vi.fn(() => of({ success: true, data: regle(), message: 'ok' })),
    ajouterReglePolice: vi.fn(() => of({ success: true, data: regle(), message: 'ok' })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ContratsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AssureurService, useValue: service },
      { provide: ApiService, useValue: { get: vi.fn(() => of({ success: true, data: [] })), put: vi.fn() } },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ContratsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service };
}

describe('les regles de couverture de la compagnie', () => {
  it('sont lues et montrees en tete de page', () => {
    const { el, service } = monter([regle(), regle({ id: 'rg-2', categorie: 'COSMETIQUE', exclu: true, tauxPourcent: null })]);
    expect(service.maCompagnie).toHaveBeenCalled();
    const carte = el.querySelector('.bb-ctr__compagnie')!;
    expect(carte.querySelectorAll('.bb-ctr__pastille')).toHaveLength(2);
    expect(carte.querySelector('.bb-ctr__pastille--exclue')).not.toBeNull();
  });

  it('sans regle, la page le dit', () => {
    const { el } = monter();
    expect(el.querySelector('.bb-ctr__compagnie')!.textContent).toContain('ASSUREUR.CONTRATS.AUCUNE_REGLE_COMPAGNIE');
  });

  it('une regle de la compagnie part a la compagnie, puis les regles sont relues', () => {
    const { c, service } = monter();
    c.ouvrirRegle('COMPAGNIE', 'compagnie', 'Sunu');
    c.categorieRegle.set('MEDICAMENT');
    c.tauxRegle.set(70);
    c.ajouterRegle();
    expect(service.ajouterRegleCompagnie).toHaveBeenCalledWith({ categorie: 'MEDICAMENT', exclu: false, tauxPourcent: 70 });
    expect(service.ajouterReglePolice).not.toHaveBeenCalled();
    expect(service.maCompagnie).toHaveBeenCalledTimes(2);
  });

  it('une regle de police part toujours a sa police', () => {
    const { c, service } = monter();
    c.ouvrirRegle('INDIVIDUELLE', 'ct-1', 'POL-1');
    c.tauxRegle.set(90);
    c.ajouterRegle();
    expect(service.ajouterReglePolice).toHaveBeenCalledWith(expect.objectContaining({ typeCouverture: 'INDIVIDUELLE', idContrat: 'ct-1', tauxPourcent: 90 }));
    expect(service.ajouterRegleCompagnie).not.toHaveBeenCalled();
  });
});
