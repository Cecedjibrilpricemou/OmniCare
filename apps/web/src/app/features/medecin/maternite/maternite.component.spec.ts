// La maternite (A4) : la liste, l'ouverture d'un dossier, une visite, l'accouchement.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { GrossesseView } from '@baobaoheath/shared-types';

import { MaterniteComponent, termeDepuisDdr } from './maternite.component';
import { MaterniteDossierComponent, visiteAEnvoyer } from './maternite-dossier.component';
import { MaterniteService } from '../../../core/services/maternite.service';
import { HopitalService } from '../../../core/services/hopital.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const DOSSIER: GrossesseView = {
  id: 'g-1', numero: 'GR-1', patiente: { id: 'p-1', prenom: 'Fanta', nom: 'Bah' }, structure: 'Clinique', ddr: '2026-06-01', termePrevu: '2027-03-08',
  semaines: 29, gestite: 2, parite: 1, aRisque: false, statut: 'EN_COURS', nombreVisites: 1, derniereVisite: '2026-12-01T09:00:00.000Z',
  prochaineVisite: '2027-01-05', alertes: ['TENSION_ELEVEE'], facteursRisque: null, ouvertePar: 'Mariama Sow', closeLe: null, closePar: null,
  modeAccouchement: null, detailFin: null, naissances: [], peutModifier: true,
  visites: [{ id: 'v-1', rang: 1, faiteLe: '2026-12-01T09:00:00.000Z', semaines: 26, poidsKg: 68, tensionSystolique: 150, tensionDiastolique: 95,
    hauteurUterineCm: 26, bcf: 140, observations: null, prochaineVisite: '2027-01-05', par: 'Mariama Sow', alertes: ['TENSION_ELEVEE'] }],
};

function service() {
  return {
    grossesses: vi.fn(() => of({ success: true, data: [DOSSIER] })),
    dossier: vi.fn(() => of({ success: true, data: DOSSIER })),
    ouvrir: vi.fn(() => of({ success: true, data: DOSSIER })),
    ajouterVisite: vi.fn(() => of({ success: true, data: DOSSIER })),
    accouchement: vi.fn(() => of({ success: true, data: { ...DOSSIER, statut: 'ACCOUCHEE', peutModifier: false } })),
    interrompre: vi.fn(() => of({ success: true, data: DOSSIER })),
  };
}

function configurer(s: ReturnType<typeof service>, extra: unknown[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: MaterniteService, useValue: s },
      { provide: HopitalService, useValue: { rechercherPatients: vi.fn(() => of({ success: true, data: [
        { id: 'p-1', prenom: 'Fanta', nom: 'Bah', sexe: 'F', prefecture: 'Conakry', telephoneMasque: '***123', dateNaissance: '1995-01-01', episodeOuvert: null },
        { id: 'p-2', prenom: 'Moussa', nom: 'Camara', sexe: 'M', prefecture: 'Conakry', telephoneMasque: '***456', dateNaissance: '1990-01-01', episodeOuvert: null },
      ] })) } },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
      ...extra as never[],
    ],
  });
}

describe('maternite : les utilitaires', () => {
  it('terme = dernieres regles + 280 jours', () => {
    expect(termeDepuisDdr('2026-06-01')).toBe('2027-03-08');
    expect(termeDepuisDdr('')).toBeNull();
  });
  it('visiteAEnvoyer ne garde que ce qui est rempli', () => {
    expect(visiteAEnvoyer({ poidsKg: 70.5, ts: 120, td: 80, hu: null, bcf: null, observations: '  ', prochaine: '' })).toEqual({ poidsKg: 70.5, tensionSystolique: 120, tensionDiastolique: 80 });
    expect(visiteAEnvoyer({ poidsKg: null, ts: null, td: null, hu: 28, bcf: 140, observations: ' RAS ', prochaine: '2027-01-09' })).toEqual({ hauteurUterineCm: 28, bcf: 140, observations: 'RAS', prochaineVisite: '2027-01-09' });
  });
});

describe('maternite : la liste', () => {
  it('affiche les dossiers et leurs alertes ; ouvre un dossier pour une patiente (femmes seulement)', () => {
    const s = service();
    configurer(s);
    const f = TestBed.createComponent(MaterniteComponent);
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('[data-role="grossesse"]').length).toBe(1);
    expect(el.textContent).toContain('MATERNITE.ALERTE_TENSION_ELEVEE');

    const c = f.componentInstance;
    c.recherche.set('Bah'); c.chercher();
    expect(c.resultats().map((p) => p.id)).toEqual(['p-1']);
    c.choisir(c.resultats()[0]);
    c.ddr.set('2026-06-01'); c.gestite.set(2); c.parite.set(2);
    expect(c.peutOuvrir()).toBe(false);
    c.parite.set(1);
    c.ouvrir();
    expect(s.ouvrir).toHaveBeenCalledWith({ idPatient: 'p-1', ddr: '2026-06-01', gestite: 2, parite: 1, aRisque: false });
    expect(nav).toHaveBeenCalledWith(['/medecin/maternite', 'g-1']);
  });
});

describe('maternite : le dossier', () => {
  function monter() {
    const s = service();
    configurer(s, [{ provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'g-1' }) } } }]);
    const f = TestBed.createComponent(MaterniteDossierComponent);
    f.detectChanges();
    return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, s };
  }

  it('montre les visites et leurs alertes', () => {
    const { el } = monter();
    expect(el.querySelectorAll('[data-role="visite"]').length).toBe(1);
    expect(el.querySelector('[data-role="actions"]')).not.toBeNull();
  });

  it('note une visite ; rien de rempli, rien d envoye', () => {
    const { c, s } = monter();
    c.noterVisite();
    expect(s.ajouterVisite).not.toHaveBeenCalled();
    c.ts.set(130); c.td.set(85); c.prochaine.set('2027-01-09');
    c.noterVisite();
    expect(s.ajouterVisite).toHaveBeenCalledWith('g-1', { tensionSystolique: 130, tensionDiastolique: 85, prochaineVisite: '2027-01-09' });
    expect(c.ts()).toBeNull();
  });

  it('enregistre un accouchement de jumeaux', () => {
    const { c, s, f, el } = monter();
    c.le.set('2026-12-26T06:30'); c.mode.set('CESARIENNE');
    c.majEnfant(0, 'poidsGrammes', 2500);
    c.ajouterEnfant(); c.majEnfant(1, 'sexe', 'M');
    c.enregistrerAccouchement();
    const dto = (s.accouchement.mock.calls[0] as unknown[])[1] as { mode: string; naissances: unknown[] };
    expect(dto.mode).toBe('CESARIENNE');
    expect(dto.naissances).toEqual([
      { sexe: 'F', poidsGrammes: 2500, apgar1: null, apgar5: null, issue: 'VIVANT' },
      { sexe: 'M', poidsGrammes: null, apgar1: null, apgar5: null, issue: 'VIVANT' },
    ]);
    f.detectChanges();
    expect(el.querySelector('[data-role="actions"]')).toBeNull();
  });

  it('interruption : un motif d au moins 5 caracteres', () => {
    const { c, s } = monter();
    c.motif.set('abc'); c.interrompre();
    expect(s.interrompre).not.toHaveBeenCalled();
    c.motif.set('fausse couche'); c.interrompre();
    expect(s.interrompre).toHaveBeenCalledWith('g-1', 'fausse couche');
  });
});
