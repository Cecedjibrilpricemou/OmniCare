// features/public/partenaires/partenaires.component.ts
// La page publique « Nos partenaires » : les pharmacies et les assurances
// inscrites sur la plateforme, chacune dans son onglet.
//
// **Pourquoi une page a part.** L'accueil propose de « rejoindre » une
// structure : un patient ne se rattache qu'a une structure de soin (poste,
// centre, hopital, CHU, clinique). Une pharmacie ou une assurance ne se
// rejoint pas ; on veut seulement savoir lesquelles travaillent avec la
// plateforme, ou elles sont et comment les joindre.
//
// L'onglet ouvert est dans l'adresse (`?onglet=assurances`) : on peut
// envoyer le lien de la liste des assurances a quelqu'un.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type {
  AssureurPartenaireView,
  EtatOuvertureView,
  PharmacieTrouveeView,
} from '@baobaoheath/shared-types';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { PublicShellComponent } from '../../../shared/components/public-shell/public-shell.component';
import { CartePharmaciesComponent } from '../../../shared/components/carte-pharmacies/carte-pharmacies.component';
import { RechercheService } from '../../../core/services/recherche.service';
import { texteGarde } from '../../../shared/utils/etat-garde';
import { distanceMetres, type Point } from '../../../shared/utils/distance';

export type OngletPartenaires = 'pharmacies' | 'assurances';

/** Le texte de l'etat d'ouverture : trois etats, jamais deux (voir la carte). */
export interface EtatAffiche {
  cle: string;
  heure?: string;
  jour?: string;
  ton: 'ouvert' | 'ferme' | 'inconnu' | 'garde';
}

/** Minuscules et sans accents : « Kipé » se trouve en tapant « kipe ». */
function normaliser(texte: string | null | undefined): string {
  return (texte ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

@Component({
  selector: 'app-partenaires',
  standalone: true,
  imports: [FormsModule, RouterLink, TranslatePipe, PublicShellComponent, CartePharmaciesComponent],
  templateUrl: './partenaires.component.html',
  styleUrl: './partenaires.component.scss',
})
export class PartenairesComponent implements OnInit {
  private readonly recherche = inject(RechercheService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly onglet = signal<OngletPartenaires>('pharmacies');
  readonly q = signal('');
  readonly chargement = signal(true);
  readonly erreur = signal(false);

  readonly pharmacies = signal<PharmacieTrouveeView[]>([]);
  readonly assureurs = signal<AssureurPartenaireView[]>([]);

  /** A2 : seulement les pharmacies de garde en ce moment. */
  readonly deGardeSeulement = signal(false);
  /** La position du visiteur, s'il l'a donnee : les plus proches d'abord. */
  readonly position = signal<Point | null>(null);
  readonly nombreDeGarde = computed(() => this.pharmacies().filter((p) => !!p.ouverture.garde).length);

  readonly pharmaciesFiltrees = computed(() => {
    const q = normaliser(this.q());
    let liste = this.pharmacies();
    if (this.deGardeSeulement()) liste = liste.filter((p) => !!p.ouverture.garde);
    if (q) {
      liste = liste.filter((p) =>
        [p.nom, p.prefecture, p.commune, p.quartier].some((v) => normaliser(v).includes(q)),
      );
    }
    const ici = this.position();
    if (!ici) return liste;
    // Une officine non situee passe apres celles dont on connait la distance.
    const loin = (p: PharmacieTrouveeView) =>
      p.latitude !== null && p.longitude !== null
        ? distanceMetres(ici, { latitude: p.latitude, longitude: p.longitude })
        : Number.POSITIVE_INFINITY;
    return [...liste].sort((a, b) => loin(a) - loin(b));
  });

  readonly assureursFiltres = computed(() => {
    const q = normaliser(this.q());
    if (!q) return this.assureurs();
    return this.assureurs().filter((a) => normaliser(a.nom).includes(q));
  });

  /** La carte ne montre que les officines situees, et seulement s'il y en a. */
  readonly pharmaciesSituees = computed(() =>
    this.pharmaciesFiltrees().filter((p) => p.latitude !== null && p.longitude !== null),
  );

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.get('onglet') === 'assurances') {
      this.onglet.set('assurances');
    }
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.recherche.partenaires().subscribe({
      next: (r) => {
        this.pharmacies.set(r.data?.pharmacies ?? []);
        this.assureurs.set(r.data?.assureurs ?? []);
        this.chargement.set(false);
      },
      error: () => {
        this.erreur.set(true);
        this.chargement.set(false);
      },
    });
  }

  choisir(onglet: OngletPartenaires): void {
    if (this.onglet() === onglet) return;
    this.onglet.set(onglet);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { onglet: onglet === 'assurances' ? 'assurances' : null },
      replaceUrl: true,
    });
  }

  /** Fleches gauche et droite entre les onglets, comme un vrai jeu d'onglets. */
  clavier(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const suivant: OngletPartenaires = this.onglet() === 'pharmacies' ? 'assurances' : 'pharmacies';
    this.choisir(suivant);
    const bouton = document.getElementById('onglet-' + suivant);
    bouton?.focus();
  }

  lieuDe(p: Pick<PharmacieTrouveeView, 'prefecture' | 'commune' | 'quartier'>): string {
    return [p.quartier, p.commune, p.prefecture]
      .map((v) => (v ?? '').trim())
      .filter((v, i, tous) => v && tous.indexOf(v) === i)
      .join(' · ');
  }

  /**
   * A2 : « De garde maintenant ». Le clic demande aussi la position, pour
   * classer les plus proches d'abord ; sans elle, la liste reste par nom.
   */
  basculerGarde(): void {
    const actif = !this.deGardeSeulement();
    this.deGardeSeulement.set(actif);
    if (!actif || this.position() || typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => this.position.set({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      () => undefined,
      { maximumAge: 300_000, timeout: 10_000 },
    );
  }

  etatDe(ouverture: EtatOuvertureView): EtatAffiche {
    const garde = texteGarde(ouverture);
    if (garde) return { ...garde, ton: 'garde' };
    if (ouverture.ouvert === null) return { cle: 'PUBLIC.MAP.HOURS_UNKNOWN', ton: 'inconnu' };
    if (!ouverture.ouvert) return { cle: 'PUBLIC.MAP.CLOSED', ton: 'ferme' };
    if (ouverture.permanent) return { cle: 'PUBLIC.MAP.OPEN_ALWAYS', ton: 'ouvert' };
    if (ouverture.fermeA) return { cle: 'PUBLIC.MAP.OPEN_UNTIL', heure: ouverture.fermeA, ton: 'ouvert' };
    return { cle: 'PUBLIC.MAP.OPEN', ton: 'ouvert' };
  }
}
