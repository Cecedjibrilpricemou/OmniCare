// features/pharmacien/horaires/horaires.component.ts
// Les horaires d'ouverture de l'officine, saisis par le titulaire.
//
// Ces horaires sont publics : un visiteur qui cherche un medicament les lit
// avant de se deplacer. Les annoncer engage l'officine, et quelqu'un qui
// traverse la ville pour trouver porte close ne revient pas.
//
// Un creneau par jour, ou ferme. Depuis le 2026-12-16, un creneau peut passer
// minuit : une fermeture plus tot que l'ouverture finit le lendemain (la
// pharmacie de nuit), et « 24 h/24 » se note 00:00 -> 00:00 (les urgences).
// Les jours s'affichent du lundi au dimanche,
// mais leurs cles suivent `Date.getDay()` — 0 pour dimanche — pour qu'aucune
// conversion ne traine entre l'ecran, l'API et la base.
import { Component, InjectionToken, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { ApiResponse, DefinirHorairesDto, EtatOuvertureView, HorairesOfficineView, HorairesView } from '@baobaoheath/shared-types';
import type { Observable } from 'rxjs';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { PharmacienService } from '../../../core/services/pharmacien.service';

/** Ce que l'ecran manipule pour un jour. */
interface LigneJour {
  /** La cle de `Date.getDay()` : « 1 » pour lundi, « 0 » pour dimanche. */
  cle: string;
  /** La cle de traduction du nom du jour. */
  nom: string;
  ouvert: boolean;
  ouvre: string;
  ferme: string;
}

/** Du lundi au dimanche : l'ordre dans lequel on lit une semaine. */
const JOURS: { cle: string; nom: string }[] = [
  { cle: '1', nom: 'COMMON.DAYS.1' },
  { cle: '2', nom: 'COMMON.DAYS.2' },
  { cle: '3', nom: 'COMMON.DAYS.3' },
  { cle: '4', nom: 'COMMON.DAYS.4' },
  { cle: '5', nom: 'COMMON.DAYS.5' },
  { cle: '6', nom: 'COMMON.DAYS.6' },
  { cle: '0', nom: 'COMMON.DAYS.0' },
];

const PAR_DEFAUT = { ouvre: '08:00', ferme: '20:00' };
/** Toute la journee : une ouverture egale a la fermeture dure 24 heures. */
const JOUR_ENTIER = { ouvre: '00:00', ferme: '00:00' };

/** Un creneau de 24 heures : la fermeture egale l'ouverture. */
export function estJourEntier(l: { ouvre: string; ferme: string }): boolean {
  return !!l.ouvre && l.ouvre === l.ferme;
}

/** Un creneau de nuit : la fermeture tombe le lendemain. */
export function finitLeLendemain(l: { ouvre: string; ferme: string }): boolean {
  return !!l.ouvre && !!l.ferme && l.ferme < l.ouvre;
}

/**
 * D'ou viennent les horaires, et les textes propres a l'espace. Par defaut,
 * l'officine du titulaire ; une clinique ou un laboratoire fournit les siens
 * par la route (2026-12-02). Une seule page, donc une seule regle.
 */
export interface SourceHoraires {
  lire(): Observable<ApiResponse<HorairesOfficineView>>;
  definir(dto: DefinirHorairesDto): Observable<ApiResponse<HorairesOfficineView>>;
  textes: { espace: string; sous: string; note: string };
}

export const SOURCE_HORAIRES = new InjectionToken<SourceHoraires>('SOURCE_HORAIRES');

function sourcePharmacie(service: PharmacienService): SourceHoraires {
  return {
    lire: () => service.getHoraires(),
    definir: (dto) => service.definirHoraires(dto),
    textes: { espace: 'PHARMACIEN.ROLE', sous: 'PHARMACIEN.HORAIRES.SUB', note: 'PHARMACIEN.HORAIRES.NOTE' },
  };
}

@Component({
  selector: 'app-pharmacien-horaires',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './horaires.component.html',
  styleUrl: './horaires.component.scss',
})
export class HorairesComponent implements OnInit {
  private readonly source: SourceHoraires =
    inject(SOURCE_HORAIRES, { optional: true }) ?? sourcePharmacie(inject(PharmacienService));
  readonly textes = this.source.textes;
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly chargement = signal(true);
  readonly enregistrement = signal(false);
  readonly etat = signal<EtatOuvertureView | null>(null);
  readonly lignes = signal<LigneJour[]>(
    JOURS.map((j) => ({ ...j, ouvert: false, ...PAR_DEFAUT })),
  );

  /** Les jours ouverts sans heure d'ouverture ou de fermeture. */
  readonly joursFautifs = computed(() =>
    this.lignes().filter((l) => l.ouvert && (!l.ouvre || !l.ferme)).map((l) => l.nom),
  );

  readonly estJourEntier = estJourEntier;
  readonly finitLeLendemain = finitLeLendemain;

  readonly aucunJourOuvert = computed(() => this.lignes().every((l) => !l.ouvert));

  ngOnInit(): void {
    this.source.lire().subscribe({
      next: (r) => {
        this.appliquer(r.data?.horaires ?? null);
        this.etat.set(r.data?.etat ?? null);
        this.chargement.set(false);
      },
      error: () => {
        this.chargement.set(false);
        this.toastr.error(
          this.i18n.t('COMMON.ERROR_GENERIC'),
          this.i18n.t('COMMON.ERROR_TITLE'),
        );
      },
    });
  }

  private appliquer(horaires: HorairesView | null): void {
    this.lignes.set(
      JOURS.map((j) => {
        const creneau = horaires?.[j.cle] ?? null;
        return creneau
          ? { ...j, ouvert: true, ouvre: creneau.ouvre, ferme: creneau.ferme }
          : { ...j, ouvert: false, ...PAR_DEFAUT };
      }),
    );
  }

  /** Modifie une ligne sans muter le tableau : l'affichage suit le signal. */
  majJour(cle: string, champ: 'ouvert' | 'ouvre' | 'ferme', valeur: boolean | string): void {
    this.lignes.update((lignes) =>
      lignes.map((l) => (l.cle === cle ? { ...l, [champ]: valeur } : l)),
    );
  }

  /** Coche ou decoche « 24 h/24 » pour un jour. */
  basculerJourEntier(cle: string, entier: boolean): void {
    const heures = entier ? JOUR_ENTIER : PAR_DEFAUT;
    this.lignes.update((lignes) =>
      lignes.map((l) => (l.cle === cle ? { ...l, ...heures } : l)),
    );
  }

  /** Applique les heures du premier jour ouvert a tous les autres. */
  appliquerPartout(): void {
    const modele = this.lignes().find((l) => l.ouvert);
    if (!modele) return;
    this.lignes.update((lignes) =>
      lignes.map((l) => (l.ouvert ? { ...l, ouvre: modele.ouvre, ferme: modele.ferme } : l)),
    );
  }

  enregistrer(): void {
    if (this.enregistrement()) return;
    if (this.joursFautifs().length > 0) {
      this.toastr.error(
        this.i18n.t('PHARMACIEN.HORAIRES.ERREUR_CRENEAU'),
        this.i18n.t('COMMON.ERROR_TITLE'),
      );
      return;
    }

    const horaires: HorairesView = {};
    for (const l of this.lignes()) {
      horaires[l.cle] = l.ouvert ? { ouvre: l.ouvre, ferme: l.ferme } : null;
    }

    this.enregistrement.set(true);
    this.source.definir({ horaires }).subscribe({
      next: (r) => {
        this.etat.set(r.data?.etat ?? null);
        this.enregistrement.set(false);
        this.toastr.success(this.i18n.t('PHARMACIEN.HORAIRES.ENREGISTRE'));
      },
      error: (e: { error?: { message?: string } }) => {
        this.enregistrement.set(false);
        this.toastr.error(
          e.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'),
          this.i18n.t('COMMON.ERROR_TITLE'),
        );
      },
    });
  }
}
