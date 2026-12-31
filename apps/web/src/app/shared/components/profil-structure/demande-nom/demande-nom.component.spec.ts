// Le changement de nom, vu du responsable de la structure (2026-12-31) : il
// demande avec un objectif et une explication, puis suit l'etat.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { DemandeNomView } from '@baobaoheath/shared-types';

import { DemandeNomStructureComponent } from './demande-nom.component';
import { ProfilStructureService } from '../../../services/profil-structure.service';
import { I18nService } from '../../../services/i18n.service';
import fr from '../../../i18n/fr.json';
import en from '../../../i18n/en.json';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const DEMANDE: DemandeNomView = {
  id: 'dn-1', ancienNom: 'Clinique Reelle', nomDemande: 'Clinique Test', nomRetenu: null, objectif: 'PHASE_TEST',
  explication: 'Nous testons la plateforme.', statut: 'EN_ATTENTE', motifRefus: null, creeLe: '2026-12-31T08:00:00.000Z', traiteeLe: null,
};

function monter(derniere: DemandeNomView | null) {
  const service = {
    maDemandeNom: vi.fn(() => of({ success: true, data: derniere })),
    demanderChangementNom: vi.fn(() => of({ success: true, data: DEMANDE })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DemandeNomStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ProfilStructureService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const f = TestBed.createComponent(DemandeNomStructureComponent);
  f.componentRef.setInput('nomActuel', 'Clinique Reelle');
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, service, toastr };
}

describe('demander un changement de nom', () => {
  it('sans demande : un bouton, qui ouvre le formulaire avec les quatre objectifs', () => {
    const { f, el } = monter(null);
    (el.querySelector('[data-action="demander-nom"]') as HTMLButtonElement).click();
    f.detectChanges();
    const options = Array.from(el.querySelectorAll('[data-champ="objectif"] option')).map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(['PHASE_TEST', 'ERREUR_NOM', 'CHANGEMENT_OFFICIEL', 'AUTRE']);
  });

  it('envoie le nom, l objectif et l explication ; puis montre l attente', () => {
    const { f, c, el, service, toastr } = monter(null);
    c.ouvrir();
    c.nom.set(' Clinique Test ');
    c.objectif.set('ERREUR_NOM');
    c.explication.set('Le nom enregistre comporte une faute.');
    expect(c.peutEnvoyer()).toBe(true);
    c.envoyer();
    f.detectChanges();
    expect(service.demanderChangementNom).toHaveBeenCalledWith({ nomDemande: 'Clinique Test', objectif: 'ERREUR_NOM', explication: 'Le nom enregistre comporte une faute.' });
    expect(toastr.success).toHaveBeenCalledWith('NOM_STRUCTURE.ENVOYEE');
    expect(el.querySelector('[data-etat="EN_ATTENTE"]')).not.toBeNull();
    expect(el.querySelector('[data-action="demander-nom"]')).toBeNull();
  });

  it('pas d envoi sans explication suffisante, ni avec le nom actuel', () => {
    const { c } = monter(null);
    c.ouvrir();
    c.nom.set('Clinique Test');
    c.explication.set('court');
    expect(c.peutEnvoyer()).toBe(false);
    c.nom.set(' clinique reelle ');
    c.explication.set('Une explication assez longue.');
    expect(c.peutEnvoyer()).toBe(false);
  });

  it('une demande en attente : pas de seconde demande', () => {
    const { el } = monter(DEMANDE);
    expect(el.querySelector('[data-etat="EN_ATTENTE"]')).not.toBeNull();
    expect(el.querySelector('[data-action="demander-nom"]')).toBeNull();
  });

  it('refusee : la raison est montree, et on peut redemander', () => {
    const { el } = monter({ ...DEMANDE, statut: 'REFUSEE', motifRefus: 'Nom trop proche' });
    expect(el.querySelector('[data-etat="REFUSEE"]')).not.toBeNull();
    expect(el.querySelector('[data-action="demander-nom"]')).not.toBeNull();
  });

  it('chaque texte existe en francais et en anglais', () => {
    const cles = ['DEMANDER', 'CHAMP_NOM', 'NOM_ACTUEL', 'CHAMP_OBJECTIF', 'CHAMP_EXPLICATION', 'EXPLICATION_AIDE', 'ENVOYER', 'ENVOYEE', 'ERR',
      'ETAT_EN_ATTENTE', 'ETAT_ACCEPTEE', 'ETAT_REFUSEE', 'OBJECTIF_PHASE_TEST', 'OBJECTIF_ERREUR_NOM', 'OBJECTIF_CHANGEMENT_OFFICIEL', 'OBJECTIF_AUTRE'];
    for (const langue of [fr, en] as unknown as Array<Record<string, Record<string, string>>>) {
      for (const cle of cles) expect(langue['NOM_STRUCTURE']![cle], cle).toBeTruthy();
    }
  });
});
