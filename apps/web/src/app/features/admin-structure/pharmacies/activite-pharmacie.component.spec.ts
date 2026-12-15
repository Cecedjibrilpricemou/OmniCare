// L'activite d'une pharmacie de la clinique (2026-12-05).
//
// Ce que ce fichier tient :
//   - les totaux de la periode, par mode de paiement et par equipe ;
//   - le personnel : nom, poste, equipe, actif ;
//   - changer de periode recharge ;
//   - un echec est dit, sans rien afficher d'autre.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { ActivitePharmacieView } from '@baobaoheath/shared-types';

import { ActivitePharmacieComponent } from './activite-pharmacie.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, p?: Record<string, unknown>): string { return p ? `${cle} ${JSON.stringify(p)}` : cle; }
}

const VUE: ActivitePharmacieView = {
  pharmacie: { id: 'ph-1', nom: 'Pharmacie du CHU' },
  periode: 'JOUR', dateDebut: '2026-12-05T00:00:00.000Z', dateFin: '2026-12-05T23:59:59.999Z',
  chiffreAffairesGnf: 140_000, montantRembourseGnf: 10_000, nombreVentesPayees: 5, nombreVentesAnnulees: 2,
  encaissementsParMode: [
    { modePaiement: 'ESPECES', montantGnf: 90_000, nombre: 4 },
    { modePaiement: 'ORANGE_MONEY', montantGnf: 30_000, nombre: 1 },
  ],
  parEquipe: [
    { equipe: 'JOUR', chiffreAffairesGnf: 90_000, nombreVentesPayees: 1 },
    { equipe: 'NUIT', chiffreAffairesGnf: 50_000, nombreVentesPayees: 1 },
  ],
  personnel: [
    { id: 'a1', prenom: 'Awa', nom: 'Bah', roleOfficine: 'TITULAIRE', equipe: null, estActif: true },
    { id: 'a2', prenom: 'Sory', nom: 'Camara', roleOfficine: 'CAISSIER', equipe: 'NUIT', estActif: false },
  ],
  nombreRuptures: 3,
  lotsAPerimer: 0,
};

function monter(echec = false) {
  const activitePharmacie = vi.fn(() => (echec ? throwError(() => ({ status: 500 })) : of({ success: true, data: VUE })));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ActivitePharmacieComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AdminService, useValue: { activitePharmacie } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ActivitePharmacieComponent);
  fixture.componentRef.setInput('idPharmacie', 'ph-1');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, activitePharmacie, rendre: () => { fixture.detectChanges(); return el; } };
}

const chiffre = (el: Element | null) => el?.textContent?.replace(/\D/g, '');

describe('l activite d une pharmacie de la clinique', () => {
  it('les totaux, par mode et par equipe', () => {
    const { el, activitePharmacie } = monter();
    expect(activitePharmacie).toHaveBeenCalledWith('ph-1', 'JOUR');
    expect(chiffre(el.querySelector('[data-stat="chiffre"] .bb-act__stat-valeur'))).toBe('140000');
    expect(chiffre(el.querySelector('[data-stat="ruptures"] .bb-act__stat-valeur'))).toBe('3');
    expect(el.querySelector('[data-stat="ruptures"]')!.classList).toContain('bb-act__stat--alerte');
    expect(el.querySelector('[data-stat="peremptions"]')!.classList).not.toContain('bb-act__stat--alerte');
    expect(chiffre(el.querySelector('[data-mode="ESPECES"] .bb-act__montant'))).toBe('90000');
    expect(chiffre(el.querySelector('[data-equipe="NUIT"] .bb-act__montant'))).toBe('50000');
  });

  it('le personnel : nom, poste, equipe, actif', () => {
    const { el } = monter();
    const awa = el.querySelector('[data-agent="a1"]')!;
    expect(awa.textContent).toContain('Awa Bah');
    expect(awa.textContent).toContain('PHARMACIEN.AGENTS.ROLES.TITULAIRE');
    expect(awa.textContent).toContain('EQUIPES_OFFICINE.LES_DEUX');
    const sory = el.querySelector('[data-agent="a2"]')!;
    expect(sory.classList).toContain('bb-act__inactif');
    expect(sory.textContent).toContain('EQUIPES_OFFICINE.CHOIX_NUIT');
    expect(sory.textContent).toContain('PHARMACIEN.AGENTS.SUSPENDED');
  });

  it('changer de periode recharge', () => {
    const { fixture, activitePharmacie } = monter();
    fixture.componentInstance.choisir('MOIS');
    expect(activitePharmacie).toHaveBeenLastCalledWith('ph-1', 'MOIS');
    fixture.componentInstance.choisir('MOIS');
    expect(activitePharmacie).toHaveBeenCalledTimes(2);
  });

  it('2026-12-15 : la semaine et le semestre aussi', () => {
    const { fixture, activitePharmacie } = monter();
    expect(fixture.componentInstance.periodes).toEqual(['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE']);
    fixture.componentInstance.choisir('SEMESTRE');
    expect(activitePharmacie).toHaveBeenLastCalledWith('ph-1', 'SEMESTRE');
  });

  it('un echec est dit', () => {
    const { el } = monter(true);
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('ACTIVITE_PHARMACIE.ERREUR');
    expect(el.querySelector('[data-stat]')).toBeNull();
  });
});
