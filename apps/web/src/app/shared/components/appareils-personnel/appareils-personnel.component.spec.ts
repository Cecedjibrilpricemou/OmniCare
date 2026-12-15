// Les appareils connectes du personnel (lot C des parametres, 2026-12-15).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { AppareilsMembreView } from '@baobaoheath/shared-types';

import { AppareilsPersonnelComponent } from './appareils-personnel.component';
import { AppareilsPersonnelService } from '../../services/appareils-personnel.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const session = (id: string) => ({
  id, navigateur: 'Chrome', systeme: 'Android', ipAdresse: '41.223.0.1',
  ouverteLe: '2026-12-15T08:00:00Z', derniereActivite: '2026-12-15T09:00:00Z', courante: false,
});

const MEMBRES: AppareilsMembreView[] = [
  { utilisateur: { id: 'u-1', prenom: 'Fanta', nom: 'Camara', role: 'AGENT_ACCUEIL' }, soi: false, sessions: [session('s-1'), session('s-2')] },
  { utilisateur: { id: 'dir-1', prenom: 'Awa', nom: 'Bah', role: 'ADMIN_STRUCTURE' }, soi: true, sessions: [{ ...session('s-dir'), courante: true }] },
];

function monter(confirme = true) {
  const service = {
    lire: vi.fn(() => of({ success: true, data: structuredClone(MEMBRES) })),
    fermerSession: vi.fn(() => of({ success: true, data: null })),
    deconnecter: vi.fn(() => of({ success: true, data: { fermees: 2 } })),
  };
  const dialog = { open: vi.fn(() => ({ afterClosed: () => of(confirme) })) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AppareilsPersonnelComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AppareilsPersonnelService, useValue: service },
      { provide: MatDialog, useValue: dialog },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(AppareilsPersonnelComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, dialog };
}

describe('les appareils du personnel', () => {
  it('un bloc par membre ; aucun bouton sur la ligne du responsable lui-meme', () => {
    const { el } = monter();
    const fanta = el.querySelector('[data-membre="u-1"]')!;
    expect(fanta.querySelectorAll('[data-action="fermer-session"]').length).toBe(2);
    expect(fanta.querySelector('[data-action="deconnecter-partout"]')).not.toBeNull();
    expect(fanta.textContent).toContain('ROLE.AGENT_ACCUEIL');
    const soi = el.querySelector('[data-membre="dir-1"]')!;
    expect(soi.querySelector('button')).toBeNull();
    expect(soi.querySelector('[data-role="soi"]')).not.toBeNull();
  });

  it('fermer une session : elle quitte la liste', () => {
    const { c, el, fixture, service } = monter();
    (el.querySelector('[data-membre="u-1"] [data-action="fermer-session"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(service.fermerSession).toHaveBeenCalledWith('s-1');
    expect(c.membres()[0]!.sessions.map((s) => s.id)).toEqual(['s-2']);
    expect(c.succes()).toBe('PARAMETRES.APPAREILS.SESSION_FERMEE');
  });

  it('deconnecter partout : apres confirmation seulement, et le membre quitte la liste', () => {
    let { c, service, dialog } = monter(false);
    c.deconnecterPartout(c.membres()[0]!);
    expect(dialog.open).toHaveBeenCalled();
    expect(service.deconnecter).not.toHaveBeenCalled();

    ({ c, service } = monter(true));
    c.deconnecterPartout(c.membres()[0]!);
    expect(service.deconnecter).toHaveBeenCalledWith('u-1');
    expect(c.membres().map((m) => m.utilisateur.id)).toEqual(['dir-1']);
  });

  it('jamais sur soi-meme, meme appele directement', () => {
    const { c, service, dialog } = monter();
    const soi = c.membres()[1]!;
    c.fermerSession(soi, soi.sessions[0]!);
    c.deconnecterPartout(soi);
    expect(service.fermerSession).not.toHaveBeenCalled();
    expect(dialog.open).not.toHaveBeenCalled();
  });
});
