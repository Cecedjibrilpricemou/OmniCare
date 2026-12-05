// Le tableau de bord et les equipes de jour et de nuit (2026-12-05) :
//   - la garde en cours (jusqu'a maintenant) et la precedente, aux heures de
//     Conakry (UTC) ;
//   - le chiffre de la periode, reparti par equipe ;
//   - rien de tout cela si l'API ne l'envoie pas.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';

import { TableauDeBordComponent } from './tableau-de-bord.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

const TB = {
  jour: '2026-12-05T00:00:00.000Z', produitsLesPlusVendus: [], ruptures: [], lotsAPerimer: 0,
};
const RAPPORT = {
  periode: 'JOUR', dateDebut: '2026-12-05T00:00:00.000Z', dateFin: '2026-12-05T23:59:59.999Z',
  chiffreAffairesGnf: 110_000, nombreVentesPayees: 4, nombreVentesEnAttente: 0, nombreVentesAnnulees: 0,
  encaissementsParMode: [], parUtilisateur: [], sessions: [],
};

function monter(tb: Record<string, unknown>, rapport: Record<string, unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TableauDeBordComponent],
    providers: [
      provideZonelessChangeDetection(), provideRouter([]),
      {
        provide: PharmacienService,
        useValue: {
          getTableauDeBord: () => of({ success: true, data: tb }),
          getRapportCaisse: () => of({ success: true, data: rapport }),
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(TableauDeBordComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('tableau de bord : les equipes', () => {
  it('la garde en cours et la precedente', () => {
    const el = monter({
      ...TB,
      gardeEnCours: { equipe: 'JOUR', debut: '2026-12-05T07:00:00.000Z', fin: '2026-12-05T19:00:00.000Z', chiffreGnf: 80_000, nombreVentes: 4 },
      gardePrecedente: { equipe: 'NUIT', debut: '2026-12-04T19:00:00.000Z', fin: '2026-12-05T07:00:00.000Z', chiffreGnf: 300_000, nombreVentes: 12 },
    }, RAPPORT);
    const enCours = el.querySelector('[data-stat="garde-en-cours"]')!;
    expect(enCours.textContent).toContain('07:00');
    expect(enCours.textContent).toContain('19:00');
    expect(enCours.querySelector('.bb-tdb__stat-valeur')!.textContent!.replace(/\D/g, '')).toBe('80000');
    expect(el.querySelector('[data-stat="garde-precedente"] .bb-tdb__stat-valeur')!.textContent!.replace(/\D/g, '')).toBe('300000');
  });

  it('le chiffre de la periode, par equipe', () => {
    const el = monter(TB, {
      ...RAPPORT,
      parEquipe: [
        { equipe: 'JOUR', chiffreAffairesGnf: 70_000, nombreVentesPayees: 2 },
        { equipe: 'NUIT', chiffreAffairesGnf: 40_000, nombreVentesPayees: 2 },
      ],
    });
    expect(el.querySelector('[data-equipe="JOUR"] .bb-tdb__mode-montant')!.textContent!.replace(/\D/g, '')).toBe('70000');
    expect(el.querySelector('[data-equipe="NUIT"] .bb-tdb__mode-montant')!.textContent!.replace(/\D/g, '')).toBe('40000');
  });

  it('rien si l API ne les envoie pas', () => {
    const el = monter(TB, RAPPORT);
    expect(el.querySelector('[data-role="gardes"]')).toBeNull();
    expect(el.querySelector('[data-equipe]')).toBeNull();
  });
});
