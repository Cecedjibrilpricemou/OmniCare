// Le journal des connexions : l'officine, et depuis le lot B l'etablissement.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { ConnexionsComponent, SOURCE_CONNEXIONS } from './connexions.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const JOURNAL = {
  items: [{ id: 'e-1', type: 'ECHEC_AUTHENTIFICATION', ipAdresse: '10.0.0.1', userAgent: 'Firefox', creeLe: '2026-12-15T08:00:00.000Z',
    utilisateur: { id: 'u-1', prenom: 'Aissatou', nom: 'Bah', email: null } }],
  total: 1, page: 1, limit: 25, totalPages: 1,
};

function monter(source?: { url: string; sousTitreKey: string }) {
  const api = { get: vi.fn(() => of({ success: true, data: JOURNAL })) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ConnexionsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: I18nService, useClass: I18nMaquette },
      ...(source ? [{ provide: SOURCE_CONNEXIONS, useValue: source }] : []),
    ],
  });
  const fixture = TestBed.createComponent(ConnexionsComponent);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, api };
}

describe('le journal des connexions', () => {
  it('par defaut, celui de l officine', () => {
    const { api, el } = monter();
    expect(api.get).toHaveBeenCalledWith('/pharmacien/connexions', { page: '1', limit: '25' });
    expect(el.querySelector('.bb-page-head__sub')?.textContent).toContain('PHARMACIEN.CONNEXIONS.SUB');
  });

  it('pour le responsable d un etablissement, celui de son etablissement', () => {
    const { api, el } = monter({ url: '/admin-structure/connexions', sousTitreKey: 'PARAMETRES.CONNEXIONS_SOUS_TITRE' });
    expect(api.get).toHaveBeenCalledWith('/admin-structure/connexions', { page: '1', limit: '25' });
    expect(el.querySelector('.bb-page-head__sub')?.textContent).toContain('PARAMETRES.CONNEXIONS_SOUS_TITRE');
    expect(el.textContent).toContain('Aissatou Bah');
    expect(el.querySelector('.bb-connexions__event--failure')).not.toBeNull();
  });
});
