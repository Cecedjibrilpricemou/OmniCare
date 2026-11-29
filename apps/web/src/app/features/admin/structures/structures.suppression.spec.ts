// Supprimer une structure (2026-11-29) : definitif, reserve au super
// administrateur, avec un motif et le nom retape a la main. Une structure
// supprimee le dit, et ne se reactive plus.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { Role, StructureAdminView } from '@baobaoheath/shared-types';

import { StructuresComponent } from './structures.component';
import { AdminService } from '../../../core/services/admin.service';
import { AuthService } from '../../../core/services/auth.service';
import { DemandeAgrementService } from '../../../core/services/demande-agrement.service';

vi.mock('leaflet', () => ({
  map: vi.fn(() => ({ setView: vi.fn(), on: vi.fn(), remove: vi.fn() })),
  tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
  marker: vi.fn(() => ({ addTo: vi.fn().mockReturnThis(), on: vi.fn().mockReturnThis() })),
  divIcon: vi.fn(() => ({})),
}));

const OFFICINE = {
  id: 's-1', nom: 'Pharmacie Moody Oury', type: 'PHARMACIE', prefecture: 'Conakry',
  estActive: true, estPartenaire: false, creeLe: '2026-10-01T00:00:00.000Z', supprimeeLe: null,
} as StructureAdminView;
const SUPPRIMEE = {
  ...OFFICINE, id: 's-2', nom: 'Clinique test', type: 'CLINIQUE', estActive: false,
  supprimeeLe: '2026-11-29T10:00:00.000Z', motifSuppression: 'Structure de test',
} as StructureAdminView;
const MOTIF = 'Structure de test creee pendant la recette';

function monter(role: Role = 'SUPER_ADMIN') {
  const appels = { suppressions: [] as [string, string][], chargements: 0 };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [StructuresComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AuthService, useValue: { userRole: signal(role), currentUser: signal({ id: 'u-admin', role }) } },
      {
        provide: AdminService,
        useValue: {
          getStructures: () => { appels.chargements++; return of({ success: true, data: [OFFICINE, SUPPRIMEE] }); },
          supprimerStructure: (id: string, motif: string) => {
            appels.suppressions.push([id, motif]);
            return of({ success: true, data: { id, nom: OFFICINE.nom, comptesSupprimes: 3, sessionsFermees: 1, avisEnvoyes: 2 } });
          },
        },
      },
      { provide: DemandeAgrementService, useValue: { piecesAttendues: () => of({ success: true, data: [] }) } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(StructuresComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, appels, rendre };
}

describe('structures : supprimer', () => {
  it('ne part qu avec un motif ET le nom retape, puis recharge', () => {
    const { c, appels } = monter();
    c.demanderSuppression(OFFICINE);
    c.motifSuppression.set(MOTIF);
    c.saisieConfirmation.set('Pharmacie');
    expect(c.peutConfirmerSuppression()).toBe(false);
    c.saisieConfirmation.set('pharmacie moody oury');

    c.confirmerSuppression();

    expect(appels.suppressions).toEqual([['s-1', MOTIF]]);
    expect(c.aSupprimer()).toBeNull();
    expect(appels.chargements).toBe(2);
  });

  it('le menu propose la suppression au super administrateur seulement', () => {
    for (const [role, attendu] of [['SUPER_ADMIN', 1], ['ADMIN_NATIONAL', 0]] as const) {
      const { c, rendre } = monter(role);
      c.menuOuvert.set('s-1');
      expect(rendre().querySelectorAll('[data-action="supprimer"]')).toHaveLength(attendu);
    }
  });

  it('une structure supprimee quitte la liste pour l onglet Historique', () => {
    const { c, rendre } = monter();
    expect(rendre().querySelector('[data-id="s-2"]')).toBeNull();
    expect(rendre().querySelector('[data-id="s-1"]')).not.toBeNull();
    expect(rendre().querySelector('[data-onglet="historique"]')!.textContent).toContain('(1)');

    c.onglet.set('historique');
    const el = rendre();
    expect(el.querySelector('[data-id="s-1"]')).toBeNull();
    expect(el.querySelector('[data-id="s-2"] .bb-struct__suppression')!.textContent).toContain('Structure de test');
  });

  it('une structure supprimee le dit, et ne se reactive ni ne se supprime plus', () => {
    const { c, rendre } = monter();
    c.onglet.set('historique');
    const ligne = rendre().querySelector('[data-id="s-2"]')!;
    expect(ligne.querySelector('.bb-struct__badge-supprimee')).not.toBeNull();
    c.menuOuvert.set('s-2');
    const menu = rendre().querySelector('[data-id="s-2"]')!;
    expect(menu.querySelector('[data-action="reactiver"]')).toBeNull();
    expect(menu.querySelector('[data-action="supprimer"]')).toBeNull();
  });
});
