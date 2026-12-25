// features/laboratoire/ordonnance-papier — A1 (suite, 2026-12-25).
//
// Le patient arrive au laboratoire autonome avec une ordonnance papier. Le
// laborantin ou le directeur la saisit en trois etapes :
//   1. le patient : cherche, ou cree au comptoir (acces par e-mail s'il en a un) ;
//   2. l'ordonnance : medecin et date obligatoires, lieu et photo facultatifs ;
//   3. les examens : parmi ceux que le laboratoire realise, a ses prix.
// Ensuite, la demande suit le circuit habituel : la facture est deja a la caisse.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ToastrService } from 'ngx-toastr';
import { Subject, catchError, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';
import type { LignePlateauView, PatientRechercheView, Urgence } from '@baobaoheath/shared-types';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { GeographieService } from '../../../core/services/geographie.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { SuggestionsLieuxComponent } from '../../../shared/components/suggestions-lieux/suggestions-lieux.component';
import { RACINE_LABO } from '../../../core/navigation/racines';

type Etape = 1 | 2 | 3;

/** Au-dela de 90 jours, on previent sans bloquer : une ordonnance ancienne se discute. */
const ANCIENNE_APRES_JOURS = 90;
/** 10 Mo, comme le serveur. */
const TAILLE_MAX_PHOTO = 10 * 1024 * 1024;

/** AAAA-MM-JJ, a l'heure du poste. */
function jourLocal(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

@Component({
  selector: 'app-labo-ordonnance-papier',
  standalone: true,
  imports: [RouterLink, DatePipe, DecimalPipe, FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, TranslatePipe, SuggestionsLieuxComponent],
  templateUrl: './ordonnance-papier.component.html',
  styleUrl: './ordonnance-papier.component.scss',
})
export class LaboOrdonnancePapierComponent implements OnInit {
  readonly racine = inject(RACINE_LABO);
  readonly geo = inject(GeographieService);
  private labo = inject(LaboratoireService);
  private router = inject(Router);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  etape = signal<Etape>(1);
  readonly aujourdhui = jourLocal();

  // ── 1. Le patient ───────────────────────────────────────────────────
  recherche = '';
  resultats = signal<PatientRechercheView[]>([]);
  isSearching = signal(false);
  aCherche = signal(false);
  patient = signal<{ id: string; prenom: string; nom: string } | null>(null);
  private terme$ = new Subject<string>();

  creation = signal(false);
  isCreating = signal(false);
  nouveau = { prenom: '', nom: '', telephone: '', email: '', dateNaissance: '', sexe: 'M' as 'M' | 'F', prefecture: '', sousPrefecture: '' };
  /** Rendu une seule fois. `email` : vrai si les acces sont aussi partis par e-mail. */
  accesRemis = signal<{ nom: string; motDePasse: string; email: boolean } | null>(null);

  // ── 2. L'ordonnance ─────────────────────────────────────────────────
  ordonnance = { medecin: '', lieuExercice: '', dateOrdonnance: '' };
  photo = signal<File | null>(null);
  private dateChoisie = signal('');
  readonly ancienne = computed(() => {
    const v = this.dateChoisie();
    if (!v) return false;
    const jours = (new Date(this.aujourdhui).getTime() - new Date(v).getTime()) / 86_400_000;
    return jours > ANCIENNE_APRES_JOURS;
  });

  // ── 3. Les examens ──────────────────────────────────────────────────
  examens = signal<LignePlateauView[]>([]);
  plateauNonDeclare = signal(false);
  filtreExamens = signal('');
  coches = signal<Set<string>>(new Set());
  urgence: Urgence = 'ROUTINE';
  consignes = '';
  isSaving = signal(false);

  readonly examensVisibles = computed(() => {
    const f = this.filtreExamens().trim().toLocaleLowerCase('fr');
    const liste = this.examens();
    return f ? liste.filter((e) => e.libelle.toLocaleLowerCase('fr').includes(f) || e.codeLoinc.toLowerCase().includes(f)) : liste;
  });
  readonly total = computed(() => this.examens().filter((e) => this.coches().has(e.idExamen)).reduce((s, e) => s + (e.prixGnf ?? 0), 0));
  readonly sansPrix = computed(() => this.examens().some((e) => this.coches().has(e.idExamen) && e.prixGnf === null));

  ngOnInit() {
    this.terme$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap((q) => {
        if (q.trim().length < 3) { this.resultats.set([]); this.aCherche.set(false); return of(null); }
        this.isSearching.set(true);
        return this.labo.rechercherPatients(q.trim()).pipe(catchError(() => of({ success: false, data: [] as PatientRechercheView[] })));
      }),
    ).subscribe((r) => {
      if (!r) return;
      this.resultats.set(r.data ?? []);
      this.isSearching.set(false);
      this.aCherche.set(true);
    });

    this.labo.plateauTechnique().subscribe({
      next: (r) => {
        this.examens.set((r.data?.lignes ?? []).filter((l) => l.realise));
        this.plateauNonDeclare.set(r.data?.nonDeclare ?? false);
      },
      error: () => this.examens.set([]),
    });
  }

  onRecherche(v: string) { this.recherche = v; this.terme$.next(v); }

  choisirPatient(p: { id: string; prenom: string; nom: string }) {
    this.patient.set({ id: p.id, prenom: p.prenom, nom: p.nom });
    this.etape.set(2);
  }

  initiales(p: { prenom: string; nom: string }): string {
    return `${p.prenom.charAt(0)}${p.nom.charAt(0)}`.toUpperCase();
  }

  ouvrirCreation() {
    const q = this.recherche.trim();
    if (/^[0-9+\s-]{6,}$/.test(q)) this.nouveau.telephone = q;
    else if (q) this.nouveau.nom = q;
    this.creation.set(true);
  }

  peutCreer(): boolean {
    const n = this.nouveau;
    return !this.isCreating() && n.prenom.trim().length > 0 && n.nom.trim().length > 0
      && n.telephone.trim().length >= 6 && n.dateNaissance.length > 0 && n.prefecture.trim().length > 0;
  }

  creerPatient() {
    if (!this.peutCreer()) return;
    this.isCreating.set(true);
    const n = this.nouveau;
    this.labo.creerPatient({
      telephone: n.telephone.trim(), prenom: n.prenom.trim(), nom: n.nom.trim(), dateNaissance: n.dateNaissance,
      sexe: n.sexe, prefecture: n.prefecture.trim(), sousPrefecture: n.sousPrefecture.trim() || undefined, email: n.email.trim() || undefined,
    }).subscribe({
      next: (r) => {
        this.isCreating.set(false);
        const d = r.data;
        if (!d) return;
        this.creation.set(false);
        this.patient.set(d.patient);
        // Le mot de passe reste affiche jusqu'a ce que la personne dise l'avoir note.
        this.accesRemis.set({ nom: `${d.patient.prenom} ${d.patient.nom}`, motDePasse: d.motDePasseTemporaire, email: d.emailEnvoye });
      },
      error: (err) => {
        this.isCreating.set(false);
        this.toastr.error(err?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  fermerAcces() {
    this.accesRemis.set(null);
    this.etape.set(2);
  }

  // ── 2 ──
  changerDate(v: string) { this.ordonnance.dateOrdonnance = v; this.dateChoisie.set(v); }

  choisirPhoto(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    if (f && f.size > TAILLE_MAX_PHOTO) {
      this.toastr.error(this.i18n.t('LABO.PAPIER.PHOTO_TROP_GRANDE'));
      (ev.target as HTMLInputElement).value = '';
      return;
    }
    this.photo.set(f);
  }

  ordonnanceComplete(): boolean {
    const o = this.ordonnance;
    return o.medecin.trim().length >= 2 && !!o.dateOrdonnance && o.dateOrdonnance <= this.aujourdhui;
  }

  // ── 3 ──
  basculer(id: string) {
    const s = new Set(this.coches());
    if (s.has(id)) s.delete(id); else s.add(id);
    this.coches.set(s);
  }

  enregistrer() {
    const p = this.patient();
    if (!p || this.isSaving() || this.coches().size === 0 || !this.ordonnanceComplete()) return;
    this.isSaving.set(true);
    this.labo.creerOrdonnancePapier({
      idPatient: p.id,
      medecin: this.ordonnance.medecin.trim(),
      lieuExercice: this.ordonnance.lieuExercice.trim() || undefined,
      dateOrdonnance: this.ordonnance.dateOrdonnance,
      examens: [...this.coches()],
      urgence: this.urgence,
      consignesPatient: this.consignes.trim() || undefined,
    }).subscribe({
      next: (r) => {
        const d = r.data;
        if (!d) { this.isSaving.set(false); return; }
        const fichier = this.photo();
        if (!fichier) { this.terminer(d.id, d.numero); return; }
        // La demande existe : une photo refusee ne la defait pas, on le dit.
        this.labo.joindrePhotoOrdonnance(d.id, fichier).subscribe({
          next: () => this.terminer(d.id, d.numero),
          error: (err) => {
            this.toastr.warning(err?.error?.error ?? this.i18n.t('LABO.PAPIER.PHOTO_ECHEC'));
            this.terminer(d.id, d.numero);
          },
        });
      },
      error: (err) => {
        this.isSaving.set(false);
        this.toastr.error(err?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }

  private terminer(id: string, numero: string) {
    this.isSaving.set(false);
    this.toastr.success(this.i18n.t('LABO.PAPIER.ENREGISTREE', { numero }));
    this.router.navigate([this.racine + '/demandes', id]);
  }
}
