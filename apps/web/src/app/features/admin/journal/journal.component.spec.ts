// S7c : la page Journal du super admin — qui, quoi, quand, d'ou.
//
// Ce fichier tient ce que la page promet : l'appareil et l'adresse de chaque
// ligne, le detail d'une ligne au clic, l'auteur choisi par son nom, et deux
// onglets de plus — les connexions et les alertes envoyees.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type {
  AlerteSurveillanceView,
  CompteView,
  ConnexionPlateformeView,
  LigneJournalView,
} from '@baobaoheath/shared-types';

import { JournalComponent } from './journal.component';
import { ChoixPersonneComponent, DELAI_RECHERCHE_MS } from './choix-personne.component';
import { appareilLisible } from './journal-connexions.component';
import { AdminService } from '../../../core/services/admin.service';
import { AuthService } from '../../../core/services/auth.service';
import fr from '../../../shared/i18n/fr.json';
import en from '../../../shared/i18n/en.json';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const LIGNE: LigneJournalView = {
  id: 'j1',
  creeLe: '2026-12-13T10:00:00.000Z',
  action: 'GET /:id',
  ressource: 'patients',
  idRessource: 'p1',
  libelle: 'ADMIN.JOURNAL.ACTION_LABEL.READ',
  libelleObjet: 'ADMIN.JOURNAL.ACTION_OBJECT.RECORD',
  statutHttp: 200,
  ipAdresse: '41.223.50.7',
  userAgent: UA,
  navigateur: 'Chrome',
  systeme: 'Windows',
  idUtilisateur: 'u1',
  acteur: { prenom: 'David', nom: 'Camara', role: 'MEDECIN' },
  idPatientConcerne: 'p1',
  patientConcerne: 'Maomou Conde',
};

const CONNEXIONS: ConnexionPlateformeView[] = [
  {
    id: 'c1', type: 'CONNEXION_REUSSIE', creeLe: '2026-12-13T09:00:00.000Z',
    ipAdresse: '41.223.50.7', userAgent: UA, navigateur: 'Chrome', systeme: 'Windows',
    utilisateur: { id: 'u1', prenom: 'David', nom: 'Camara', role: 'MEDECIN' },
  },
  {
    id: 'c2', type: 'ECHEC_AUTHENTIFICATION', creeLe: '2026-12-13T08:00:00.000Z',
    ipAdresse: '102.164.1.9', userAgent: null, navigateur: null, systeme: null,
    utilisateur: null,
  },
];

const ALERTES: AlerteSurveillanceView[] = [
  {
    id: 'a1', type: 'CONNEXIONS_ECHOUEES', etat: 'ALERTE', mesure: 42, seuil: 30,
    details: ['42 connexions echouees en 15 minutes (seuil : 30).'], nombreDestinataires: 0,
    creeLe: '2026-12-13T10:05:00.000Z',
  },
];

const COMPTE = { id: 'u9', prenom: 'Aissatou', nom: 'Barry', email: 'a.barry@exemple.gn', role: 'ADMIN_STRUCTURE' } as CompteView;

const page = <T>(lignes: T[]) => ({
  success: true,
  data: { lignes, meta: { total: lignes.length, page: 1, limit: 50, totalPages: 1 }, maxExport: 10000 },
});

function monter(role = 'SUPER_ADMIN') {
  const admin = {
    rechercherJournal: vi.fn(() => of(page([LIGNE]))),
    anomalies: vi.fn(() => of({ success: true, data: { anomalies: [], seuils: null, depuis: '' } })),
    rechercherConnexions: vi.fn(() => of(page(CONNEXIONS))),
    listerAlertesSurveillance: vi.fn(() => of(page(ALERTES))),
    rechercherComptes: vi.fn(() => of({ success: true, data: { comptes: [COMPTE], total: 1, page: 1, limit: 8 } })),
    envoyerAlerteEssai: vi.fn(),
    exporterJournal: vi.fn(),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [JournalComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: admin },
      { provide: AuthService, useValue: { userRole: signal(role), currentUser: signal({ id: 'moi', role }) } },
    ],
  });
  const fixture = TestBed.createComponent(JournalComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, fixture, rendre, admin };
}

const onglet = (el: HTMLElement, o: string) =>
  el.querySelector<HTMLButtonElement>(`[data-onglet="${o}"]`)!;

describe('S7c : le journal dit d ou vient chaque action', () => {
  it('montre l adresse IP et l appareil dans le tableau', () => {
    const { rendre } = monter();
    const ligne = rendre().querySelector('[data-role="ligne-journal"]')!;
    expect(ligne.textContent).toContain('41.223.50.7');
    expect(ligne.textContent).toContain('Chrome · Windows');
  });

  it('dit « appareil inconnu » quand l en-tete manque', () => {
    expect(appareilLisible({ navigateur: null, systeme: null })).toBeNull();
    expect(appareilLisible({ navigateur: null, systeme: 'Android' })).toBe('Android');
  });

  it('ouvre le detail d une ligne au clic, puis le referme', () => {
    const { rendre } = monter();
    let el = rendre();
    expect(el.querySelector('[data-role="detail-journal"]')).toBeNull();

    el.querySelector<HTMLElement>('[data-role="ligne-journal"]')!.click();
    el = rendre();
    const detail = el.querySelector('[data-role="detail-journal"]')!;
    expect(detail.textContent).toContain(UA);
    expect(detail.textContent).toContain('GET /:id · patients · p1');
    expect(detail.textContent).toContain('u1');
    expect(el.querySelector('[data-role="ligne-journal"]')!.getAttribute('aria-expanded')).toBe('true');

    el.querySelector<HTMLElement>('[data-role="ligne-journal"]')!.click();
    expect(rendre().querySelector('[data-role="detail-journal"]')).toBeNull();
  });

  it('ouvre aussi le detail au clavier', () => {
    const { rendre } = monter();
    const ligne = rendre().querySelector<HTMLElement>('[data-role="ligne-journal"]')!;
    ligne.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(rendre().querySelector('[data-role="detail-journal"]')).not.toBeNull();
  });

  it('« voir ses connexions » ouvre l onglet Connexions filtre sur la personne', () => {
    const { rendre, admin } = monter();
    rendre().querySelector<HTMLElement>('[data-role="ligne-journal"]')!.click();
    rendre().querySelector<HTMLButtonElement>('[data-action="voir-connexions"]')!.click();
    const el = rendre();
    expect(onglet(el, 'CONNEXIONS').getAttribute('aria-selected')).toBe('true');
    expect(admin.rechercherConnexions).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u1' }));
    expect(el.querySelector('[data-role="personne-choisie"]')!.textContent).toContain('David Camara');
  });
});

describe('S7c : l auteur se choisit par son nom', () => {
  afterEach(() => vi.useRealTimers());

  it('cherche apres deux lettres, puis filtre le journal sur la personne choisie', () => {
    vi.useFakeTimers();
    const { c, fixture, rendre, admin } = monter();
    const choix = fixture.debugElement.query((d) => d.componentInstance instanceof ChoixPersonneComponent)
      .componentInstance as ChoixPersonneComponent;

    choix.saisir('a');
    vi.advanceTimersByTime(DELAI_RECHERCHE_MS);
    expect(admin.rechercherComptes).not.toHaveBeenCalled();

    choix.saisir('barry');
    vi.advanceTimersByTime(DELAI_RECHERCHE_MS);
    expect(admin.rechercherComptes).toHaveBeenCalledWith({ q: 'barry', limit: 8 });

    rendre().querySelector<HTMLButtonElement>('[data-action="choisir-personne"]')!.click();
    rendre();
    expect(c.idUtilisateur()).toBe('u9');
    expect(c.nomUtilisateur()).toBe('Aissatou Barry');

    c.rechercher();
    expect(admin.rechercherJournal).toHaveBeenLastCalledWith(expect.objectContaining({ idUtilisateur: 'u9' }));
  });

  it('retirer la personne vide le critere', () => {
    const { c, rendre } = monter();
    c.idUtilisateur.set('u9');
    c.nomUtilisateur.set('Aissatou Barry');
    rendre().querySelector<HTMLButtonElement>('[data-action="retirer-personne"]')!.click();
    rendre();
    expect(c.idUtilisateur()).toBe('');
    expect(c.nomUtilisateur()).toBe('');
  });

  it('enqueter sur une anomalie nomme la personne au lieu de son identifiant', () => {
    // jsdom ne fait pas defiler la page.
    Element.prototype.scrollIntoView ??= vi.fn();
    const { c, rendre } = monter();
    c.enqueterSur({ type: 'REFUS_REPETES', idUtilisateur: 'u5', acteur: 'Mariama Sow' } as Parameters<typeof c.enqueterSur>[0]);
    expect(rendre().querySelector('[data-role="personne-choisie"]')!.textContent).toContain('Mariama Sow');
  });
});

describe('S7c : l onglet Connexions', () => {
  it('charge les connexions a l ouverture de l onglet seulement', () => {
    const { rendre, admin } = monter();
    expect(admin.rechercherConnexions).not.toHaveBeenCalled();
    onglet(rendre(), 'CONNEXIONS').click();
    rendre();
    expect(admin.rechercherConnexions).toHaveBeenCalledTimes(1);
  });

  it('dit « identifiant inconnu » sans rien montrer de ce qui a ete tape', () => {
    const { rendre } = monter();
    onglet(rendre(), 'CONNEXIONS').click();
    const el = rendre();
    const lignes = el.querySelectorAll('[data-role="ligne-connexion"]');
    expect(lignes).toHaveLength(2);
    expect(lignes[1]!.querySelector('[data-role="identifiant-inconnu"]')).not.toBeNull();
    expect(lignes[1]!.classList).toContain('journal-table__row--refus');
    expect(lignes[0]!.textContent).toContain('David Camara');
  });

  it('demande les echecs seulement quand la case est cochee', () => {
    const { fixture, rendre, admin } = monter();
    onglet(rendre(), 'CONNEXIONS').click();
    rendre();
    const connexions = fixture.debugElement.query((d) => d.name === 'app-journal-connexions')
      .componentInstance as { echecsSeulement: { set(v: boolean): void }; rechercher(): void };
    connexions.echecsSeulement.set(true);
    connexions.rechercher();
    expect(admin.rechercherConnexions).toHaveBeenLastCalledWith(expect.objectContaining({ echecsSeulement: true }));
  });
});

describe('S7c : l onglet Alertes', () => {
  it('montre les alertes envoyees, et signale celle qui n a prevenu personne', () => {
    const { rendre, admin } = monter();
    onglet(rendre(), 'ALERTES').click();
    const el = rendre();
    expect(admin.listerAlertesSurveillance).toHaveBeenCalledTimes(1);
    const ligne = el.querySelector('[data-role="ligne-alerte"]')!;
    expect(ligne.textContent).toContain('Connexions échouées');
    expect(ligne.textContent).toContain('42');
    expect(ligne.querySelector('[data-role="sans-destinataire"]')).not.toBeNull();
  });

  it('ouvre le message de l alerte au clic', () => {
    const { rendre } = monter();
    onglet(rendre(), 'ALERTES').click();
    rendre().querySelector<HTMLElement>('[data-role="ligne-alerte"]')!.click();
    expect(rendre().querySelector('[data-role="detail-alerte"]')!.textContent).toContain('42 connexions echouees');
  });

  it('revenir au journal garde la recherche en cours', () => {
    const { c, rendre, admin } = monter();
    c.ressource.set('patients');
    onglet(rendre(), 'ALERTES').click();
    rendre();
    onglet(rendre(), 'JOURNAL').click();
    rendre();
    expect(c.ressource()).toBe('patients');
    expect(admin.rechercherJournal).toHaveBeenCalledTimes(1);
  });
});

describe('S7c : les textes', () => {
  const cles = [
    'PERSONNE', 'PERSONNE_AIDE', 'PERSONNE_AUCUNE', 'PERSONNE_RETIRER', 'FROM_WHERE', 'APPAREIL_INCONNU',
    'ONGLETS', 'ONGLET_JOURNAL', 'ONGLET_CONNEXIONS', 'ONGLET_ALERTES',
  ];
  it.each([['fr', fr], ['en', en]] as const)('%s porte toutes les cles de la page', (_langue, catalogue) => {
    const j = (catalogue as Record<string, any>)['ADMIN']['JOURNAL'];
    for (const cle of cles) expect(j[cle], cle).toBeTruthy();
    for (const t of ['CONNEXION_REUSSIE', 'ECHEC_AUTHENTIFICATION', 'ECHEC_CODE', 'DECONNEXION']) {
      expect(j['CONNEXIONS']['TYPE_' + t], t).toBeTruthy();
    }
    for (const e of ['ALERTE', 'RAPPEL', 'RETOUR_NORMALE', 'INFO', 'ESSAI']) {
      expect(j['ALERTES']['ETAT_' + e], e).toBeTruthy();
    }
    expect((catalogue as Record<string, any>)['EXPORT']['COL']['APPAREIL']).toBeTruthy();
  });
});
