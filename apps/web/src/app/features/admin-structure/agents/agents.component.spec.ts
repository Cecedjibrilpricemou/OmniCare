// « Mes agents » : creer selon le metier, gerer un compte.
//
// Ce que ce fichier tient :
//   - seuls les metiers de la structure sont proposes ;
//   - un dentiste ou un specialiste part comme medecin, avec sa specialite et
//     son numero d'ordre ; un specialiste sans specialite est refuse ici ;
//   - un compte desactive reste dans la liste et se reactive ;
//   - reinitialiser et desactiver se confirment ; le mot de passe temporaire
//     est montre une fois.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { AgentStructureView, ServiceHospitalierView } from '@baobaoheath/shared-types';

import { AgentsComponent } from './agents.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, p?: Record<string, unknown>): string { return p ? `${cle} ${JSON.stringify(p)}` : cle; }
}

const agent = (o: Partial<AgentStructureView> = {}): AgentStructureView => ({
  id: 'a1', telephone: '620000001', email: 'a@x.test', prenom: 'Alpha', nom: 'Bah', role: 'MEDECIN',
  creeLe: '2026-11-01T00:00:00Z', bureau: null, specialite: 'PEDIATRIE', numeroOrdre: 'GN-1', ordreVerifie: false, estActif: true, ...o,
});

function monter(agents: AgentStructureView[], type = 'CHU', confirme = true, services: ServiceHospitalierView[] = []) {
  const api = {
    get: vi.fn((url: string) => of(url.endsWith('ma-structure') ? { data: { type } } : url.endsWith('/services') ? { data: services } : { data: agents })),
    post: vi.fn((url: string, _corps?: unknown) => of(url.endsWith('mot-de-passe')
      ? { success: true, data: { motDePasseTemporaire: 'Abcd-Efgh-Jkmn-Pqrs', emailEnvoye: 'a@x.test' } }
      : { data: { agent: { id: 'n', prenom: 'N', nom: 'N', telephone: '1', role: 'MEDECIN' } } })),
    put: vi.fn((_url: string, _corps?: unknown) => of({ success: true })),
  };
  const open = vi.fn(() => ({ afterClosed: () => of(confirme) }));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AgentsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: ApiService, useValue: api },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  TestBed.overrideProvider(MatDialog, { useValue: { open } });
  const fixture = TestBed.createComponent(AgentsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api, open };
}

describe('mes agents', () => {
  it('ne propose que les metiers de la structure', () => {
    expect(monter([], 'CHU').c.metiers()).not.toContain('ASC');
    expect(monter([], 'CENTRE').c.metiers()).toContain('ASC');
  });

  it('un chirurgien-dentiste part comme medecin de specialite dentaire, avec son numero d ordre', () => {
    const { c, api } = monter([]);
    c.newAgent = { telephone: '620', email: 'd@x.test', prenom: 'D', nom: 'K', metier: 'CHIRURGIEN_DENTISTE', specialite: '', numeroOrdre: ' GN-DENT-7 ', idService: '' };
    c.creerAgent();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/agents', expect.objectContaining({
      role: 'MEDECIN', specialite: 'DENTAIRE', numeroOrdre: 'GN-DENT-7',
    }));
  });

  it('un specialiste sans specialite est refuse avant tout envoi', () => {
    const { c, api } = monter([]);
    c.newAgent = { telephone: '620', email: 'd@x.test', prenom: 'D', nom: 'K', metier: 'MEDECIN_SPECIALISTE', specialite: '', numeroOrdre: '', idService: '' };
    c.creerAgent();
    expect(api.post).not.toHaveBeenCalled();
    expect(c.errorMsg()).toBe('ADMIN_STRUCTURE.AGENTS.ERR_SPECIALITE');
  });

  it('un agent d accueil part sans specialite ni numero d ordre', () => {
    const { c, api } = monter([]);
    c.newAgent = { telephone: '620', email: 'r@x.test', prenom: 'R', nom: 'T', metier: 'AGENT_ACCUEIL', specialite: '', numeroOrdre: 'X', idService: '' };
    c.creerAgent();
    const envoi = api.post.mock.calls[0]![1] as unknown as Record<string, unknown>;
    expect(envoi['role']).toBe('AGENT_ACCUEIL');
    expect(envoi['specialite']).toBeUndefined();
    expect(envoi['numeroOrdre']).toBeUndefined();
  });

  it('affiche le metier et la verification du numero d ordre', () => {
    const { el } = monter([agent()]);
    expect(el.querySelector('.bb-badge--info')?.textContent?.trim()).toBe('SPECIALITE.PEDIATRIE');
    expect(el.querySelector('.bb-agents__ordre')?.textContent?.trim()).toBe('ADMIN_STRUCTURE.AGENTS.ORDRE_A_VERIFIER');
  });

  it('un compte desactive reste visible et se reactive', () => {
    const { el, api } = monter([agent({ estActif: false })]);
    expect(el.querySelector('.bb-agents__item--inactif')).not.toBeNull();
    expect(el.querySelector('.bb-agents__deactivate')).toBeNull();
    el.querySelector<HTMLButtonElement>('.bb-agents__reactiver')!.click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/agents/a1/reactiver', {});
  });

  it('reinitialiser se confirme, puis montre le mot de passe une fois', () => {
    const { el, fixture, api, open, c } = monter([agent()]);
    el.querySelector<HTMLButtonElement>('.bb-agents__reinit')!.click();
    fixture.detectChanges();
    expect(open).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/admin-structure/agents/a1/mot-de-passe', {});
    expect(c.mdpAffiche()?.motDePasse).toBe('Abcd-Efgh-Jkmn-Pqrs');
    expect(el.querySelector('#agent-mdp-title')?.textContent).toContain('ADMIN_STRUCTURE.AGENTS.REINIT_FAIT_TITRE');
  });

  it('desactiver sans confirmer ne fait rien', () => {
    const { el, api } = monter([agent()], 'CHU', false);
    el.querySelector<HTMLButtonElement>('.bb-agents__deactivate')!.click();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('modifier le metier d un medecin envoie specialite et numero', () => {
    const { el, fixture, api, c } = monter([agent()]);
    el.querySelector<HTMLButtonElement>('.bb-agents__modifier')!.click();
    fixture.detectChanges();
    c.profilSaisi = { specialite: 'CARDIOLOGIE', numeroOrdre: '', idService: '' };
    el.querySelector<HTMLButtonElement>('.bb-agents__profil-save')!.click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/agents/a1/profil', { specialite: 'CARDIOLOGIE', numeroOrdre: null });
  });

  it('un medecin se rattache a un service des la creation', () => {
    const { c, api } = monter([], 'CHU', true, [{ id: 'sv-1', nom: 'Pédiatrie', actif: true, nbMedecins: 0 }]);
    expect(c.services().map((s) => s.nom)).toEqual(['Pédiatrie']);
    c.newAgent = { telephone: '620', email: 'p@x.test', prenom: 'P', nom: 'D', metier: 'MEDECIN_SPECIALISTE', specialite: 'PEDIATRIE', numeroOrdre: '', idService: 'sv-1' };
    c.creerAgent();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/agents', expect.objectContaining({ idService: 'sv-1' }));
  });

  it('le service d un medecin s affiche, et se change depuis sa fiche', () => {
    const { el, fixture, api, c } = monter([agent({ service: { id: 'sv-1', nom: 'Pédiatrie' } })], 'CHU', true,
      [{ id: 'sv-1', nom: 'Pédiatrie', actif: true, nbMedecins: 1 }, { id: 'sv-2', nom: 'Urgences', actif: true, nbMedecins: 0 }]);
    expect(el.querySelector('.bb-agents__service')?.textContent).toContain('Pédiatrie');
    el.querySelector<HTMLButtonElement>('.bb-agents__modifier')!.click();
    fixture.detectChanges();
    expect(c.profilSaisi.idService).toBe('sv-1');
    c.profilSaisi = { ...c.profilSaisi, idService: 'sv-2' };
    el.querySelector<HTMLButtonElement>('.bb-agents__profil-save')!.click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/agents/a1/profil', expect.objectContaining({ idService: 'sv-2' }));
  });

  // La sage-femme a un profil de praticien - numero d'ordre, service, bureau -
  // mais pas de specialite : l'API la refuserait.
  it('la sage-femme se modifie sans specialite, et part comme sage-femme a la creation', () => {
    const { el, fixture, api, c } = monter([agent({ role: 'SAGE_FEMME', specialite: null })]);
    expect(el.querySelector('.bb-agents__bureau')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('.bb-agents__modifier')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[name="specialite"]')).toBeNull();
    c.profilSaisi = { ...c.profilSaisi, numeroOrdre: 'SF-7' };
    el.querySelector<HTMLButtonElement>('.bb-agents__profil-save')!.click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/agents/a1/profil', { numeroOrdre: 'SF-7' });

    c.newAgent = { telephone: '620', email: 's@x.test', prenom: 'S', nom: 'F', metier: 'SAGE_FEMME', specialite: '', numeroOrdre: '', idService: '' } as typeof c.newAgent;
    c.creerAgent();
    const corps = api.post.mock.calls[0]![1] as Record<string, unknown>;
    expect(corps['role']).toBe('SAGE_FEMME');
    expect(corps).not.toHaveProperty('specialite');
  });

  it('sans services declares, le profil n envoie pas de service', () => {
    const { el, fixture, api } = monter([agent()]);
    el.querySelector<HTMLButtonElement>('.bb-agents__modifier')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.bb-agents__profil-save')!.click();
    expect(api.put.mock.calls[0]![1]).not.toHaveProperty('idService');
  });
});


// 2026-12-15 : l'equipe d'un agent, jour, nuit ou les deux.
describe('l equipe d un agent', () => {
  it('se choisit a la creation ; sans choix, l agent est des deux equipes', () => {
    const { c, api } = monter([]);
    c.newAgent = { telephone: '620', email: 'c@x.test', prenom: 'C', nom: 'S', metier: 'CAISSIER', specialite: '', numeroOrdre: '', idService: '', equipe: 'NUIT' } as typeof c.newAgent;
    c.creerAgent();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/agents', expect.objectContaining({ equipe: 'NUIT' }));
    c.newAgent = { telephone: '621', email: 'd@x.test', prenom: 'D', nom: 'S', metier: 'CAISSIER', specialite: '', numeroOrdre: '', idService: '' } as typeof c.newAgent;
    c.creerAgent();
    expect(api.post.mock.calls[1]![1]).toEqual(expect.objectContaining({ equipe: null }));
  });

  it('le formulaire propose les deux, jour et nuit', () => {
    const { c, fixture, el } = monter([]);
    c.showForm.set(true);
    fixture.detectChanges();
    expect(el.querySelector('#agent-equipe')).not.toBeNull();
    expect(c.choixEquipes).toEqual(['', 'JOUR', 'NUIT']);
  });

  it('se change dans la liste ; la meme equipe n envoie rien', () => {
    const { el, api } = monter([agent({ id: 'a1', equipe: 'JOUR' })]);
    const choix = el.querySelector<HTMLSelectElement>('[data-role="equipe-a1"]')!;
    expect(choix.value).toBe('JOUR');
    choix.value = 'NUIT';
    choix.dispatchEvent(new Event('change'));
    expect(api.put).toHaveBeenCalledWith('/admin-structure/agents/a1/equipe', { equipe: 'NUIT' });
    choix.value = '';
    choix.dispatchEvent(new Event('change'));
    expect(api.put).toHaveBeenLastCalledWith('/admin-structure/agents/a1/equipe', { equipe: null });
    api.put.mockClear();
    choix.value = 'JOUR';
    choix.dispatchEvent(new Event('change'));
    expect(api.put).not.toHaveBeenCalled();
  });

  it('un compte desactive montre son equipe sans la changer', () => {
    const { el } = monter([agent({ id: 'a1', estActif: false, equipe: 'NUIT' })]);
    expect(el.querySelector('[data-role="equipe-a1"]')).toBeNull();
    expect(el.querySelector('.bb-agents__equipe')?.textContent).toContain('EQUIPES_OFFICINE.CHOIX_NUIT');
  });

  it('le filtre montre une equipe exacte ; « les deux » a part', () => {
    const liste = [agent({ id: 'j', equipe: 'JOUR' }), agent({ id: 'n', equipe: 'NUIT' }), agent({ id: 'd', equipe: null })];
    const { c, el, fixture } = monter(liste);
    const ids = () => c.agentsAffiches().map((a) => a.id);
    expect(ids()).toEqual(['j', 'n', 'd']);
    el.querySelector<HTMLButtonElement>('[data-filtre="NUIT"]')!.click();
    fixture.detectChanges();
    expect(ids()).toEqual(['n']);
    expect(el.querySelectorAll('.bb-agents__item').length).toBe(1);
    el.querySelector<HTMLButtonElement>('[data-filtre="DEUX"]')!.click();
    expect(ids()).toEqual(['d']);
    el.querySelector<HTMLButtonElement>('[data-filtre="TOUTES"]')!.click();
    expect(ids()).toEqual(['j', 'n', 'd']);
  });

  it('l export porte l equipe', () => {
    const { c } = monter([]);
    const col = c.colonnes.find((x) => x.titre === 'EXPORT.COL.EQUIPE')!;
    expect(col.valeur(agent({ equipe: 'JOUR' }))).toBe('EQUIPES_OFFICINE.CHOIX_JOUR');
    expect(col.valeur(agent({ equipe: null }))).toBe('EQUIPES_OFFICINE.LES_DEUX');
  });
});

// 2026-12-28 : telephone perdu d'un agent ; le directeur reinitialise son application.
describe('mes agents : application d authentification', () => {
  it('le bouton n existe que pour un agent qui a l application', () => {
    const { el } = monter([agent(), agent({ id: 'a2', codeApplicationActif: true })]);
    expect(el.querySelectorAll('.bb-agents__reinit-code')).toHaveLength(1);
  });

  it('rien ne part sans un motif de 10 caracteres ; ensuite, le motif et l agent vise', () => {
    const { c, api } = monter([agent({ codeApplicationActif: true })]);
    c.ouvrirReinitialisationCode(c.agents()[0]);
    c.motifCode.set('perdu');
    c.confirmerReinitialisationCode();
    expect(api.post).not.toHaveBeenCalled();
    c.motifCode.set('  Téléphone volé hier  ');
    c.confirmerReinitialisationCode();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/agents/a1/code-application/reinitialiser', { motif: 'Téléphone volé hier' });
    expect(c.aReinitialiserCode()).toBeNull();
  });
});
