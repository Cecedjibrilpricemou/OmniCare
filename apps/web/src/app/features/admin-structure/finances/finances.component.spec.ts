// Le tableau financier de l'administrateur (lot 4, 2026-12-04) : la periode,
// la navigation, les chiffres, le graphique et son tableau.
import { LOCALE_ID, provideZonelessChangeDetection, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { FinancesEtablissementView } from '@baobaoheath/shared-types';

import { FinancesComponent } from './finances.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

registerLocaleData(localeFr);

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, p?: Record<string, unknown>): string { return p ? `${cle} ${JSON.stringify(p)}` : cle; }
}

const MARS: FinancesEtablissementView = {
  periode: 'MOIS', dateDebut: '2026-03-01T00:00:00.000Z', dateFin: '2026-04-01T00:00:00.000Z',
  encaisseGnf: 250000, nombreEncaissements: 3, encaissePrecedentGnf: 200000,
  parMode: [{ modePaiement: 'ESPECES', montantGnf: 200000, nombre: 2 }, { modePaiement: 'ORANGE_MONEY', montantGnf: 50000, nombre: 1 }],
  parCanal: [{ canal: 'GUICHET', montantGnf: 250000, nombre: 3 }],
  parCaissier: [{ caissier: 'Fanta Camara', montantGnf: 200000, nombre: 2 }, { caissier: null, montantGnf: 50000, nombre: 1 }],
  annulations: { nombre: 0, montantGnf: 0 },
  rendus: { nombre: 0, montantGnf: 0 },
  enAttenteGnf: 30000,
  facturation: { nombreFactures: 4, factureGnf: 400000, remisesGnf: 20000, resteGnf: 130000, partAssureursGnf: 0 },
  assureurs: [],
  parCategorie: [{ categorie: 'CONSULTATION', montantGnf: 250000, nombre: 2 }, { categorie: 'EXAMEN', montantGnf: 150000, nombre: 3 }],
  impayes: { nombreFactures: 2, montantGnf: 130000 },
  serie: Array.from({ length: 31 }, (_, i) => ({ debut: new Date(Date.UTC(2026, 2, i + 1)).toISOString(), encaisseGnf: i === 2 ? 250000 : 0 })),
  pas: 'JOUR',
  caisses: [{ id: 'sc-1', caissier: 'Fanta Camara', statut: 'CLOTUREE', ouverteLe: '2026-03-03T08:00:00.000Z', clotureeLe: '2026-03-03T18:00:00.000Z', encaisseGnf: 200000, ecartGnf: -5000, motifEcart: 'billet manquant' }],
  // 2026-12-15 : le jour et la nuit, a l'heure du paiement.
  equipes: {
    debutJour: 7, debutNuit: 19,
    parEquipe: [
      { equipe: 'JOUR', encaisseGnf: 200000, nombre: 2, encaissePrecedentGnf: 100000 },
      { equipe: 'NUIT', encaisseGnf: 50000, nombre: 1, encaissePrecedentGnf: 0 },
    ],
    serie: Array.from({ length: 31 }, (_, i) => ({
      debut: new Date(Date.UTC(2026, 2, i + 1)).toISOString(), jourGnf: i === 2 ? 200000 : 0, nuitGnf: i === 2 ? 50000 : 0,
    })),
  },
};

function monter(vue: FinancesEtablissementView = MARS, pharmacies: { id: string; nom: string }[] = []) {
  const api = {
    get: vi.fn((u: string, params: Record<string, string>) => {
      if (u === '/admin-structure/finances/pharmacies') return of({ success: true, data: pharmacies });
      if (u.endsWith('/activite')) return of({ success: true, data: null });
      return of({ success: true, data: { ...vue, periode: params['periode'] } });
    }),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [FinancesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: LOCALE_ID, useValue: 'fr' },
      { provide: ApiService, useValue: api },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(FinancesComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('le tableau financier', () => {
  it('ouvre sur le mois en cours', () => {
    const { api } = monter();
    expect(api.get).toHaveBeenCalledWith('/admin-structure/finances', { periode: 'MOIS', date: new Date().toISOString().slice(0, 10) });
  });

  it('montre l encaisse, l evolution, les impayes et l attente', () => {
    const { el, c } = monter();
    expect(el.querySelector('[data-role="encaisse"]')!.textContent).toContain('250');
    expect(c.evolution()).toBe(25);
    expect(el.querySelector('[data-role="evolution"]')!.textContent).toContain('+25 %');
    expect(el.querySelector('[data-role="impayes"]')!.textContent).toContain('130');
    expect(el.querySelector('[data-role="en-attente"]')).not.toBeNull();
    expect(el.querySelector('[data-role="libelle-periode"]')!.textContent!.toLowerCase()).toContain('mars 2026');
  });

  it('sans base de comparaison, pas d evolution', () => {
    const { c } = monter({ ...MARS, encaissePrecedentGnf: 0 });
    expect(c.evolution()).toBeNull();
  });

  it('les repartitions : le paiement en ligne sans caissier, les examens nommes', () => {
    const { el } = monter();
    expect(el.querySelector('[data-role="par-caissier"]')!.textContent).toContain('ADMIN_STRUCTURE.FINANCES.EN_LIGNE_PATIENT');
    expect(el.querySelector('[data-role="par-acte"]')!.textContent).toContain('ADMIN_STRUCTURE.FINANCES.EXAMENS');
    expect(el.querySelector('[data-role="par-mode"]')!.textContent).toContain('80 %');
  });

  it('change de periode, recule, et ne depasse pas aujourd hui', () => {
    const { c, api } = monter();
    c.choisir('SEMESTRE');
    expect(api.get).toHaveBeenLastCalledWith('/admin-structure/finances', expect.objectContaining({ periode: 'SEMESTRE' }));
    c.precedente();
    // La veille du debut de la periode affichee.
    expect(api.get).toHaveBeenLastCalledWith('/admin-structure/finances', { periode: 'SEMESTRE', date: '2026-02-28' });
    // Mars 2026 est passe : on peut avancer.
    expect(c.estCourante()).toBe(false);
    c.suivante();
    expect(api.get).toHaveBeenLastCalledWith('/admin-structure/finances', { periode: 'SEMESTRE', date: '2026-04-01' });
  });

  it('la periode en cours ne s avance pas', () => {
    const fin = new Date(Date.now() + 86_400_000).toISOString();
    const { c, api } = monter({ ...MARS, dateFin: fin });
    const appels = api.get.mock.calls.length;
    c.suivante();
    expect(api.get.mock.calls.length).toBe(appels);
  });

  it('le graphique a son tableau, et une infobulle au survol', () => {
    const { c, el, fixture } = monter();
    expect(el.querySelectorAll('.bb-fin__colonne')).toHaveLength(31);
    c.survol.set(2);
    fixture.detectChanges();
    expect(el.querySelector('[data-role="bulle"]')!.textContent).toContain('250');
    c.enTableau.set(true);
    fixture.detectChanges();
    // Le tableau ne liste que les tranches ou il y a eu de l'argent.
    expect(el.querySelectorAll('[data-role="table-serie"] tbody tr')).toHaveLength(1);
  });

  it('une periode vide le dit', () => {
    const { el } = monter({ ...MARS, encaisseGnf: 0, serie: MARS.serie.map((p) => ({ ...p, encaisseGnf: 0 })) });
    expect(el.querySelector('[data-role="rien"]')).not.toBeNull();
  });

  it('les caisses montrent leur ecart', () => {
    const { el } = monter();
    const table = el.querySelector('[data-role="caisses"]')!;
    expect(table.textContent).toContain('Fanta Camara');
    expect(table.querySelector('.bb-fin__ecart')!.textContent).toContain('billet manquant');
  });

  describe('lot 5b : ce que doivent les assureurs', () => {
    const AVEC = {
      ...MARS,
      facturation: { ...MARS.facturation, partAssureursGnf: 240000 },
      assureurs: [{ idAssureur: 'as-1', assureur: 'NSIA', nombreFactures: 3, factureGnf: 240000, verseGnf: 100000, resteGnf: 140000, dernierVersementLe: '2026-12-01T10:00:00.000Z' }],
    };

    it('sans assureur, pas de section', () => {
      const { el } = monter();
      expect(el.querySelector('[data-role="assureurs"]')).toBeNull();
    });

    it('montre le reste du par assureur et la part des assureurs dans le facture', () => {
      const { el } = monter(AVEC);
      expect(el.querySelector('[data-role="assureurs"]')!.textContent).toContain('NSIA');
      expect(el.querySelector('[data-role="assureurs"]')!.textContent).toContain('140');
      expect(el.querySelector('[data-role="part-assureurs"]')).not.toBeNull();
    });

    it('ouvre le bordereau du mois choisi', () => {
      const ouvrir = vi.spyOn(window, 'open').mockReturnValue(null);
      const { c } = monter(AVEC);
      c.moisBordereau.set('2026-11');
      c.ouvrirBordereau('as-1');
      expect(ouvrir).toHaveBeenCalledWith(expect.stringMatching(/\/admin-structure\/assurances\/as-1\/bordereau\?mois=2026-11$/), '_blank', 'noopener');
      ouvrir.mockRestore();
    });
  });
});

describe('l activite des pharmacies rattachees (2026-12-13)', () => {
  it('rien sans pharmacie rattachee', () => {
    const { el, api } = monter();
    expect(api.get).toHaveBeenCalledWith('/admin-structure/finances/pharmacies');
    expect(el.querySelector('[data-role="pharmacies-finances"]')).toBeNull();
  });

  it('chaque pharmacie, son activite a la demande, en lecture seule', () => {
    const { fixture, el, api } = monter(MARS, [{ id: 'ph-1', nom: 'Pharmacie du CHU' }]);
    const bloc = el.querySelector('[data-role="pharmacies-finances"]')!;
    expect(bloc.textContent).toContain('Pharmacie du CHU');
    expect(el.querySelector('app-activite-pharmacie')).toBeNull();
    (bloc.querySelector('[data-action="activite"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('app-activite-pharmacie')).not.toBeNull();
    expect(api.get).toHaveBeenCalledWith('/admin-structure/pharmacies/ph-1/activite', { periode: 'JOUR' });
    expect(el.querySelector('app-activite-pharmacie input')).toBeNull();
  });
});

describe('jour et nuit (2026-12-15)', () => {
  it('montre l argent de chaque equipe, sa part et son evolution', () => {
    const { el } = monter();
    const jour = el.querySelector('[data-role="equipes"] [data-equipe="JOUR"]')!;
    const nuit = el.querySelector('[data-role="equipes"] [data-equipe="NUIT"]')!;
    expect(jour.textContent).toContain('ADMIN_STRUCTURE.FINANCES.EQUIPE_JOUR');
    expect(jour.querySelector('[data-role="montant-equipe"]')!.textContent).toMatch(/200\s000/);
    expect(jour.textContent).toContain('{"p":80}');
    expect(jour.querySelector('[data-role="evolution-equipe"]')!.textContent).toContain('+100 %');
    expect(nuit.querySelector('[data-role="montant-equipe"]')!.textContent).toMatch(/50\s000/);
    expect(nuit.textContent).toContain('{"p":20}');
    // Sans base la periode d'avant, pas d'evolution.
    expect(nuit.querySelector('[data-role="evolution-equipe"]')).toBeNull();
  });

  it('dit les heures des equipes', () => {
    const { el } = monter({ ...MARS, equipes: { ...MARS.equipes, debutJour: 8, debutNuit: 20 } });
    expect(el.querySelector('[data-role="equipes"]')!.textContent).toContain('{"jour":8,"nuit":20}');
  });

  it('le graphique empile le jour et la nuit, et a son tableau', () => {
    const { c, el, fixture } = monter();
    expect(c.seriesEquipes().map((x) => x.libelle)).toEqual(['ADMIN_STRUCTURE.FINANCES.EQUIPE_JOUR', 'ADMIN_STRUCTURE.FINANCES.EQUIPE_NUIT']);
    expect(c.pointsEquipes()).toHaveLength(31);
    expect(c.pointsEquipes()[2]!.valeurs).toEqual([200000, 50000]);
    const bloc = el.querySelector('[data-role="graphique-equipes"]')!;
    bloc.querySelector<HTMLButtonElement>('[data-action="tableau"]')!.click();
    fixture.detectChanges();
    expect(bloc.querySelector('[data-role="table"]')!.textContent).toMatch(/250\s000/);
  });
});
