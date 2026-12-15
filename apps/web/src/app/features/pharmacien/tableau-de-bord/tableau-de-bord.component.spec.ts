// Tableau de bord pharmacien : « Chiffre du jour » et « Ventes » apparaissaient
// deux fois (bandeau du jour, puis rapport financier reglé sur « Jour »), et
// les encaissements par moyen de paiement aussi. Deux sources pour le meme
// chiffre, c'est deux chiffres qui finissent par differer.
//
// Une seule section d'activite, pilotee par la periode ; les alertes de stock
// a part.
//
// B1 : la periode dite en mots, la journee d'hier sous le chiffre du jour, et
// la periode retenue d'une visite a l'autre.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';

import { TableauDeBordComponent, veille } from './tableau-de-bord.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

const TB = {
  jour: '2026-11-04T00:00:00.000Z', chiffreDuJourGnf: 90000, nombreVentesDuJour: 3, panierMoyenGnf: 30000,
  encaissementsParMode: [{ modePaiement: 'ESPECES', montantGnf: 90000, nombre: 3 }],
  produitsLesPlusVendus: [],
  ruptures: [{ medicament: { id: 'm1', libelle: 'Zinc', categorie: 'MEDICAMENT' }, quantite: 0, seuilAlerte: 5, unite: 'boite' }],
  lotsAPerimer: 2,
};

function rapport(periode: string, ca: number, payees: number) {
  return {
    periode, dateDebut: '2026-11-01T00:00:00.000Z', dateFin: '2026-11-30T23:59:59.999Z',
    chiffreAffairesGnf: ca, nombreVentesPayees: payees, nombreVentesEnAttente: 1, nombreVentesAnnulees: 0,
    encaissementsParMode: [
      { modePaiement: 'ESPECES', montantGnf: ca * 0.75, nombre: payees - 1 },
      { modePaiement: 'ORANGE_MONEY', montantGnf: ca * 0.25, nombre: 1 },
    ],
    parUtilisateur: [], sessions: [],
  };
}

function monter(enPlus: Record<string, unknown> = {}) {
  const periodes: string[] = [];
  const jours: string[] = [];
  const pharma = {
    getTableauDeBord: () => of({ success: true, data: TB }),
    getRapportCaisse: (p: string, date?: string) => {
      // La journee d'hier est notee a part : elle accompagne « Aujourd'hui ».
      if (date) { jours.push(date); return of({ success: true, data: rapport(p, 250000, 7) }); }
      periodes.push(p);
      return of({ success: true, data: { ...(p === 'MOIS' ? rapport(p, 1000000, 40) : rapport(p, 90000, 3)), ...enPlus } });
    },
  };
  TestBed.configureTestingModule({
    imports: [TableauDeBordComponent],
    providers: [
      provideZonelessChangeDetection(), provideRouter([]),
      { provide: PharmacienService, useValue: pharma },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(TableauDeBordComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { el, rendre: () => { fixture.detectChanges(); return el; }, periodes, jours };
}

const stat = (el: HTMLElement, cle: string) =>
  el.querySelector(`.bb-tdb__stat[data-stat="${cle}"] .bb-tdb__stat-valeur`)?.textContent?.replace(/\D/g, '');
const titres = (el: HTMLElement) => [...el.querySelectorAll('h2, h3')].map((h) => h.textContent!.trim());
const bouton = (el: HTMLElement, p: string) =>
  el.querySelector<HTMLButtonElement>(`.bb-tdb__rapport-filtres button[data-periode="${p}"]`)!;

describe('tableau de bord pharmacien', () => {
  beforeEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });
  afterAll(() => localStorage.clear());

  it('n’affiche chaque indicateur de vente qu’une seule fois', () => {
    const { el } = monter();
    for (const cle of ['chiffre', 'ventes', 'panier', 'attente', 'annulees']) {
      expect(el.querySelectorAll(`.bb-tdb__stat[data-stat="${cle}"]`).length).toBe(1);
    }
  });

  it('ne montre qu’une seule section des encaissements', () => {
    const { el } = monter();
    expect(titres(el).filter((t) => t.includes('Encaissements')).length).toBe(1);
  });

  it('suit la période choisie, libellés compris', () => {
    const { el, rendre, periodes } = monter();
    expect(stat(el, 'chiffre')).toBe('90000');
    bouton(el, 'MOIS').click();
    rendre();
    expect(periodes).toEqual(['JOUR', 'MOIS']);
    expect(stat(el, 'chiffre')).toBe('1000000');
    expect(stat(el, 'ventes')).toBe('40');
    // « Chiffre du jour » sur une periode d'un mois serait faux.
    expect(el.querySelector('.bb-tdb__stat[data-stat="chiffre"] .bb-tdb__stat-label')!.textContent)
      .not.toContain('jour');
  });

  it('calcule le panier moyen sur la période', () => {
    const { el, rendre } = monter();
    expect(stat(el, 'panier')).toBe('30000');
    bouton(el, 'MOIS').click();
    expect(stat(rendre(), 'panier')).toBe('25000');
  });

  it('B1 : dit la periode en mots, sans la fin exclue du serveur', () => {
    const { el, rendre } = monter();
    const texte = () => el.querySelector('[data-role="periode-texte"]')!.textContent!.trim();
    expect(texte()).toContain('Aujourd’hui');
    expect(bouton(el, 'JOUR').textContent).toContain('Aujourd’hui');
    bouton(el, 'MOIS').click();
    rendre();
    // Le mois s'ecrit dans la langue de l'application (francais en vrai, anglais ici).
    expect(texte()).toMatch(/^Mois de \S+ 2026, depuis le 1er$/);
    expect(texte()).not.toContain('/');
  });

  it('2026-12-15 : la semaine et le semestre s ajoutent, avec leur periode en mots', () => {
    const { el, rendre, periodes } = monter();
    const texte = () => el.querySelector('[data-role="periode-texte"]')!.textContent!.trim();
    expect([...el.querySelectorAll('.bb-tdb__rapport-filtres button')].map((b) => b.getAttribute('data-periode')))
      .toEqual(['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE']);
    bouton(el, 'SEMAINE').click();
    rendre();
    expect(periodes.at(-1)).toBe('SEMAINE');
    expect(texte()).toMatch(/^Semaine du lundi 1 \S+ 2026$/);
    bouton(el, 'SEMESTRE').click();
    rendre();
    expect(periodes.at(-1)).toBe('SEMESTRE');
    expect(texte()).toMatch(/^Semestre commencé le 1 \S+ 2026$/);
  });

  it('B1 : montre la journee d hier sous le chiffre du jour, et seulement pour « Aujourd hui »', () => {
    const { el, rendre, jours } = monter();
    expect(jours).toEqual([veille()]);
    const hier = el.querySelector('.bb-tdb__stat[data-stat="chiffre"] [data-role="hier"]')!.textContent!;
    expect(hier.replace(/\s/g, '')).toContain('250');
    expect(hier).toContain('7');
    bouton(el, 'MOIS').click();
    rendre();
    expect(el.querySelector('[data-role="hier"]')).toBeNull();
  });

  it('B1 : retient la periode choisie pour la prochaine visite', () => {
    const premier = monter();
    bouton(premier.el, 'ANNEE').click();
    expect(localStorage.getItem('bb-pharma-tdb-periode')).toBe('ANNEE');

    TestBed.resetTestingModule();
    const second = monter();
    expect(second.periodes).toEqual(['ANNEE']);
    expect(bouton(second.el, 'ANNEE').getAttribute('aria-pressed')).toBe('true');
    // Pas de journee d'hier hors « Aujourd'hui ».
    expect(second.jours).toEqual([]);
  });

  it('dit a un employe que le rapport ne compte que ses ventes, et pas au titulaire', () => {
    const { el } = monter();
    expect(el.querySelector('[data-role="mes-ventes"]')).toBeNull();

    TestBed.resetTestingModule();
    const employe = monter({ seulementMesVentes: true });
    expect(employe.el.querySelector('[data-role="mes-ventes"]')!.textContent).toContain('Vos ventes seulement');
  });

  it('B1 : la veille est le jour d avant, en heure de Conakry (UTC)', () => {
    expect(veille(new Date('2026-12-14T00:30:00Z'))).toBe('2026-12-13');
    expect(veille(new Date('2026-03-01T12:00:00Z'))).toBe('2026-02-28');
  });

  it('garde les alertes de stock', () => {
    const { el } = monter();
    expect(stat(el, 'ruptures')).toBe('1');
    expect(stat(el, 'peremptions')).toBe('2');
  });
});
