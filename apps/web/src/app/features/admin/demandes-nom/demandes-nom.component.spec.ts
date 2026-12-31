// Les demandes de changement de nom, cote super admin (2026-12-31).
//
// Ce que ce fichier tient :
//   - la page s'ouvre sur les demandes en attente, et sait tout montrer ;
//   - chaque demande montre son objectif et son explication ;
//   - valider envoie le nom retenu, corrige au besoin ;
//   - refuser exige un vrai motif ;
//   - une demande traitee montre qui l'a traitee, sans nouvelle decision ;
//   - chaque texte existe en francais et en anglais.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { DemandeNomView } from '@baobaoheath/shared-types';

import { DemandesNomAdminComponent } from './demandes-nom.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import fr from '../../../shared/i18n/fr.json';
import en from '../../../shared/i18n/en.json';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const demande = (o: Partial<DemandeNomView> = {}): DemandeNomView => ({
  id: 'dn-1', ancienNom: 'Clinique Reelle', nomDemande: 'Clinique Test', nomRetenu: null, objectif: 'PHASE_TEST',
  explication: 'Nous testons la plateforme sans le vrai nom.', statut: 'EN_ATTENTE', motifRefus: null,
  creeLe: '2026-12-31T08:00:00.000Z', traiteeLe: null,
  structure: { id: 'st-1', nom: 'Clinique Reelle', type: 'CLINIQUE' }, demandeur: { prenom: 'Awa', nom: 'Diallo' }, traitePar: null,
  ...o,
});

function monter(demandes: DemandeNomView[]) {
  const service = {
    demandesNom: vi.fn(() => of({ success: true, data: demandes })),
    accepterDemandeNom: vi.fn(() => of({ success: true, data: demande({ statut: 'ACCEPTEE' }) })),
    refuserDemandeNom: vi.fn(() => of({ success: true, data: demande({ statut: 'REFUSEE' }) })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DemandesNomAdminComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(DemandesNomAdminComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

async function ouvrirLaPremiere(fixture: ReturnType<typeof monter>['fixture'], el: HTMLElement) {
  (el.querySelector('.dna-item') as HTMLButtonElement).click();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('les demandes de changement de nom (super admin)', () => {
  it("s'ouvre sur les demandes en attente, et sait toutes les montrer", () => {
    const { c, el, service } = monter([demande()]);
    expect(service.demandesNom).toHaveBeenCalledWith('EN_ATTENTE');
    expect(el.querySelector('.dna-item')!.textContent).toContain('Clinique Test');
    c.choisirFiltre(null);
    expect(service.demandesNom).toHaveBeenLastCalledWith(undefined);
  });

  it("montre l'objectif, l'explication et qui demande", async () => {
    const { el, fixture } = monter([demande()]);
    await ouvrirLaPremiere(fixture, el);
    const detail = el.querySelector('.dna-detail')!.textContent!;
    expect(detail).toContain('NOM_STRUCTURE.OBJECTIF_PHASE_TEST');
    expect(detail).toContain('Nous testons la plateforme sans le vrai nom.');
    expect(detail).toContain('Awa Diallo');
    expect(detail).toContain('Clinique Reelle');
  });

  it('valide avec le nom retenu, corrige au besoin, puis relit la file', async () => {
    const { el, fixture, c, service, toastr } = monter([demande()]);
    await ouvrirLaPremiere(fixture, el);
    expect(c.nomRetenu).toBe('Clinique Test');
    c.nomRetenu = '  Clinique Essai ';
    c.valider();
    expect(service.accepterDemandeNom).toHaveBeenCalledWith('dn-1', { nomRetenu: 'Clinique Essai' });
    expect(toastr.success).toHaveBeenCalledWith('NOM_STRUCTURE.ADMIN.VALIDEE');
    expect(service.demandesNom).toHaveBeenCalledTimes(2);
  });

  it('refuser exige un vrai motif', async () => {
    const { el, fixture, c, service } = monter([demande()]);
    await ouvrirLaPremiere(fixture, el);
    c.motif = 'non';
    fixture.detectChanges();
    expect((el.querySelector('[data-action="refuser-nom"]') as HTMLButtonElement).disabled).toBe(true);
    c.refuser();
    expect(service.refuserDemandeNom).not.toHaveBeenCalled();
    c.motif = '  Le nouveau nom ressemble a une vraie structure ';
    c.refuser();
    expect(service.refuserDemandeNom).toHaveBeenCalledWith('dn-1', 'Le nouveau nom ressemble a une vraie structure');
  });

  it("une demande traitee montre qui l'a traitee, sans nouvelle decision", async () => {
    const { el, fixture } = monter([demande({
      statut: 'REFUSEE', motifRefus: 'Nom trop proche', traiteeLe: '2026-12-31T09:00:00.000Z', traitePar: { prenom: 'Super', nom: 'Admin' },
    })]);
    await ouvrirLaPremiere(fixture, el);
    expect(el.querySelector('[data-etat="REFUSEE"]')!.textContent).toContain('Super Admin');
    expect(el.querySelector('[data-action="valider-nom"]')).toBeNull();
    expect(el.querySelector('[data-action="refuser-nom"]')).toBeNull();
  });

  it('un changement fait par le super admin est signale comme tel', async () => {
    const { el, fixture } = monter([demande({ statut: 'DIRECTE', nomRetenu: 'Clinique Test', traitePar: { prenom: 'Super', nom: 'Admin' } })]);
    await ouvrirLaPremiere(fixture, el);
    expect(el.querySelector('[data-etat="DIRECTE"]')).not.toBeNull();
  });

  it('chaque texte existe en francais et en anglais', () => {
    const cles = ['TITRE', 'SOUS_TITRE', 'FILTRE_EN_ATTENTE', 'FILTRE_ACCEPTEE', 'FILTRE_REFUSEE', 'FILTRE_DIRECTE', 'FILTRE_TOUTES',
      'VIDE', 'CHOISIR', 'NOM_ACTUEL', 'ANCIEN_NOM', 'NOM_DEMANDE', 'OBJECTIF', 'EXPLICATION', 'DEMANDEUR',
      'NOM_RETENU', 'VALIDER', 'VALIDEE', 'MOTIF', 'REFUSER', 'REFUSEE', 'DECISION_ACCEPTEE', 'DECISION_REFUSEE', 'DECISION_DIRECTE',
      'RENOMMER', 'RENOMMER_TITRE', 'RENOMMEE', 'ERR'];
    for (const langue of [fr, en] as unknown as Array<Record<string, Record<string, Record<string, string>>>>) {
      for (const cle of cles) expect(langue['NOM_STRUCTURE']!['ADMIN']![cle], cle).toBeTruthy();
    }
    for (const langue of [fr, en] as unknown as Array<Record<string, Record<string, string>>>) {
      expect(langue['ADMIN']!['NAV_DEMANDES_NOM']).toBeTruthy();
    }
  });
});
