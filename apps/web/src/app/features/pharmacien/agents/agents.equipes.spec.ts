// L'equipe d'un agent d'officine (2026-12-05) : jour, nuit, ou les deux.
// « Les deux » part comme null : l'agent n'est rattache a aucune equipe.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { AgentsComponent } from './agents.component';
import { ApiService } from '../../../core/services/api.service';
import { PharmacienService } from '../../../core/services/pharmacien.service';

const AGENT = (equipe: 'JOUR' | 'NUIT' | null) => ({
  id: 'a1', telephone: '620000111', email: null, prenom: 'Awa', nom: 'Bah', estActif: true,
  pharmacienProfile: { roleOfficine: 'CAISSIER', roleOfficineTemporaire: null, roleOfficineExpireLe: null, equipe },
});

function monter(equipe: 'JOUR' | 'NUIT' | null) {
  TestBed.resetTestingModule();
  const definirEquipeAgent = vi.fn(() => of({ success: true }));
  TestBed.configureTestingModule({
    imports: [AgentsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: { get: () => of({ success: true, data: [AGENT(equipe)] }) } },
      { provide: PharmacienService, useValue: { definirEquipeAgent } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  TestBed.overrideComponent(AgentsComponent, { set: { template: '' } });
  const c = TestBed.createComponent(AgentsComponent).componentInstance;
  c.ngOnInit();
  return { c, definirEquipeAgent };
}

describe('l equipe d un agent d officine', () => {
  it('reprend l equipe enregistree ; sans equipe, c est « les deux »', () => {
    expect(monter('NUIT').c.equipes['a1']).toBe('NUIT');
    expect(monter(null).c.equipes['a1']).toBe('');
  });

  it('enregistre le choix ; « les deux » part comme null', () => {
    const { c, definirEquipeAgent } = monter(null);
    c.equipes['a1'] = 'JOUR';
    c.changerEquipe(AGENT(null) as never);
    expect(definirEquipeAgent).toHaveBeenLastCalledWith('a1', 'JOUR');
    c.equipes['a1'] = '';
    c.changerEquipe(AGENT(null) as never);
    expect(definirEquipeAgent).toHaveBeenLastCalledWith('a1', null);
  });
});
