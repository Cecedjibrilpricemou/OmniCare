// L'accueil du directeur, lot 1 du tableau de bord (2026-12-14).
//
// Ce que ce fichier tient :
//   - le mois en cours a l'ouverture ; un autre choix recharge ;
//   - les chiffres et leur evolution (une fleche et un signe) ;
//   - la case des lits n'existe que pour un etablissement qui a des lits ;
//   - les quatre graphiques, et leurs noms ;
//   - un etablissement sans tableau (403) garde l'accueil d'avant ;
//   - lot 2 : les alertes du jour (une icone, un texte, un lien quand il y a
//     ou aller), les services, sans les blocs des lits ou du stock quand
//     l'etablissement n'en a pas ;
//   - lot 3 : l'affluence (lundi d'abord), les communes, les medecins, la
//     reponse de l'accueil, qui paie quoi, et le rapport de la periode qui
//     reprend les chiffres affiches ;
//   - chaque cle existe en francais et en anglais.
import { LOCALE_ID, provideZonelessChangeDetection, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALERTES_TABLEAU_DE_BORD, type DetailsCliniqueView, type ServicesCliniqueView, type TableauDeBordCliniqueView,
} from '@baobaoheath/shared-types';

import { AdminStructureDashboardComponent } from './dashboard.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

registerLocaleData(localeFr);

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, p?: Record<string, unknown>): string { return p ? `${cle} ${JSON.stringify(p)}` : cle; }
}

const DECEMBRE: TableauDeBordCliniqueView = {
  periode: 'MOIS', dateDebut: '2026-12-01T00:00:00.000Z', dateFin: '2027-01-01T00:00:00.000Z', pas: 'JOUR',
  patients: { recus: 30, visites: 42, nouveaux: 12, recusAvant: 20, visitesAvant: 25, nouveauxAvant: 15 },
  consultations: { cabinet: 18, enLigne: 2, totalAvant: 0 },
  lits: { total: 12, horsService: 2, occupes: 7, sejoursEnCours: 7 },
  recettes: { encaisseGnf: 900000, encaisseAvantGnf: 600000 },
  demandesEnAttente: 4,
  serie: Array.from({ length: 31 }, (_, i) => ({
    debut: new Date(Date.UTC(2026, 11, i + 1)).toISOString(), nouveaux: i === 2 ? 3 : 0, revenus: i === 2 ? 5 : 0,
  })),
  activite: [{ categorie: 'CONSULTATION', nombre: 20 }, { categorie: 'EXAMEN', nombre: 6 }, { categorie: 'HOSPITALISATION', nombre: 9 }],
  ages: [
    { tranche: '0-4', femmes: 1, hommes: 2 }, { tranche: '5-14', femmes: 0, hommes: 0 }, { tranche: '15-24', femmes: 3, hommes: 1 },
    { tranche: '25-49', femmes: 10, hommes: 6 }, { tranche: '50-64', femmes: 2, hommes: 2 }, { tranche: '65+', femmes: 1, hommes: 0 },
  ],
  nonRenseignes: 2,
};

const SERVICES: ServicesCliniqueView = {
  periode: 'MOIS', dateDebut: '2026-12-01T00:00:00.000Z', dateFin: '2027-01-01T00:00:00.000Z', pas: 'JOUR',
  alertes: [{ code: 'RUPTURES', nombre: 2 }, { code: 'DEMANDES_ANCIENNES', nombre: 3 }],
  hospitalisation: {
    serie: Array.from({ length: 31 }, (_, i) => ({ debut: new Date(Date.UTC(2026, 11, i + 1)).toISOString(), taux: i < 14 ? 60 : 0 })),
    entrees: 9, sorties: 7, dureeMoyenneJours: 3.5,
  },
  laboratoire: {
    demandes: 12, validees: 10, delaiMoyenHeures: 5.2,
    serie: Array.from({ length: 31 }, (_, i) => ({ debut: new Date(Date.UTC(2026, 11, i + 1)).toISOString(), nombre: i === 4 ? 12 : 0 })),
    examens: [{ libelle: 'NFS', nombre: 8 }, { libelle: 'Glycemie', nombre: 4 }],
  },
  stock: { produits: 40, ruptures: 2, sousSeuil: 3, perimes: 0, bientotPerimes: 1, valeurGnf: 1500000 },
  rendezVous: { demandes: { recues: 10, acceptees: 7, refusees: 1, enAttente: 2, annulees: 0 }, venus: 15, absents: 5, annules: 1, aVenir: 4 },
  teleconsultation: { faites: 3, interrompues: 0, annulees: 1, remboursements: { nombre: 1, montantGnf: 50000 } },
};

const affluence = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
affluence[0]![9] = 6;
affluence[4]![15] = 2;

const DETAILS: DetailsCliniqueView = {
  periode: 'MOIS', dateDebut: '2026-12-01T00:00:00.000Z', dateFin: '2027-01-01T00:00:00.000Z', pas: 'JOUR',
  affluence,
  communes: [{ commune: 'Ratoma', nombre: 12 }, { commune: 'Matoto', nombre: 8 }],
  autresCommunes: 5, communeInconnue: 2,
  medecins: [{ nom: 'Mamadou Diallo', consultations: 12, enLigne: 2 }, { nom: 'Aissatou Bah', consultations: 8, enLigne: 0 }],
  sansMedecin: 1,
  accueil: { traitees: 8, delaiMoyenHeures: 6.5, dansLes24h: 6 },
  argent: {
    serie: Array.from({ length: 31 }, (_, i) => ({ debut: new Date(Date.UTC(2026, 11, i + 1)).toISOString(), encaisseGnf: i === 2 ? 900000 : 0 })),
    factureGnf: 1200000, remisesGnf: 0, payePatientsGnf: 800000, partAssureursGnf: 300000, resteGnf: 100000,
    impayes: { nombreFactures: 3, montantGnf: 250000 },
  },
};

const STATS = { structure: { id: 's1', nom: 'Clinique Essai', type: 'CLINIQUE', prefecture: 'Conakry' }, totalAgents: 8, totalConsultations: 100, totalPatients: 50 };

function monter(vue: TableauDeBordCliniqueView | 'interdit' = DECEMBRE, services: ServicesCliniqueView = SERVICES) {
  const api = {
    get: vi.fn((u: string, params?: Record<string, string>) => {
      if (u === '/admin-structure/stats') return of({ success: true, data: STATS });
      if (vue === 'interdit') return throwError(() => ({ status: 403 }));
      if (u === '/admin-structure/tableau-de-bord/services') return of({ success: true, data: services });
      if (u === '/admin-structure/tableau-de-bord/details') return of({ success: true, data: DETAILS });
      return of({ success: true, data: { ...vue, periode: params?.['periode'] ?? 'MOIS' } });
    }),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AdminStructureDashboardComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: LOCALE_ID, useValue: 'fr' },
      { provide: ApiService, useValue: api },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(AdminStructureDashboardComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('le tableau de bord du directeur', () => {
  it('ouvre sur le mois en cours ; une autre periode recharge', () => {
    const { api, fixture, el } = monter();
    const aujourdhui = new Date().toISOString().slice(0, 10);
    expect(api.get).toHaveBeenCalledWith('/admin-structure/tableau-de-bord', { periode: 'MOIS', date: aujourdhui });
    el.querySelector<HTMLButtonElement>('[data-periode="ANNEE"]')!.click();
    fixture.detectChanges();
    expect(api.get).toHaveBeenCalledWith('/admin-structure/tableau-de-bord', { periode: 'ANNEE', date: aujourdhui });
    expect(api.get).toHaveBeenCalledWith('/admin-structure/tableau-de-bord/services', { periode: 'ANNEE', date: aujourdhui });
    expect(api.get).toHaveBeenLastCalledWith('/admin-structure/tableau-de-bord/details', { periode: 'ANNEE', date: aujourdhui });
  });

  it('les chiffres et leur evolution', () => {
    const { el, c } = monter();
    const recus = el.querySelector('[data-role="patients-recus"]')!;
    expect(recus.textContent).toContain('30');
    expect(recus.querySelector('[data-role="evolution"]')!.textContent).toContain('+50 %');
    expect(recus.querySelector('.pi-arrow-up-right')).not.toBeNull();
    const nouveaux = el.querySelector('[data-role="nouveaux"]')!;
    expect(nouveaux.querySelector('[data-role="evolution"]')!.textContent).toContain('-20 %');
    expect(nouveaux.querySelector('.pi-arrow-down-right')).not.toBeNull();
    // Pas de base le mois d'avant : pas d'evolution inventee.
    expect(el.querySelector('[data-role="consultations"] [data-role="evolution"]')).toBeNull();
    expect(el.querySelector('[data-role="consultations"]')!.textContent).toContain('20');
    expect(c.evolutions()!.recettes).toBe(50);
    expect(el.querySelector('[data-role="demandes"]')!.textContent).toContain('4');
    expect(el.querySelector('[data-role="libelle-periode"]')!.textContent!.toLowerCase()).toContain('décembre 2026');
  });

  it('les lits : occupes sur les lits en service, et le taux', () => {
    const { el, c } = monter();
    expect(c.occupation()).toEqual({ total: 12, horsService: 2, occupes: 7, sejoursEnCours: 7, enService: 10, taux: 70 });
    const lits = el.querySelector('[data-role="lits"]')!;
    expect(lits.textContent).toContain('7');
    expect(lits.querySelector('[role="meter"]')!.getAttribute('aria-valuenow')).toBe('70');
    expect(lits.querySelector('[data-role="hors-service"]')).not.toBeNull();
  });

  it('sans lits, pas de case des lits', () => {
    const { el } = monter({ ...DECEMBRE, lits: null });
    expect(el.querySelector('[data-role="lits"]')).toBeNull();
  });

  it('les quatre graphiques, avec des noms en clair', () => {
    const { el, c } = monter();
    for (const g of ['visites', 'mode', 'activite', 'ages']) {
      expect(el.querySelector(`[data-role="graphique-${g}"]`), g).not.toBeNull();
    }
    expect(c.pointsVisites()[2]!.valeurs).toEqual([5, 3]);
    // La maquette rend la cle : une categorie sans traduction garde son code.
    expect(c.lignesActivite().map((l) => l.libelle)).toEqual([
      'CONSULTATION', 'ADMIN_STRUCTURE.FINANCES.EXAMENS', 'ADMIN_STRUCTURE.DASHBOARD.CAT_HOSPITALISATION',
    ]);
    expect(c.lignesAges()[3]).toEqual({ libelle: 'ADMIN_STRUCTURE.DASHBOARD.ANS {"tranche":"25-49"}', gauche: 10, droite: 6 });
    expect(el.querySelector('[data-role="non-renseignes"]')).not.toBeNull();
  });

  it('lot 2 : les alertes du jour, avec une icone et un lien quand il y a ou aller', () => {
    const { el } = monter();
    const alertes = el.querySelectorAll('[data-role="alertes"] li');
    expect(alertes).toHaveLength(2);
    const rupture = el.querySelector('[data-alerte="RUPTURES"]')!;
    expect(rupture.classList).toContain('bb-tdb__alerte-ligne--grave');
    expect(rupture.querySelector('.pi-exclamation-circle')).not.toBeNull();
    expect(rupture.textContent).toContain('ADMIN_STRUCTURE.DASHBOARD.ALERTE_RUPTURES {"n":2}');
    expect(rupture.querySelector('a')!.getAttribute('href')).toContain('stock');
    const demandes = el.querySelector('[data-alerte="DEMANDES_ANCIENNES"]')!;
    expect(demandes.querySelector('.pi-exclamation-triangle')).not.toBeNull();
    expect(demandes.querySelector('a')).toBeNull();
  });

  it('lot 2 : rien a signaler, pas de bande d alertes', () => {
    const { el } = monter(DECEMBRE, { ...SERVICES, alertes: [] });
    expect(el.querySelector('[data-role="alertes"]')).toBeNull();
  });

  it('lot 2 : les services, et le taux d absence', () => {
    const { el, c } = monter();
    for (const g of ['lits', 'labo', 'examens', 'rdv', 'tele']) {
      expect(el.querySelector(`[data-role="graphique-${g}"]`), g).not.toBeNull();
    }
    expect(el.querySelector('[data-role="stock"]')!.textContent).toMatch(/1\s500\s000/);
    expect(el.querySelector('[data-role="duree-moyenne"]')!.textContent).toContain('3,5');
    expect(c.tauxAbsence()).toBe(25);
    expect(c.pointsOccupation()[0]!.valeurs).toEqual([60]);
    expect(c.partsRendezVous().map((p) => p.valeur)).toEqual([15, 5, 1]);
    expect(el.querySelector('[data-role="remboursements"]')).not.toBeNull();
  });

  it('lot 2 : sans lits ni stock, pas de blocs vides', () => {
    const { el } = monter(DECEMBRE, { ...SERVICES, hospitalisation: null, stock: null });
    expect(el.querySelector('[data-role="graphique-lits"]')).toBeNull();
    expect(el.querySelector('[data-role="stock"]')).toBeNull();
    expect(el.querySelector('[data-role="graphique-labo"]')).not.toBeNull();
  });

  it('lot 3 : l affluence lundi d abord, les communes, les medecins, l accueil, l argent', () => {
    const { el, c } = monter();
    for (const g of ['affluence', 'communes', 'medecins', 'argent']) {
      expect(el.querySelector(`[data-role="graphique-${g}"]`), g).not.toBeNull();
    }
    expect(c.joursSemaine()[0]!.toLowerCase()).toBe('lundi');
    // L'affluence ne montre que de 9 h a 15 h : les heures vides des bords sont retirees.
    expect(el.querySelectorAll('[data-role="graphique-affluence"] .bb-graph__chaleur-col')).toHaveLength(7);
    expect(c.lignesMedecins()[0]).toEqual({ libelle: 'Mamadou Diallo', valeur: 12, detail: 'ADMIN_STRUCTURE.DASHBOARD.DONT_EN_LIGNE {"n":2}' });
    expect(c.partDans24h()).toBe(75);
    expect(c.partsArgent().map((p) => p.valeur)).toEqual([800000, 300000, 100000]);
    expect(el.querySelector('[data-role="autres-communes"]')).not.toBeNull();
    expect(el.querySelector('[data-role="sans-medecin"]')).not.toBeNull();
    expect(el.querySelector('[data-role="impayes"]')!.textContent).toContain('"n":3');
  });

  it('lot 3 : le rapport reprend les chiffres affiches, rubrique par rubrique', () => {
    const { el, c } = monter();
    const lignes = c.lignesRapport();
    const rubriques = [...new Set(lignes.map((l) => l.rubrique))];
    expect(rubriques).toEqual([
      'ADMIN_STRUCTURE.DASHBOARD.RUB_PATIENTS', 'ADMIN_STRUCTURE.DASHBOARD.RUB_CONSULTATIONS', 'ADMIN_STRUCTURE.DASHBOARD.RUB_ACTIVITE',
      'ADMIN_STRUCTURE.DASHBOARD.RUB_LITS', 'ADMIN_STRUCTURE.DASHBOARD.RUB_LABO', 'ADMIN_STRUCTURE.DASHBOARD.RUB_RDV',
      'ADMIN_STRUCTURE.DASHBOARD.RUB_TELE', 'ADMIN_STRUCTURE.DASHBOARD.RUB_ACCUEIL', 'ADMIN_STRUCTURE.DASHBOARD.RUB_MEDECINS',
      'ADMIN_STRUCTURE.DASHBOARD.RUB_ARGENT',
    ]);
    expect(lignes[0]).toEqual({ rubrique: 'ADMIN_STRUCTURE.DASHBOARD.RUB_PATIENTS', indicateur: 'ADMIN_STRUCTURE.DASHBOARD.PATIENTS_RECUS', valeur: 30 });
    expect(lignes).toContainEqual({ rubrique: 'ADMIN_STRUCTURE.DASHBOARD.RUB_LITS', indicateur: 'ADMIN_STRUCTURE.DASHBOARD.TAUX_OCCUPATION', valeur: '70 %' });
    expect(lignes).toContainEqual({ rubrique: 'ADMIN_STRUCTURE.DASHBOARD.RUB_MEDECINS', indicateur: 'Aissatou Bah', valeur: 8 });
    expect(c.sousTitreRapport()).toContain('Clinique Essai');
    expect(el.querySelector('[data-role="rapport"] app-export-liste')).not.toBeNull();
  });

  it('un etablissement sans tableau garde l accueil d avant', () => {
    const { el } = monter('interdit');
    expect(el.querySelector('.bb-tdb__activite')).toBeNull();
    expect(el.querySelector('[data-role="erreur"]')).toBeNull();
    expect(el.querySelector('.bb-stats')).not.toBeNull();
  });
});

describe('les traductions du tableau de bord', () => {
  it('chaque cle existe en francais et en anglais', () => {
    const dossier = join(process.cwd(), 'src/app/shared/i18n');
    const source = readFileSync(join(process.cwd(), 'src/app/features/admin-structure/dashboard/dashboard.component.html'), 'utf-8')
      + readFileSync(join(process.cwd(), 'src/app/features/admin-structure/dashboard/dashboard.component.ts'), 'utf-8');
    // Les cles completees a l'execution (ALERTE_ + code) sont verifiees a part.
    const cles = [...new Set([...source.matchAll(/ADMIN_STRUCTURE\.DASHBOARD\.([A-Z_]*[A-Z])(?=['"`])/g)].map((m) => m[1]!))];
    expect(cles.length).toBeGreaterThan(20);
    for (const langue of ['fr', 'en']) {
      const d = JSON.parse(readFileSync(join(dossier, `${langue}.json`), 'utf-8'))['ADMIN_STRUCTURE']['DASHBOARD'];
      for (const cle of [...cles, 'CAT_MEDICAMENT', 'CAT_HOSPITALISATION', ...ALERTES_TABLEAU_DE_BORD.map((a) => `ALERTE_${a}`)]) {
        expect(typeof d[cle], `${langue} ADMIN_STRUCTURE.DASHBOARD.${cle}`).toBe('string');
      }
    }
  });
});
