// Le suivi du trajet sur la carte (EF-10-10) : le patient voit ou est son
// livreur, la pharmacie et sa propre adresse. La carte se relit toute seule
// toutes les vingt secondes, tant qu'elle est ouverte.
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { SuiviTrajetView } from '@baobaoheath/shared-types';
import * as L from 'leaflet';
import { CourseService } from '../../../../core/services/course.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../../shared/services/i18n.service';
import { libelleHeure } from '../../../../shared/utils/heure-livraison';

export const INTERVALLE_SUIVI_MS = 20_000;

type Genre = 'livreur' | 'pharmacie' | 'chez-moi';

/** Les points sont dessines en CSS, comme sur la carte des pharmacies. */
function point(genre: Genre): L.DivIcon {
  return L.divIcon({
    className: 'suivi-trajet__epingle',
    html: `<span class="suivi-trajet__point suivi-trajet__point--${genre}" aria-hidden="true"></span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

/** Distance a vol d'oiseau, en metres. */
export function distanceMetres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

@Component({
  selector: 'app-suivi-trajet',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './suivi-trajet.component.scss',
  template: `
    <section class="suivi-trajet" aria-labelledby="suivi-trajet-titre">
      <h3 id="suivi-trajet-titre">{{ 'PATIENT.SUIVI.TITRE' | translate }}</h3>
      @if (erreur()) {
        <p class="suivi-trajet__texte" role="alert">{{ 'PATIENT.SUIVI.ERREUR' | translate }}</p>
      } @else if (suivi(); as s) {
        <p class="suivi-trajet__texte" data-role="etat" aria-live="polite">{{ etat() }}</p>
        @if (aDesPoints()) {
          <div #surface class="suivi-trajet__surface"></div>
          <ul class="suivi-trajet__legende">
            <li><span class="suivi-trajet__point suivi-trajet__point--livreur" aria-hidden="true"></span>{{ 'PATIENT.SUIVI.LEGENDE_LIVREUR' | translate }}</li>
            @if (s.pharmacie) {
              <li><span class="suivi-trajet__point suivi-trajet__point--pharmacie" aria-hidden="true"></span>{{ s.pharmacie.nom }}</li>
            }
            @if (s.destination) {
              <li><span class="suivi-trajet__point suivi-trajet__point--chez-moi" aria-hidden="true"></span>{{ 'PATIENT.SUIVI.LEGENDE_CHEZ_MOI' | translate }}</li>
            }
          </ul>
        }
      } @else {
        <p class="suivi-trajet__texte">{{ 'COMMON.LOADING' | translate }}</p>
      }
    </section>
  `,
})
export class SuiviTrajetComponent {
  private readonly courses = inject(CourseService);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly surface = viewChild<ElementRef<HTMLDivElement>>('surface');

  readonly idCourse = input.required<string>();
  readonly suivi = signal<SuiviTrajetView | null>(null);
  readonly erreur = signal(false);

  readonly aDesPoints = computed(() => {
    const s = this.suivi();
    return !!s && !!(s.position || s.pharmacie || s.destination);
  });

  /** Une phrase qui dit ou en est la livraison. */
  readonly etat = computed(() => {
    const s = this.suivi();
    if (!s) return '';
    if (s.statut !== 'EN_COURS') return this.i18n.t('PATIENT.SUIVI.TERMINE');
    if (!s.position) return this.i18n.t('PATIENT.SUIVI.ATTENTE');
    const prenom = s.livreur?.prenom ?? this.i18n.t('PATIENT.SUIVI.LE_LIVREUR');
    const heure = libelleHeure(new Date(s.position.le).toISOString().slice(11, 16), this.i18n.lang());
    const ou = s.destination
      ? this.i18n.t('PATIENT.SUIVI.DISTANCE', { prenom, distance: this.distanceLisible(distanceMetres(s.position, s.destination)) })
      : this.i18n.t('PATIENT.SUIVI.POSITION', { prenom });
    return `${ou} ${this.i18n.t('PATIENT.SUIVI.MAJ', { heure })}`;
  });

  private carte: L.Map | null = null;
  private marqueurLivreur: L.Marker | null = null;

  constructor() {
    afterNextRender(() => {
      this.lire();
      const minuterie = setInterval(() => this.lire(), INTERVALLE_SUIVI_MS);
      this.destroyRef.onDestroy(() => clearInterval(minuterie));
    });
    this.destroyRef.onDestroy(() => {
      this.carte?.remove();
      this.carte = null;
    });
    // La carte attend son element : afterRenderEffect, comme la carte des pharmacies.
    afterRenderEffect(() => {
      const s = this.suivi();
      const conteneur = this.surface()?.nativeElement;
      if (s && conteneur) this.dessiner(conteneur, s);
    });
  }

  lire(): void {
    this.courses.suivi(this.idCourse()).subscribe({
      next: (reponse) => {
        this.erreur.set(false);
        this.suivi.set(reponse.data ?? null);
      },
      error: () => this.erreur.set(true),
    });
  }

  private dessiner(conteneur: HTMLDivElement, s: SuiviTrajetView): void {
    const premiere = !this.carte;
    if (!this.carte) {
      this.carte = L.map(conteneur);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(this.carte);
      if (s.pharmacie) {
        L.marker([s.pharmacie.latitude, s.pharmacie.longitude], { icon: point('pharmacie'), title: s.pharmacie.nom }).addTo(this.carte);
      }
      if (s.destination) {
        L.marker([s.destination.latitude, s.destination.longitude], {
          icon: point('chez-moi'), title: this.i18n.t('PATIENT.SUIVI.LEGENDE_CHEZ_MOI'),
        }).addTo(this.carte);
      }
    }

    // Le livreur bouge : on deplace son point, sans refaire la carte.
    let nouveauLivreur = false;
    if (s.position) {
      if (this.marqueurLivreur) {
        this.marqueurLivreur.setLatLng([s.position.latitude, s.position.longitude]);
      } else {
        this.marqueurLivreur = L.marker([s.position.latitude, s.position.longitude], {
          icon: point('livreur'), title: this.i18n.t('PATIENT.SUIVI.LEGENDE_LIVREUR'), zIndexOffset: 1000,
        }).addTo(this.carte);
        nouveauLivreur = true;
      }
    }

    // On cadre a l'ouverture, et quand le livreur apparait ; ensuite le
    // patient garde le zoom qu'il a choisi.
    if (premiere || nouveauLivreur) {
      const points = [s.position, s.pharmacie, s.destination]
        .filter((p): p is { latitude: number; longitude: number } => !!p)
        .map((p) => L.latLng(p.latitude, p.longitude));
      if (points.length === 1) this.carte.setView(points[0], 15);
      else if (points.length > 1) this.carte.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 16 });
    }
  }

  private distanceLisible(metres: number): string {
    if (metres < 1000) return `${Math.max(50, Math.round(metres / 50) * 50)} m`;
    const km = (metres / 1000).toFixed(1);
    return `${this.i18n.lang() === 'fr' ? km.replace('.', ',') : km} km`;
  }
}
