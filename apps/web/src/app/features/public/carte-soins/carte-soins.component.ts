// features/public/carte-soins/carte-soins.component.ts
// La carte publique des lieux de soins (EF-11-01) : hopitaux et centres de
// sante, cliniques, laboratoires.
//
// Publique, comme la carte des pharmacies : seulement les structures inscrites,
// actives et non supprimees, et ce qu'elles affichent a leur porte. Deux
// filtres (hopitaux et centres, cliniques, laboratoires), une recherche, et
// « Autour de moi » : la position du visiteur centre la carte et trie la liste
// par distance. **Elle reste dans le navigateur** : rien n'est envoye au
// serveur.
//
// Une structure sans position n'est pas sur la carte, mais reste dans la
// liste, avec la mention « position non renseignee ».
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  ViewEncapsulation,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { EtatOuvertureView, StructureCarteView } from '@baobaoheath/shared-types';
import * as L from 'leaflet';
import { RechercheService } from '../../../core/services/recherche.service';
import { PublicShellComponent } from '../../../shared/components/public-shell/public-shell.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { Point, distanceLisible, distanceMetres } from '../../../shared/utils/distance';

/** Les trois filtres de la carte. Un hopital, un CHU, un centre ou un poste de sante vont ensemble. */
export type TypeSoin = 'CLINIQUE' | 'LABORATOIRE' | 'HOPITAL';

export function groupeDe(type: StructureCarteView['type']): TypeSoin {
  return type === 'CLINIQUE' || type === 'LABORATOIRE' ? type : 'HOPITAL';
}

type Genre = 'clinique' | 'laboratoire' | 'hopital' | 'moi';
const GENRE: Record<TypeSoin, Genre> = { CLINIQUE: 'clinique', LABORATOIRE: 'laboratoire', HOPITAL: 'hopital' };

type Situee = StructureCarteView & { latitude: number; longitude: number };

export interface LigneSoin {
  structure: StructureCarteView;
  /** En metres, quand on connait la position du visiteur et celle de la structure. */
  distance: number | null;
}

function estSituee(s: StructureCarteView): s is Situee {
  return typeof s.latitude === 'number' && Number.isFinite(s.latitude)
    && typeof s.longitude === 'number' && Number.isFinite(s.longitude);
}

/** Minuscules et sans accents : « Kipé » se trouve en tapant « kipe ». */
function normaliser(texte: string | null | undefined): string {
  return (texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** L'itineraire s'ouvre dans l'application de cartes du telephone. */
export function lienItineraire(p: Point): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`;
}

/** Les points sont dessines en CSS, comme sur la carte des pharmacies. */
function point(genre: Genre): L.DivIcon {
  return L.divIcon({
    className: 'carte-soins__epingle',
    html: `<span class="carte-soins__point carte-soins__point--${genre}" aria-hidden="true"></span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
}

@Component({
  selector: 'app-carte-soins',
  standalone: true,
  imports: [FormsModule, RouterLink, TranslatePipe, PublicShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  templateUrl: './carte-soins.component.html',
  styleUrl: './carte-soins.component.scss',
})
export class CarteSoinsComponent implements OnInit {
  private readonly recherche = inject(RechercheService);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly surface = viewChild<ElementRef<HTMLDivElement>>('surface');

  readonly structures = signal<StructureCarteView[]>([]);
  readonly chargement = signal(true);
  readonly erreur = signal(false);
  readonly types = signal<Record<TypeSoin, boolean>>({ CLINIQUE: true, LABORATOIRE: true, HOPITAL: true });
  readonly q = signal('');
  readonly maPosition = signal<Point | null>(null);
  readonly localisation = signal<'inactif' | 'en-cours' | 'refuse'>('inactif');

  /** Ce qui passe les filtres, trie par distance si on la connait, sinon par nom. */
  readonly lignes = computed<LigneSoin[]>(() => {
    const types = this.types();
    const mots = normaliser(this.q());
    const moi = this.maPosition();
    const lignes = this.structures()
      .filter((s) => types[groupeDe(s.type)])
      .filter((s) => !mots || normaliser(`${s.nom} ${s.quartier ?? ''} ${s.commune ?? ''} ${s.adresse ?? ''}`).includes(mots))
      .map((structure) => ({
        structure,
        distance: moi && estSituee(structure) ? distanceMetres(moi, structure) : null,
      }));
    if (moi) {
      lignes.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
    }
    return lignes;
  });

  readonly situees = computed(() => this.lignes().map((l) => l.structure).filter(estSituee));
  readonly compte = computed(() => {
    const c: Record<TypeSoin, number> = { CLINIQUE: 0, LABORATOIRE: 0, HOPITAL: 0 };
    for (const s of this.structures()) c[groupeDe(s.type)]++;
    return c;
  });

  readonly genreParFiltre = GENRE;

  /** Les filtres, dans l'ordre d'affichage. */
  readonly filtres: { type: TypeSoin; cle: string }[] = [
    { type: 'HOPITAL', cle: 'PUBLIC.SOINS.HOPITAUX' },
    { type: 'CLINIQUE', cle: 'PUBLIC.SOINS.CLINIQUES' },
    { type: 'LABORATOIRE', cle: 'PUBLIC.SOINS.LABORATOIRES' },
  ];

  genreDe(type: StructureCarteView['type']): Genre {
    return GENRE[groupeDe(type)];
  }

  private carte: L.Map | null = null;
  private couche: L.LayerGroup | null = null;
  private pointMoi: L.Marker | null = null;
  private cadree = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.carte?.remove();
      this.carte = null;
    });
    // La carte attend son element, et se redessine quand les filtres changent.
    afterRenderEffect(() => {
      const conteneur = this.surface()?.nativeElement;
      const situees = this.situees();
      const moi = this.maPosition();
      if (conteneur) this.dessiner(conteneur, situees, moi);
    });
  }

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.recherche.structuresCarte().subscribe({
      next: (r) => {
        this.structures.set(r.data ?? []);
        this.chargement.set(false);
      },
      error: () => {
        this.erreur.set(true);
        this.chargement.set(false);
      },
    });
  }

  basculer(type: TypeSoin): void {
    this.types.update((t) => ({ ...t, [type]: !t[type] }));
  }

  autourDeMoi(): void {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) {
      this.localisation.set('refuse');
      return;
    }
    this.localisation.set('en-cours');
    geo.getCurrentPosition(
      ({ coords }) => {
        this.localisation.set('inactif');
        this.maPosition.set({ latitude: coords.latitude, longitude: coords.longitude });
        this.carte?.setView([coords.latitude, coords.longitude], 14);
      },
      () => this.localisation.set('refuse'),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
    );
  }

  etatDe(ouverture: EtatOuvertureView): { cle: string; heure?: string; ton: 'ouvert' | 'ferme' | 'inconnu' } {
    if (ouverture.ouvert === null) return { cle: 'PUBLIC.MAP.HOURS_UNKNOWN', ton: 'inconnu' };
    if (!ouverture.ouvert) return { cle: 'PUBLIC.MAP.CLOSED', ton: 'ferme' };
    if (ouverture.permanent) return { cle: 'PUBLIC.MAP.OPEN_ALWAYS', ton: 'ouvert' };
    if (ouverture.fermeA) return { cle: 'PUBLIC.MAP.OPEN_UNTIL', heure: ouverture.fermeA, ton: 'ouvert' };
    return { cle: 'PUBLIC.MAP.OPEN', ton: 'ouvert' };
  }

  lieuDe(s: StructureCarteView): string {
    return [s.adresse, s.quartier, s.commune].filter((x) => !!x && x.trim()).join(', ');
  }

  distance(metres: number): string {
    return distanceLisible(metres, this.i18n.lang());
  }

  itineraire(s: StructureCarteView): string | null {
    return estSituee(s) ? lienItineraire(s) : null;
  }

  private dessiner(conteneur: HTMLDivElement, situees: Situee[], moi: Point | null): void {
    if (!this.carte) {
      this.carte = L.map(conteneur);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(this.carte);
      this.couche = L.layerGroup().addTo(this.carte);
    }
    this.couche!.clearLayers();
    for (const s of situees) {
      L.marker([s.latitude, s.longitude], {
        icon: point(this.genreDe(s.type)),
        title: s.nom,
      }).bindPopup(this.infobulle(s)).addTo(this.couche!);
    }

    if (moi) {
      if (this.pointMoi) this.pointMoi.setLatLng([moi.latitude, moi.longitude]);
      else {
        this.pointMoi = L.marker([moi.latitude, moi.longitude], {
          icon: point('moi'), title: this.i18n.t('PUBLIC.SOINS.MOI'), zIndexOffset: 1000,
        }).addTo(this.carte);
      }
    }

    // On cadre une fois, a l'ouverture ; ensuite le visiteur garde son zoom.
    if (!this.cadree && situees.length > 0) {
      this.cadree = true;
      if (situees.length === 1) this.carte.setView([situees[0].latitude, situees[0].longitude], 15);
      else this.carte.fitBounds(L.latLngBounds(situees.map((s) => L.latLng(s.latitude, s.longitude))), { padding: [24, 24], maxZoom: 15 });
    } else if (!this.cadree) {
      // Rien a montrer encore : Conakry, plutot que l'ocean.
      this.carte.setView([9.6412, -13.5784], 11);
    }
  }

  /** Construite element par element : aucun nom de structure n'est lu comme du HTML. */
  private infobulle(s: Situee): HTMLElement {
    const div = document.createElement('div');
    div.className = 'carte-soins__bulle';
    const nom = document.createElement('strong');
    nom.textContent = s.nom;
    const type = document.createElement('div');
    type.textContent = this.i18n.t(`LANDING.STRUCT_TYPE_${s.type}`);
    div.append(nom, type);
    const lieu = this.lieuDe(s);
    if (lieu) {
      const l = document.createElement('div');
      l.textContent = lieu;
      div.append(l);
    }
    const etat = this.etatDe(s.ouverture);
    const e = document.createElement('div');
    e.textContent = this.i18n.t(etat.cle, { heure: etat.heure ?? '' });
    div.append(e);

    const actions = document.createElement('div');
    actions.className = 'carte-soins__bulle-actions';
    if (s.telephone) {
      const appeler = document.createElement('a');
      appeler.href = `tel:${s.telephone}`;
      appeler.textContent = this.i18n.t('PUBLIC.SOINS.APPELER');
      actions.append(appeler);
    }
    const route = document.createElement('a');
    route.href = lienItineraire(s);
    route.target = '_blank';
    route.rel = 'noopener noreferrer';
    route.textContent = this.i18n.t('PUBLIC.SOINS.ITINERAIRE');
    actions.append(route);
    div.append(actions);
    return div;
  }
}
