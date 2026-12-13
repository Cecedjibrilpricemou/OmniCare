// Les heures des equipes d'une pharmacie (2026-12-05).
//
// Ce que ce fichier tient :
//   - l'equipe en cours est dite, a l'heure de Conakry (UTC) ;
//   - qui peut modifier voit les champs et enregistre par SA source ;
//   - sinon, le composant dit que le titulaire fixe les heures, sans aucun
//     champ ; une source sans ecriture (la clinique) ne montre jamais de champ ;
//   - le jour doit commencer avant la nuit : rien ne part sinon.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { EquipesOfficineView } from '@baobaoheath/shared-types';

import { HeuresEquipesComponent, type SourceHeuresEquipes } from './heures-equipes.component';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, p?: Record<string, unknown>): string { return p ? `${cle} ${JSON.stringify(p)}` : cle; }
}

const vue = (o: Partial<EquipesOfficineView> = {}): EquipesOfficineView => ({
  debutJour: 7, debutNuit: 19,
  actuelle: { equipe: 'JOUR', debut: '2026-12-05T07:00:00.000Z', fin: '2026-12-05T19:00:00.000Z' },
  precedente: { equipe: 'NUIT', debut: '2026-12-04T19:00:00.000Z', fin: '2026-12-05T07:00:00.000Z' },
  modifiable: true, ...o,
});

function monter(v: EquipesOfficineView, ecriture = true) {
  const source: SourceHeuresEquipes & { lire: ReturnType<typeof vi.fn>; ecrire?: ReturnType<typeof vi.fn> } = {
    lire: vi.fn(() => of({ success: true, data: v })),
    ...(ecriture ? { ecrire: vi.fn((dto: { debutJour: number; debutNuit: number }) => of({ success: true, data: { ...v, ...dto } })) } : {}),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [HeuresEquipesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const fixture = TestBed.createComponent(HeuresEquipesComponent);
  fixture.componentRef.setInput('source', source);
  fixture.detectChanges();
  return { fixture, source, toastr, el: fixture.nativeElement as HTMLElement };
}

describe('les heures des equipes d une pharmacie', () => {
  it('dit l equipe en cours, a l heure de Conakry', () => {
    const { el } = monter(vue());
    const texte = el.querySelector('[data-role="equipe-en-cours"]')!.textContent!;
    expect(texte).toContain('"debut":7');
    expect(texte).toContain('"fin":19');
    expect(texte).toContain('RELEVE.EQUIPE_JOUR');
  });

  it('qui peut modifier enregistre par sa source', () => {
    const { fixture, source, toastr, el } = monter(vue());
    expect(el.querySelector('[data-role="debut-jour"]')).not.toBeNull();
    const c = fixture.componentInstance;
    c.debutJour.set(6);
    c.debutNuit.set(18);
    c.enregistrer();
    expect(source.ecrire).toHaveBeenCalledWith({ debutJour: 6, debutNuit: 18 });
    expect(toastr.success).toHaveBeenCalledWith('EQUIPES_OFFICINE.ENREGISTREES');
  });

  it('le jour avant la nuit, sinon rien ne part', () => {
    const { fixture, source } = monter(vue());
    const c = fixture.componentInstance;
    c.debutJour.set(20);
    c.debutNuit.set(8);
    c.enregistrer();
    expect(source.ecrire).not.toHaveBeenCalled();
  });

  it('la clinique : les heures de sa pharmacie se lisent, son titulaire les fixe', () => {
    const { el } = monter(vue({ modifiable: false, debutJour: 8, debutNuit: 20 }), false);
    expect(el.querySelector('input')).toBeNull();
    expect(el.querySelector('[data-action="enregistrer-heures"]')).toBeNull();
    const texte = el.querySelector('[data-role="heures-lecture"]')!.textContent!;
    expect(texte).toContain('EQUIPES_OFFICINE.FIXEES_TITULAIRE');
    expect(texte).toContain('"jour":8');
  });

  it('un agent de l officine : fixees par le titulaire', () => {
    const { el } = monter(vue({ modifiable: false }));
    expect(el.querySelector('[data-role="heures-lecture"]')!.textContent).toContain('EQUIPES_OFFICINE.FIXEES_TITULAIRE');
  });
});
