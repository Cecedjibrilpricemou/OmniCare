// Les prix de l'etablissement (2026-12-02) ; ses regles de caisse ont leur page (lot A).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ActeTarifeView } from '@baobaoheath/shared-types';

import { TarifsComponent } from './tarifs.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const ACTES: ActeTarifeView[] = [
  { id: 'a-1', libelle: 'Consultation de médecine générale', categorie: 'CONSULTATION', specialite: null, prixGnf: 50000, actif: true, modifieLe: '2026-12-02T10:00:00.000Z', modifiePar: 'Mariama Bah' },
  { id: 'a-2', libelle: 'Pansement simple', categorie: 'SOIN', specialite: null, prixGnf: 15000, actif: true, modifieLe: '2026-12-02T10:00:00.000Z', modifiePar: null },
];

function monter(role = 'ADMIN_STRUCTURE') {
  const api = {
    get: vi.fn((url: string) => of({ success: true, data: url.endsWith('regles-caisse')
      ? { paiementAvantConsultation: true, modesAcceptes: ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'], plafondRemisePourcent: 0, cautionHospitalisationGnf: 0 }
      : ACTES })),
    post: vi.fn((_url: string, dto: Record<string, unknown>) => of({ success: true, data: { ...dto, id: 'a-3', actif: true, modifieLe: '' } })),
    patch: vi.fn((url: string, dto: Record<string, unknown>) => of({ success: true, data: { ...ACTES[0], ...dto } })),
    put: vi.fn((_url: string, dto: unknown) => of({ success: true, data: dto })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TarifsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: AuthService, useValue: { currentUser: signal({ role }) } },
    ],
  });
  const fixture = TestBed.createComponent(TarifsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('tarifs et paiement', () => {
  it('range les actes par categorie', () => {
    const { el, fixture } = monter();
    fixture.detectChanges();
    expect(el.querySelectorAll('.bb-tarifs__categorie')).toHaveLength(2);
    expect(el.querySelector('[data-acte="Pansement simple"]')).not.toBeNull();
  });

  // 2026-12-26 : qui a fixe un prix se lit dans la liste ; un acte d'avant n'a pas d'auteur.
  it('dit qui a fixe le prix, quand on le sait', () => {
    const { el } = monter();
    expect(el.querySelector('[data-acte="Consultation de médecine générale"] [data-role="modifie-par"]')?.textContent).toContain('ADMIN_STRUCTURE.TARIFS.MODIFIE_PAR');
    expect(el.querySelector('[data-acte="Pansement simple"] [data-role="modifie-par"]')).toBeNull();
  });

  it('ajoute un acte avec sa categorie, sa specialite et son prix', () => {
    const { c, api } = monter();
    c.nouvelleCategorie.set('CONSULTATION');
    c.nouveauLibelle.set('Consultation cardiologue');
    c.nouvelleSpecialite.set('CARDIOLOGIE');
    c.nouveauPrix.set(150000);
    c.ajouter();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/tarifs', {
      libelle: 'Consultation cardiologue', categorie: 'CONSULTATION', specialite: 'CARDIOLOGIE', prixGnf: 150000,
    });
    expect(c.actes().map((a) => a.id)).toContain('a-3');
  });

  it('refuse un acte sans prix, et propose les actes courants non encore declares', () => {
    const { c } = monter();
    c.nouveauLibelle.set('Injection');
    c.nouveauPrix.set(0);
    expect(c.peutAjouter()).toBe(false);
    c.nouvelleCategorie.set('SOIN');
    expect(c.suggestions()).toContain('Injection');
    expect(c.suggestions()).not.toContain('Pansement simple');
  });

  it('change un prix, desactive un acte', () => {
    const { c, api } = monter();
    const acte = c.actes()[0]!;
    acte.prixSaisi = 60000;
    expect(c.prixChange(acte)).toBe(true);
    c.enregistrerPrix(acte);
    expect(api.patch).toHaveBeenCalledWith('/admin-structure/tarifs/a-1', { prixGnf: 60000 });
    c.basculerActif(c.actes()[0]!);
    expect(api.patch).toHaveBeenLastCalledWith('/admin-structure/tarifs/a-1', { actif: false });
  });

  // Lot A (2026-12-15) : les regles de caisse ont leur page ; les tarifs y menent.
  it('mene aux regles de caisse, qui ne sont plus sur cette page', () => {
    const { el, fixture, api } = monter('AGENT_ACCUEIL');
    fixture.detectChanges();
    expect(el.querySelector('[data-role="lien-regles"] a')?.getAttribute('href')).toContain('regles-caisse');
    expect(el.querySelector('[data-action="enregistrer-regles"]')).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith('/admin-structure/regles-caisse');
  });
});

// Lot T7 (2026-12-14) : la consultation en ligne a sa page ; les tarifs y menent.
describe('la consultation en ligne de la clinique', () => {
  it('le responsable trouve le lien vers sa page', () => {
    const { el, fixture } = monter('ADMIN_STRUCTURE');
    fixture.detectChanges();
    expect(el.querySelector('[data-role="lien-tele"] a')?.getAttribute('href')).toContain('teleconsultation');
    expect(el.querySelector('[data-role="proposee"]')).toBeNull();
  });

  it('un metier qui gere les tarifs par delegation ne le voit pas', () => {
    const { el, fixture, api } = monter('AGENT_ACCUEIL');
    fixture.detectChanges();
    expect(el.querySelector('[data-role="lien-tele"]')).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith('/admin-structure/teleconsultation');
  });
});
