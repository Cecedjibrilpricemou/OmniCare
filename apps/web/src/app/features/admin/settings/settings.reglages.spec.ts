// R10 a R14 : des reglages qui ne peuvent plus se contredire, vus de l'ecran.
// Ce qui compte : le dernier moyen de paiement ne se coupe pas ; une validite
// reglementee plus longue que l'ordinaire n'est pas envoyee ; la devise se
// verrouille des qu'un montant existe ; le pays de l'identite est celui de
// l'installation ; et la longueur du numero part avec le pays.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { ParametresSystemeView, UpdateParametresSystemeDto } from '@baobaoheath/shared-types';

import { SettingsComponent } from './settings.component';
import { AdminService } from '../../../core/services/admin.service';
import { PlateformeService } from '../../../shared/services/plateforme.service';
import { PaiementsDemoService } from '../../../shared/services/paiements-demo.service';

const PARAMS = {
  identite: { nom: 'KÈNÈYA', pays: 'Guinée', devise: 'GNF', slogan: '' },
  facturation: { paiementOrangeMoney: true, paiementMomo: false, modeDemo: false },
  securite: {}, alertes: {}, sync: {},
  prescription: { dureeValiditeJours: 90, dureeValiditeReglementeJours: 28, longueurCodeVerification: 6, renouvellementsMax: 6, signatureObligatoire: false },
  pharmacie: { categoriesExigeantOrdonnance: [] },
  zones: {
    delaiElargissementCommandeMinutes: 10, delaiElargissementCourseMinutes: 10,
    delaiFinalCommandeMinutes: 60, delaiFinalCourseMinutes: 90,
  },
  pays: {
    code: 'GN', nom: 'Guinée', indicatifTelephone: '+224', longueurNumero: 9,
    niveaux: [
      { code: 'region', libelles: { fr: 'Région' } },
      { code: 'prefecture', libelles: { fr: 'Préfecture' } },
      { code: 'commune', libelles: { fr: 'Commune' } },
    ],
    niveauBase: 'commune', niveauElargissement: 'prefecture',
  },
  modifieLe: null, idModifiePar: null, decoupageFige: false, deviseFigee: false,
} as unknown as ParametresSystemeView;

function monter(deviseFigee = false) {
  const envois: UpdateParametresSystemeDto[] = [];
  const erreurs: string[] = [];
  const vue = () => ({ ...structuredClone(PARAMS), deviseFigee });
  const admin = {
    getParametres: () => of({ success: true, data: vue() }),
    getSecuriteConnexion: () => of({ success: true, data: null }),
    updateParametres: (dto: UpdateParametresSystemeDto) => { envois.push(dto); return of({ success: true, data: vue() }); },
  };
  TestBed.configureTestingModule({
    imports: [SettingsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: AdminService, useValue: admin },
      { provide: PlateformeService, useValue: { appliquer() {} } },
      { provide: ToastrService, useValue: { success() {}, error(m: string) { erreurs.push(m); } } },
    ],
  });
  const fixture = TestBed.createComponent(SettingsComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = () => { fixture.detectChanges(); return el; };
  return { c: fixture.componentInstance, el, rendre, envois, erreurs };
}

describe('parametres : reglages coherents (R10-R14)', () => {
  beforeEach(() => TestBed.resetTestingModule());

  // 2026-12-26 : les especes ne se reglent plus ici (chaque structure decide) ;
  // l'admin coupe seulement une passerelle en ligne en panne.
  it('les deux passerelles en ligne se coupent librement', () => {
    const { c, erreurs } = monter();
    c.basculerPaiement('paiementOrangeMoney', false);
    c.basculerPaiement('paiementMomo', false);
    expect(c.facturation).toEqual({ paiementOrangeMoney: false, paiementMomo: false, modeDemo: false });
    expect(erreurs).toHaveLength(0);
  });

  it('l ecran renvoie les especes et la marge aux structures, et n envoie que les passerelles', () => {
    const { c, el, rendre, envois } = monter();
    c.setTab('facturation');
    rendre();

    expect(el.querySelector('#paiement-structures')).not.toBeNull();
    expect(el.querySelector('#paiement-dernier')).toBeNull();
    c.enregistrer('facturation');
    expect(envois[0]!.facturation).toEqual({ paiementOrangeMoney: true, paiementMomo: false, modeDemo: false });
  });

  // Les paiements en mode demo (2026-12-30) : un interrupteur, eteint par defaut.
  it('l interrupteur des paiements demo part avec la facturation, et le bandeau le suit', () => {
    const { c, el, rendre, envois } = monter();
    c.setTab('facturation');
    rendre();
    const interrupteur = el.querySelector('[data-test="paiements-demo"]');
    expect(interrupteur).not.toBeNull();
    expect(interrupteur!.getAttribute('aria-describedby')).toBe('setting-demo-sub');
    expect(TestBed.inject(PaiementsDemoService).actif()).toBe(false);

    c.facturation.modeDemo = true;
    c.enregistrer('facturation');
    expect(envois[0]!.facturation).toMatchObject({ modeDemo: true });
  });

  // R10 : le produit le plus controle ne doit pas rester valable le plus longtemps.
  it('une validite reglementee plus longue que l ordinaire n est pas envoyee, et l ecran le dit', () => {
    const { c, el, rendre, envois, erreurs } = monter();
    c.setTab('prescription');
    c.prescription.dureeValiditeJours = 7;
    rendre();

    expect(c.validiteIncoherente()).toBe(true);
    expect(el.querySelector('#presc-reg-incoherent')).not.toBeNull();

    c.enregistrer('prescription');
    expect(envois).toHaveLength(0);
    expect(erreurs).toHaveLength(1);
  });

  it('une validite reglementee egale ou plus courte part normalement', () => {
    const { c, el, rendre, envois } = monter();
    c.setTab('prescription');
    c.prescription.dureeValiditeReglementeJours = 90;
    rendre();

    expect(c.validiteIncoherente()).toBe(false);
    expect(el.querySelector('#presc-reg-incoherent')).toBeNull();
    c.enregistrer('prescription');
    expect(envois).toHaveLength(1);
  });

  // R12 : les montants enregistres n'ont pas de devise propre.
  it('devise figee : le champ est en lecture seule et l ecran l explique', () => {
    const { el, rendre } = monter(true);
    rendre();

    expect(el.querySelector<HTMLInputElement>('#id-devise')!.readOnly).toBe(true);
    expect(el.querySelector('#id-devise-figee')).not.toBeNull();
  });

  it('installation sans montant : la devise se modifie', () => {
    const { el, rendre } = monter(false);
    rendre();

    expect(el.querySelector<HTMLInputElement>('#id-devise')!.readOnly).toBe(false);
    expect(el.querySelector('#id-devise-figee')).toBeNull();
  });

  // R13 : un seul nom de pays, celui de l'installation.
  it('le pays de l identite montre celui de l installation, sans se saisir', () => {
    const { el, rendre } = monter();
    rendre();

    const champ = el.querySelector<HTMLInputElement>('#id-pays')!;
    expect(champ.value).toBe('Guinée');
    expect(champ.disabled).toBe(true);
    expect(el.querySelector('#id-pays-hint')).not.toBeNull();
  });

  // R14 : la longueur du numero national fait partie du pays.
  it('la longueur du numero part avec le pays, en nombre', () => {
    const { c, envois } = monter();
    c.pays.longueurNumero = '10' as unknown as number;

    c.enregistrer('pays');

    expect(envois[0]!.pays!.longueurNumero).toBe(10);
  });
});
