// Le formulaire de contact de la page d'accueil.
//
// Ce que ce fichier tient :
//   - le message part a la plateforme, plus au client de messagerie ;
//   - le bouton attend un nom, un e-mail valide et dix caracteres ;
//   - le champ piege part avec le message s'il est rempli (l'API l'ecarte) ;
//   - succes : le formulaire se vide et le dit ; echec : le message du serveur.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ContactComponent } from './contact.component';
import { ApiService } from '../../../../core/services/api.service';
import { I18nService } from '../../../../shared/services/i18n.service';
import { PlateformeService } from '../../../../shared/services/plateforme.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const plateforme = {
  nom: signal('OmniCare'), adresseComplete: signal(''), emailContact: signal(''), telephone: signal(''),
  recaptchaCleSite: signal<string | null>(null),
};

function monter() {
  const api = { post: vi.fn(() => of({ success: true })) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ContactComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: PlateformeService, useValue: plateforme },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ContactComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

const REMPLI = { nom: 'Mamadou Diallo', email: 'm.diallo@exemple.gn', sujet: 'Intégration', message: 'Nous voulons rejoindre la plateforme.', site: '' };

describe('le formulaire de contact', () => {
  it("envoie le message a la plateforme, meme sans adresse de contact configuree", () => {
    const { c, api } = monter();
    c.formulaire = { ...REMPLI };
    c.envoyer();
    expect(api.post).toHaveBeenCalledWith('/contact', {
      nom: 'Mamadou Diallo', email: 'm.diallo@exemple.gn', sujet: 'Intégration', message: 'Nous voulons rejoindre la plateforme.',
    }, undefined);
  });

  it('case « Je ne suis pas un robot » en service : attend le jeton, puis l envoie en en-tete, une seule fois', () => {
    plateforme.recaptchaCleSite.set('cle-de-site-de-test');
    try {
      const { c, api } = monter();
      c.formulaire = { ...REMPLI };
      expect(c.peutEnvoyer).toBe(false);
      c.jetonRecaptcha.set('jeton-de-google');
      expect(c.peutEnvoyer).toBe(true);
      c.envoyer();
      expect(api.post).toHaveBeenCalledWith('/contact', expect.any(Object), { 'X-Recaptcha': 'jeton-de-google' });
      expect(c.jetonRecaptcha()).toBeNull();
    } finally {
      plateforme.recaptchaCleSite.set(null);
    }
  });

  it('attend un nom, un e-mail valide et dix caracteres de message', () => {
    const { c, api } = monter();
    c.formulaire = { ...REMPLI, email: 'pas-un-email' };
    expect(c.peutEnvoyer).toBe(false);
    c.formulaire = { ...REMPLI, message: 'Court' };
    expect(c.peutEnvoyer).toBe(false);
    c.formulaire = { ...REMPLI, nom: ' ' };
    expect(c.peutEnvoyer).toBe(false);
    c.envoyer();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("le champ piege rempli part avec le message : c'est l'API qui l'ecarte, sans le dire", () => {
    const { c, api } = monter();
    c.formulaire = { ...REMPLI, site: 'http://spam.example' };
    c.envoyer();
    expect(api.post).toHaveBeenCalledWith('/contact', expect.objectContaining({ site: 'http://spam.example' }), undefined);
  });

  it('apres envoi, le formulaire se vide et le confirme', async () => {
    const { c, el, fixture } = monter();
    c.formulaire = { ...REMPLI };
    c.envoyer();
    await fixture.whenStable();
    expect(c.formulaire.message).toBe('');
    expect(el.querySelector('.contact-retour--ok')!.textContent).toContain('LANDING.CONTACT_SENT');
  });

  it("un refus montre le message du serveur (trop d'envois)", async () => {
    const { c, el, fixture, api } = monter();
    api.post.mockReturnValue(throwError(() => ({ error: { error: 'Trop de messages envoyés depuis cette connexion.' } })) as never);
    c.formulaire = { ...REMPLI };
    c.envoyer();
    await fixture.whenStable();
    expect(el.querySelector('.contact-retour--erreur')!.textContent).toContain('Trop de messages');
    expect(c.formulaire.message).not.toBe('');
  });

  it('le champ piege est hors du parcours au clavier et cache aux lecteurs d ecran', () => {
    const { el } = monter();
    const piege = el.querySelector('#contact-site') as HTMLInputElement;
    expect(piege.tabIndex).toBe(-1);
    expect(piege.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});
