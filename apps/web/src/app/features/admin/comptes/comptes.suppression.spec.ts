// Supprimer un compte (2026-11-29) : definitif, reserve au super
// administrateur, avec un motif et l'identifiant du compte retape a la main.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import type { CompteView, Role } from '@baobaoheath/shared-types';

import { ComptesComponent } from './comptes.component';
import { AdminService } from '../../../core/services/admin.service';
import { AuthService } from '../../../core/services/auth.service';

const PHARMACIEN = {
  id: 'ph-1', prenom: 'Mariama', nom: 'Diallo', email: 'Mariama@exemple.test', telephone: '620000001', role: 'PHARMACIEN',
  estActif: true, structure: 'Pharmacie Moody Oury', derniereConnexion: null, suspension: null, fermeSansMotif: false,
  soumisOrdre: true, numeroOrdre: null, ordreVerifieLe: null, suppression: null,
} as CompteView;
const SUPPRIME = {
  ...PHARMACIEN, id: 'ph-2', email: null, telephone: 'supprime-ph-2', estActif: false,
  suppression: { supprimeLe: '2026-11-29T10:00:00.000Z', motif: 'Compte de test de la recette', parQui: 'Cece Admin' },
} as CompteView;
const MOTIF = 'Compte de test cree pendant la recette';

function monter(role: Role = 'SUPER_ADMIN') {
  const appels = { suppressions: [] as [string, string][], recherches: 0, filtres: [] as Record<string, unknown>[] };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ComptesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AuthService, useValue: { userRole: signal(role), currentUser: signal({ id: 'u-admin', role }) } },
      {
        provide: AdminService,
        useValue: {
          rechercherComptes: (filtres: Record<string, unknown>) => {
            appels.recherches++;
            appels.filtres.push(filtres);
            return of({ success: true, data: { comptes: [PHARMACIEN, SUPPRIME], total: 2, page: 1, limit: 50 } });
          },
          supprimerCompte: (id: string, motif: string) => {
            appels.suppressions.push([id, motif]);
            return of({ success: true, data: { id, nomComplet: 'Mariama Diallo', sessionsFermees: 1, avisEnvoyes: 2 } });
          },
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(ComptesComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, appels, rendre };
}

describe('comptes : supprimer', () => {
  it('ne part qu avec un motif ET l e-mail retape, puis recharge', () => {
    const { c, appels } = monter();
    c.demanderSuppression(PHARMACIEN);
    c.motifSuppression.set(MOTIF);
    expect(c.peutConfirmerSuppression()).toBe(false);
    c.saisieConfirmation.set('autre@exemple.test');
    expect(c.peutConfirmerSuppression()).toBe(false);
    c.saisieConfirmation.set('  mariama@exemple.test ');
    c.motifSuppression.set('court');
    expect(c.peutConfirmerSuppression()).toBe(false);
    c.motifSuppression.set(MOTIF);

    c.confirmerSuppression();

    expect(appels.suppressions).toEqual([['ph-1', MOTIF]]);
    expect(c.aSupprimer()).toBeNull();
    expect(appels.recherches).toBe(2);
    expect(c.succes()).toContain('2');
  });

  it('sans e-mail, c est le telephone qu on retape', () => {
    const { c } = monter();
    expect(c.identifiantDe({ ...PHARMACIEN, email: null })).toBe('620000001');
  });

  it('le bouton n existe que pour le super administrateur', () => {
    expect(monter('SUPER_ADMIN').rendre().querySelectorAll('.comptes-table__supprimer')).toHaveLength(1);
    expect(monter('ADMIN_NATIONAL').rendre().querySelectorAll('.comptes-table__supprimer')).toHaveLength(0);
  });

  it('un compte supprime le dit, et ne propose plus aucune action', () => {
    const el = monter().rendre();
    const lignes = el.querySelectorAll('.comptes-table tbody tr');
    expect(lignes[1].querySelector('.comptes-table__etat--supprime')).not.toBeNull();
    expect(lignes[1].textContent).toContain('Compte de test de la recette');
    expect(lignes[1].querySelectorAll('.comptes-table__actions button')).toHaveLength(0);
  });

  it('l onglet Historique demande les comptes supprimes, sans filtre d etat', () => {
    const { c, appels } = monter();
    expect(appels.filtres[0]['supprimes']).toBeUndefined();
    c.etat.set('actifs');
    c.changerOnglet('historique');
    expect(appels.filtres[1]).toMatchObject({ supprimes: true, actifs: undefined });
    c.changerOnglet('comptes');
    expect(appels.filtres[2]).toMatchObject({ supprimes: undefined, actifs: true });
  });

  it('chaque texte existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    for (const bloc of ['COMPTES', 'STRUCTURES']) {
      const cles = Object.keys(fr.ADMIN[bloc]).filter((k) => k.startsWith('SUPPR') || k === 'ERR_SUPPRESSION');
      expect(cles.length).toBeGreaterThan(5);
      for (const k of cles) expect(typeof en.ADMIN[bloc][k], `${bloc}.${k}`).toBe('string');
    }
  });
});
