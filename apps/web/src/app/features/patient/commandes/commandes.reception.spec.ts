// La reception d'une livraison par le bon de remise (EF-10-06, 2026-11-30),
// et le retrait obligatoire d'un produit delivre uniquement sur ordonnance.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CommandeView, ConfirmerReceptionDto } from '@baobaoheath/shared-types';

import { PatientCommandesComponent } from './commandes.component';
import { PatientService } from '../../../core/services/patient.service';
import { CourseService } from '../../../core/services/course.service';

function commande(etat: Partial<CommandeView> = {}): CommandeView {
  return {
    id: 'cmd-1', statut: 'RETIREE', creeLe: '2026-11-30T08:00:00.000Z', numeroOrdonnance: 'OR-2026-000001',
    pharmacie: { id: 'off-1', nom: 'Pharmacie Kipé' }, lignes: [], reponses: [], modeRemise: 'LIVRAISON',
    idCourse: 'co-1', statutCourse: 'EN_COURS', bonDeRemiseEmis: true,
    ...etat,
  } as unknown as CommandeView;
}

function monter(commandes: CommandeView[]) {
  const envoyes: ConfirmerReceptionDto[] = [];
  const declares: string[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PatientCommandesComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: PatientService, useValue: { mesCommandes: () => of({ success: true, data: commandes }), alternativesCommande: () => of({ success: true, data: { produits: [], completes: [], paires: [] } }) } },
      {
        provide: CourseService,
        useValue: {
          offresCommande: () => of({ success: true, data: [] }),
          confirmerReception: (dto: ConfirmerReceptionDto) => { envoyes.push(dto); return of({ success: true, data: { idCourse: 'co-1', statut: 'LIVREE', numeroCommande: 'CM-1' } }); },
          declarerRecu: (id: string) => { declares.push(id); return of({ success: true, data: {} }); },
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(PatientCommandesComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, envoyes, declares, rendre };
}

describe('patient : recevoir sa livraison par le bon de remise', () => {
  it('le code a six chiffres, espaces compris, part avec la course', () => {
    const { c, envoyes } = monter([commande()]);
    c.demanderConfirmationReception(commande());
    c.codeBon.set('123');
    expect(c.peutConfirmerParBon()).toBe(false);
    c.codeBon.set('123 456');
    c.confirmerParBon();
    expect(envoyes).toEqual([{ idCourse: 'co-1', code: '123456', resultat: 'TOUT_RECU' }]);
  });

  it('un QR scanne part tel quel, et un probleme se decrit', () => {
    const { c, envoyes } = monter([commande()]);
    c.demanderConfirmationReception(commande());
    c.bonScanne('https://omnicare.exemple.test/patient/reception?j=JETON');
    c.problemeReception.set(true);
    expect(c.peutConfirmerParBon()).toBe(false);
    c.detailProbleme.set('Une boite abimee');
    c.confirmerParBon();
    expect(envoyes).toEqual([{ jeton: 'https://omnicare.exemple.test/patient/reception?j=JETON', resultat: 'PROBLEME', detail: 'Une boite abimee' }]);
  });

  it('la fenetre demande le bon quand il a ete imprime, et pas la simple declaration', () => {
    const { c, rendre } = monter([commande()]);
    c.demanderConfirmationReception(commande());
    const el = rendre();
    expect(el.querySelector('[data-action="scanner-bon"]')).not.toBeNull();
    expect(el.querySelector('#code-bon')).not.toBeNull();
  });
});

describe('patient : un produit sous ordonnance se retire a la pharmacie', () => {
  it('la livraison est grisee, et l ecran dit pourquoi', () => {
    const { rendre } = monter([commande({
      statut: 'PRISE_EN_CHARGE', modeRemise: null, idCourse: null, statutCourse: null, bonDeRemiseEmis: false,
      retraitObligatoire: ['Tramadol 50 mg'],
    })]);
    const el = rendre();
    expect(el.querySelector<HTMLButtonElement>('[data-mode="LIVRAISON"]')!.disabled).toBe(true);
    expect(el.querySelector('[data-role="retrait-obligatoire"]')!.textContent).toContain('Tramadol 50 mg');
  });
});
