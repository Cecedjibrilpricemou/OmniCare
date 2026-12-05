// Les metiers de l'etablissement (2026-12-04) : partir d'un modele, cocher
// dans la liste du metier de base, confirmer un changement qui touche des
// comptes.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { MetierStructureView } from '@baobaoheath/shared-types';

import { MetiersComponent } from './metiers.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const SECRETAIRE: MetierStructureView = {
  id: 'm-1', nom: 'Secretaire medicale', description: null, roleBase: 'AGENT_ACCUEIL',
  permissions: ['ACCUEIL_ADMISSION', 'ACCUEIL_RENDEZ_VOUS'], actif: true, nombrePersonnes: 3, idServices: [],
};

function monter(metiers: MetierStructureView[] = [SECRETAIRE]) {
  const api = {
    get: vi.fn((url: string) => of({
      success: true,
      data: url.endsWith('/services')
        ? [{ id: 'svc-1', nom: 'Maternite', actif: true, nbMedecins: 0 }]
        : { metiers, rolesBase: ['AGENT_ACCUEIL', 'CAISSIER', 'INFIRMIER', 'SAGE_FEMME', 'MEDECIN'] },
    })),
    post: vi.fn((_u: string, corps: Record<string, unknown>) => of({ success: true, data: { ...SECRETAIRE, id: 'm-2', ...corps, nombrePersonnes: 0, actif: true } })),
    patch: vi.fn((_u: string, corps: Record<string, unknown>) => of({ success: true, data: { ...SECRETAIRE, ...corps } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [MetiersComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(MetiersComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('les metiers de l etablissement', () => {
  it('liste les metiers, avec le nombre de personnes', () => {
    const { el } = monter();
    expect(el.querySelector('[data-metier="Secretaire medicale"]')!.textContent).toContain('METIERS.PERM_ACCUEIL_ADMISSION');
  });

  it('un modele pre-remplit le metier de base et les permissions', () => {
    const { c } = monter([]);
    c.nouveau(c.modeles().find((m) => m.cle === 'MAJOR'));
    expect(c.roleBase()).toBe('INFIRMIER');
    expect([...c.cochees()]).toEqual(['LITS_VOIR', 'LITS_MENAGE']);
    expect(c.nom()).toBe('METIERS.MODELE_MAJOR');
  });

  it('on ne coche que ce que le metier de base permet : jamais d argent pour un soignant', () => {
    const { c } = monter();
    c.nouveau();
    c.changerRoleBase('INFIRMIER');
    const proposees = c.permissionsProposees().flatMap((d) => d.permissions);
    // Lot 2 de la messagerie : un soignant peut recevoir les annonces de l'equipe, jamais l'argent.
    expect(proposees.map((p) => p.code)).toEqual(['LITS_VOIR', 'LITS_MENAGE', 'HOSPI_INSTALLER', 'MESSAGERIE_PUBLIER']);
    expect(proposees.some((p) => p.argent)).toBe(false);
    expect([...c.cochees()]).not.toContain('MESSAGERIE_PUBLIER');
    c.changerRoleBase('CAISSIER');
    // La caisse peut recevoir les delegations ; elles ne sont pas cochees d'office.
    expect(c.permissionsProposees().flatMap((d) => d.permissions.map((p) => p.code))).toEqual(['CAISSE_ENCAISSER', 'CAISSE_REMISE', 'CAISSE_ASSURANCE', 'GESTION_FINANCES', 'GESTION_TARIFS', 'GESTION_CHAMBRES', 'GESTION_STOCK', 'MESSAGERIE_PUBLIER', 'BOITE_STRUCTURE']);
    expect([...c.cochees()]).toEqual(['CAISSE_ENCAISSER', 'CAISSE_REMISE', 'CAISSE_ASSURANCE']);
  });

  it('cree un metier avec ses permissions, dans l ordre de la liste', () => {
    const { c, api } = monter([]);
    c.nouveau();
    c.nom.set('Caissier junior');
    c.changerRoleBase('CAISSIER');
    c.basculer('CAISSE_REMISE', false);
    c.enregistrer();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/metiers', {
      nom: 'Caissier junior', description: null, roleBase: 'CAISSIER', permissions: ['CAISSE_ENCAISSER', 'CAISSE_ASSURANCE'], idServices: [],
    });
  });

  it('un changement qui touche des comptes se confirme d abord', () => {
    const { c, el, fixture, api } = monter();
    c.modifier(SECRETAIRE);
    c.basculer('ACCUEIL_RENDEZ_VOUS', false);
    c.enregistrer();
    fixture.detectChanges();
    expect(api.patch).not.toHaveBeenCalled();
    expect(el.querySelector('[data-role="confirmation"]')).not.toBeNull();
    c.enregistrer();
    expect(api.patch).toHaveBeenCalledWith('/admin-structure/metiers/m-1', { nom: 'Secretaire medicale', description: null, permissions: ['ACCUEIL_ADMISSION'], idServices: [] });
  });

  it('le caissier-comptable : une delegation, signalee', () => {
    const { c, el, fixture } = monter([]);
    c.nouveau(c.modeles().find((m) => m.cle === 'CAISSIER_COMPTABLE'));
    fixture.detectChanges();
    expect([...c.cochees()]).toContain('GESTION_FINANCES');
    expect(el.querySelector('[data-role="delegation-aide"]')).not.toBeNull();
  });

  it('le perimetre : les services coches partent avec le metier', () => {
    const { c, el, fixture, api } = monter([]);
    c.nouveau(c.modeles().find((m) => m.cle === 'MAJOR'));
    fixture.detectChanges();
    (el.querySelector('[data-service="svc-1"]') as HTMLInputElement).click();
    c.enregistrer();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/metiers', expect.objectContaining({ roleBase: 'INFIRMIER', idServices: ['svc-1'] }));
  });
});
