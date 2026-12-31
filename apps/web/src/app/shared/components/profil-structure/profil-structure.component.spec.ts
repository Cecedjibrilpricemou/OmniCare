// La page « Profil de la structure » (2026-12-05).
//
// Ce que ce fichier tient :
//   - le nom et le type se lisent, sans champ pour les changer ;
//   - seuls les champs changes partent ; un champ vide efface la valeur ;
//   - rien de change : le bouton reste eteint ;
//   - le logo se change ici (il a quitte « Apparence ») ;
//   - un membre qui n'est pas le responsable lit un refus, pas une erreur ;
//   - le mot de passe est a cote, dans la meme page.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ProfilStructureView } from '@baobaoheath/shared-types';

import { ProfilStructureComponent } from './profil-structure.component';
import { ProfilStructureService } from '../../services/profil-structure.service';
import { PaletteStructureService } from '../../services/palette-structure.service';
import { I18nService } from '../../services/i18n.service';
import { AuthService } from '../../../core/services/auth.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const FICHE: ProfilStructureView = {
  nom: 'Clinique du Fleuve', type: 'CLINIQUE', prefecture: 'Conakry', commune: 'Kaloum', quartier: null,
  adresse: 'Rue KA-020', telephone: '+224620000001', telephone2: null, telephoneUrgence: null, email: 'contact@fleuve.gn',
  logoUrl: '', rccm: 'GN.TCC.2026.A.00001', numeroAgrementCreation: null, numeroAgrementExploitation: null,
};

function monter(lecture = of({ success: true, data: FICHE })) {
  const modifier = vi.fn((dto: Record<string, unknown>) => of({ success: true, data: { ...FICHE, ...dto } }));
  const televerserLogo = vi.fn(() => of({ success: true, data: { logoUrl: '/uploads/structures/l.png' } }));
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ProfilStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: ProfilStructureService, useValue: { lire: () => lecture, modifier, maDemandeNom: () => of({ success: true, data: null }) } },
      { provide: PaletteStructureService, useValue: { televerserLogo, retirerLogo: vi.fn(() => of({ success: true, data: {} })) } },
      { provide: AuthService, useValue: { currentUser: signal({ role: 'ADMIN_STRUCTURE' }), changerMotDePasse: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const fixture = TestBed.createComponent(ProfilStructureComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const champ = (c: string) => el.querySelector<HTMLInputElement>(`[data-champ="${c}"]`)!;
  const saisir = (c: string, v: string) => {
    champ(c).value = v;
    champ(c).dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const bouton = () => el.querySelector<HTMLButtonElement>('[data-role="enregistrer"]')!;
  return { fixture, el, champ, saisir, bouton, modifier, televerserLogo, toastr };
}

describe('le profil de la structure', () => {
  it('le nom et le type se lisent, sans champ pour les changer', () => {
    const { el, champ } = monter();
    expect(el.querySelector('.bb-pst__nom')?.textContent).toContain('Clinique du Fleuve');
    expect(el.querySelector('.bb-pst__type')?.textContent).toContain('PROFIL_STRUCTURE.TYPE_CLINIQUE');
    expect(el.querySelector('[data-champ="nom"]')).toBeNull();
    expect(champ('telephone').value).toBe('+224620000001');
    expect(champ('email').value).toBe('contact@fleuve.gn');
  });

  it('rien de change : le bouton reste eteint', () => {
    const { bouton } = monter();
    expect(bouton().disabled).toBe(true);
  });

  it('seuls les champs changes partent ; vide efface', async () => {
    const { saisir, bouton, modifier, fixture, toastr } = monter();
    saisir('telephone2', ' +224620000002 ');
    saisir('email', '');
    expect(bouton().disabled).toBe(false);
    bouton().click();
    fixture.detectChanges();
    expect(modifier).toHaveBeenCalledWith({ telephone2: '+224620000002', email: null });
    expect(toastr.success).toHaveBeenCalled();
    expect(bouton().disabled).toBe(true);
  });

  it('le logo se change ici', () => {
    const { el, fixture, televerserLogo } = monter();
    const champ = el.querySelector<HTMLInputElement>('input[type=file]')!;
    const fichier = new File([new Uint8Array(8)], 'logo.png', { type: 'image/png' });
    Object.defineProperty(champ, 'files', { value: [fichier] });
    champ.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(televerserLogo).toHaveBeenCalledWith(fichier);
    expect(el.querySelector('.bb-pst__logo img')?.getAttribute('src')).toMatch(/l\.png$/);
    expect(el.querySelector('[data-role="logo-retirer"]')).not.toBeNull();
  });

  it('un membre qui n est pas le responsable lit un refus', () => {
    const { el, toastr } = monter(throwError(() => ({ status: 403 })) as never);
    expect(el.querySelector('[data-etat="refusee"]')).not.toBeNull();
    expect(el.querySelector('[data-champ="telephone"]')).toBeNull();
    expect(toastr.error).not.toHaveBeenCalled();
  });

  // 2026-12-12 : le numero d'urgence, montre aux patients de la clinique.
  it('une clinique saisit son numero d urgence, en champ telephone', async () => {
    const { champ, saisir, bouton, modifier, fixture } = monter();
    expect(champ('telephoneUrgence').type).toBe('tel');
    saisir('telephoneUrgence', '+224620000099');
    bouton().click();
    await fixture.whenStable();
    expect(modifier).toHaveBeenCalledWith({ telephoneUrgence: '+224620000099' });
  });

  it('une pharmacie n a pas de champ numero d urgence', () => {
    const { el } = monter(of({ success: true, data: { ...FICHE, type: 'PHARMACIE' } }));
    expect(el.querySelector('[data-champ="telephone"]')).not.toBeNull();
    expect(el.querySelector('[data-champ="telephoneUrgence"]')).toBeNull();
  });

  it('le mot de passe est a cote, dans la meme page', () => {
    const { el } = monter();
    expect(el.querySelector('[data-section="mot-de-passe"] app-changer-mot-de-passe')).not.toBeNull();
  });
});
