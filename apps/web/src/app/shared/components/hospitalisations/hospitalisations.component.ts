// shared/components/hospitalisations — les patients hospitalises de
// l'etablissement : ceux qui attendent un lit, ceux qui sont installes (lot 7a,
// 2026-12-04).
//
// L'accueil et l'infirmier installent et transferent ; le medecin et la
// sage-femme decident la sortie, et voient d'abord leurs patients. Le nom et
// le lit, jamais le motif.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { EquipesSoinsComponent } from '../releve/equipes-soins.component';
import { Observable } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { MODES_SORTIE, type ApiResponse, type ChambrePlanView, type ModeSortie, type PlanLitsView, type SejourView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { messageDErreur } from '../../utils/erreur-http';
import { ErreurChargementComponent } from '../erreur-chargement/erreur-chargement.component';

/** Un lit libre, propose a l'installation ou au transfert. */
export interface LitPropose { id: string; code: string; libelle: string; genre: ChambrePlanView['genre'] }

@Component({
  selector: 'app-hospitalisations',
  standalone: true,
  imports: [DatePipe, DecimalPipe, EquipesSoinsComponent, FormsModule, MatButtonModule, RouterLink, TranslatePipe, ErreurChargementComponent],
  templateUrl: './hospitalisations.component.html',
  styleUrl: './hospitalisations.component.scss',
})
export class HospitalisationsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly hospi = inject(HospitalisationService);
  private readonly permissions = inject(PermissionsService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly modes = MODES_SORTIE;
  readonly sejours = signal<SejourView[]>([]);
  readonly chargement = signal(true);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  readonly enCours = signal(false);
  readonly estPraticien = computed(() => ['MEDECIN', 'SAGE_FEMME'].includes(this.auth.userRole() ?? ''));
  /** Lot 8a : le plan de soins, pour les soignants seulement (c'est du dossier medical). */
  /** Lot 8b : l'administrateur regle les heures des equipes de soins. */
  readonly estAdmin = computed(() => this.auth.userRole() === 'ADMIN_STRUCTURE');
  readonly estSoignant = computed(() => ['MEDECIN', 'SAGE_FEMME', 'INFIRMIER'].includes(this.auth.userRole() ?? ''));
  readonly peutInstaller = computed(() => {
    this.permissions.permissions();
    return ['AGENT_ACCUEIL', 'INFIRMIER', 'ADMIN_STRUCTURE'].includes(this.auth.userRole() ?? '') && this.permissions.peut('HOSPI_INSTALLER');
  });
  /** Lot 7b : l'accueil, la caisse et l'administrateur valident les sorties et notent les accords. */
  readonly peutValider = computed(() => ['AGENT_ACCUEIL', 'CAISSIER', 'ADMIN_STRUCTURE'].includes(this.auth.userRole() ?? ''));
  /** Le medecin voit d'abord ses patients. */
  readonly miens = signal(false);

  readonly aInstaller = computed(() => this.sejours().filter((s) => s.statut === 'A_INSTALLER'));
  readonly installes = computed(() => this.sejours().filter((s) => s.statut === 'EN_COURS'));
  readonly sortiesDecidees = computed(() => this.sejours().filter((s) => s.statut === 'SORTIE_DECIDEE'));

  // ── Le choix d'un lit ─────────────────────────────────────────────
  /** Le sejour pour lequel on choisit un lit, et pourquoi (installer ou transferer). */
  readonly choix = signal<{ sejour: SejourView; action: 'installer' | 'transferer' } | null>(null);
  readonly litsLibres = signal<LitPropose[]>([]);
  readonly idLit = signal('');
  readonly motifGenre = signal('');
  /** La chambre choisie est d'un autre genre que le patient : un motif est demande. */
  readonly autreGenre = computed(() => {
    const c = this.choix();
    const lit = this.litsLibres().find((l) => l.id === this.idLit());
    if (!c || !lit) return false;
    const sexe = c.sejour.patient.sexe.trim().toUpperCase();
    return (lit.genre === 'HOMMES' && sexe.startsWith('F')) || (lit.genre === 'FEMMES' && sexe.startsWith('M'));
  });

  // ── La sortie ─────────────────────────────────────────────────────
  readonly sortieDe = signal<string | null>(null);
  readonly modeSortie = signal<ModeSortie>('NORMALE');

  // ── Lot 7b : la validation de la sortie, l'accord de l'assureur ─────
  readonly aValider = signal<string | null>(null);
  readonly accordTelephone = signal('');
  readonly accordMotDePasse = signal('');
  readonly accordDe = signal<string | null>(null);
  readonly numeroAccord = signal('');
  readonly plafondAccord = signal<number | null>(null);

  ngOnInit(): void {
    this.permissions.charger();
    this.miens.set(this.estPraticien());
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreurChargement.set(null);
    this.hospi.lister(this.miens()).subscribe({
      next: (r) => { this.sejours.set(r.data ?? []); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
    });
  }

  basculerMiens(v: boolean): void {
    this.miens.set(v);
    this.charger();
  }

  libelleMode(m: string): string {
    return this.i18n.t(`HOSPI.MODE_${m}`);
  }

  ouvrirChoix(sejour: SejourView, action: 'installer' | 'transferer'): void {
    this.choix.set({ sejour, action });
    this.idLit.set('');
    this.motifGenre.set('');
    this.api.get<ApiResponse<PlanLitsView>>('/lits/plan').subscribe({
      next: (r) => {
        const libres: LitPropose[] = [];
        for (const s of r.data?.services ?? []) {
          for (const c of s.chambres) {
            for (const l of c.lits) {
              if (l.etat !== 'LIBRE' || l.occupant) continue;
              const genre = this.i18n.t(`ADMIN_STRUCTURE.CHAMBRES.GENRE_${c.genre}`);
              libres.push({ id: l.id, code: l.code, genre: c.genre, libelle: `${l.code} · ${c.categorie} · ${genre}${s.nom ? ' · ' + s.nom : ''}` });
            }
          }
        }
        this.litsLibres.set(libres);
      },
      error: () => this.litsLibres.set([]),
    });
  }

  peutValiderLit(): boolean {
    return !this.enCours() && !!this.idLit() && (!this.autreGenre() || this.motifGenre().trim().length >= 3);
  }

  validerLit(): void {
    const c = this.choix();
    if (!c || !this.peutValiderLit()) return;
    const dto = { idLit: this.idLit(), ...(this.autreGenre() ? { motifGenre: this.motifGenre().trim() } : {}) };
    const requete = c.action === 'installer' ? this.hospi.installer(c.sejour.id, dto) : this.hospi.transferer(c.sejour.id, dto);
    this.envoyer(requete, c.action === 'installer' ? 'HOSPI.INSTALLE' : 'HOSPI.TRANSFERE', () => this.choix.set(null));
  }

  ouvrirSortie(s: SejourView): void {
    this.sortieDe.set(s.id);
    this.modeSortie.set('NORMALE');
  }

  sortir(s: SejourView): void {
    this.envoyer(this.hospi.sortie(s.id, { modeSortie: this.modeSortie() }), 'HOSPI.SORTIE_FAITE', () => this.sortieDe.set(null));
  }

  ouvrirValidation(s: SejourView): void {
    this.aValider.set(s.id);
    this.accordTelephone.set('');
    this.accordMotDePasse.set('');
  }

  peutConfirmerSortie(s: SejourView): boolean {
    if (this.enCours()) return false;
    // Avec un reste a payer, l'administrateur saisit lui-meme son telephone et son mot de passe.
    return !s.resteAPayerGnf || (this.accordTelephone().trim().length >= 6 && this.accordMotDePasse().length > 0);
  }

  validerSortie(s: SejourView): void {
    if (!this.peutConfirmerSortie(s)) return;
    const dto = s.resteAPayerGnf ? { autorisation: { telephone: this.accordTelephone().trim(), motDePasse: this.accordMotDePasse() } } : {};
    this.envoyer(this.hospi.validerSortie(s.id, dto), 'HOSPI.SORTIE_VALIDEE', () => { this.aValider.set(null); this.accordMotDePasse.set(''); });
  }

  ouvrirAccord(s: SejourView): void {
    this.accordDe.set(s.id);
    this.numeroAccord.set('');
    this.plafondAccord.set(null);
  }

  noterAccord(s: SejourView): void {
    const plafond = this.plafondAccord();
    if (this.enCours() || this.numeroAccord().trim().length < 2) return;
    this.envoyer(this.hospi.noterAccord(s.id, { numero: this.numeroAccord().trim(), plafondGnf: plafond === null || (plafond as unknown) === '' ? null : plafond }),
      'HOSPI.ACCORD_NOTE', () => this.accordDe.set(null));
  }

  private envoyer(requete: Observable<ApiResponse<SejourView>>, message: string, apres: () => void): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    requete.subscribe({
      next: () => { this.enCours.set(false); apres(); this.toastr.success(this.i18n.t(message)); this.charger(); },
      error: (e) => {
        this.enCours.set(false);
        this.accordMotDePasse.set('');
        const r = e as { error?: { error?: string } };
        this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
