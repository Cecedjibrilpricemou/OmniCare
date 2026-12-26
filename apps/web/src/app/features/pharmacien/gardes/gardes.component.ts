// features/pharmacien/gardes/gardes.component.ts
// A2 (2026-12-26) : les gardes de l'officine, declarees par son titulaire.
//
// La pharmacie decide seule de ses gardes. Pendant une garde, le public la
// voit ouverte, meme si ses horaires disent ferme. Le reste de l'equipe lit
// cette page pour renseigner les clients au telephone.
//
// Heures de Conakry (UTC) : `datetime-local` donne deja « AAAA-MM-JJTHH:MM »,
// le format de l'API, sans conversion de fuseau.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ToastrService } from 'ngx-toastr';
import type { GardePharmacieView, MesGardesView } from '@baobaoheath/shared-types';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { ConfirmDialogComponent, type ConfirmDialogData } from '../../../shared/components/confirm-dialog/confirm-dialog.component';

const HEURE_MS = 3_600_000;

/** « 2026-12-27T20:00 » depuis une date, a l'heure de Conakry (UTC). */
export function versChamp(d: Date): string {
  return d.toISOString().slice(0, 16);
}

/** Le prochain soir a 20 h (aujourd'hui si on est avant 20 h), jusqu'au lendemain 8 h. */
export function cetteNuit(maintenant: Date): { debut: string; fin: string } {
  const minuit = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  let debut = minuit + 20 * HEURE_MS;
  if (maintenant.getTime() >= debut) debut = Math.max(debut, Math.ceil(maintenant.getTime() / (15 * 60_000)) * 15 * 60_000);
  return { debut: versChamp(new Date(debut)), fin: versChamp(new Date(minuit + 32 * HEURE_MS)) };
}

/** Le prochain week-end : samedi 20 h jusqu'au lundi 8 h. */
export function ceWeekEnd(maintenant: Date): { debut: string; fin: string } {
  const minuit = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate());
  const jour = maintenant.getUTCDay();
  // Dimanche : le week-end en cours est presque fini, on prend le suivant.
  const jusquASamedi = jour === 6 ? 0 : (6 - jour + 7) % 7 || 7;
  const samedi = minuit + jusquASamedi * 24 * HEURE_MS;
  return { debut: versChamp(new Date(samedi + 20 * HEURE_MS)), fin: versChamp(new Date(samedi + 56 * HEURE_MS)) };
}

@Component({
  selector: 'app-pharmacien-gardes',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './gardes.component.html',
  styleUrl: './gardes.component.scss',
})
export class GardesComponent implements OnInit {
  private readonly service = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);
  private readonly dialog = inject(MatDialog);

  readonly chargement = signal(true);
  readonly vue = signal<MesGardesView | null>(null);
  readonly enCours = signal(false);

  readonly debut = signal('');
  readonly fin = signal('');
  /** La garde en cours de modification, ou null pour une nouvelle. */
  readonly enEdition = signal<string | null>(null);

  /** La garde a finir plus tot, et son motif. */
  readonly aFinir = signal<GardePharmacieView | null>(null);
  readonly motif = signal('');

  readonly dureeHeures = computed(() => {
    const d = Date.parse(this.debut() + ':00Z');
    const f = Date.parse(this.fin() + ':00Z');
    return Number.isNaN(d) || Number.isNaN(f) ? null : (f - d) / HEURE_MS;
  });

  /** Ce qui empeche d'enregistrer, a dire avant d'envoyer. */
  readonly erreur = computed<string | null>(() => {
    const h = this.dureeHeures();
    if (!this.debut() || !this.fin() || h === null) return null;
    if (h <= 0) return 'PHARMACIEN.GARDES.ERR_ORDRE';
    if (h > (this.vue()?.dureeMaxHeures ?? 72)) return 'PHARMACIEN.GARDES.ERR_DUREE';
    return null;
  });

  readonly valide = computed(() => !!this.debut() && !!this.fin() && this.erreur() === null);

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.service.getGardes().subscribe({
      next: (r) => {
        this.vue.set(r.data ?? null);
        this.chargement.set(false);
      },
      error: () => {
        this.chargement.set(false);
        this.toastr.error(this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }

  /** « Samedi 27/12 a 20:00 », a l'heure de Conakry. */
  quand(iso: string): string {
    const d = new Date(iso);
    const jj = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return this.i18n.t('PHARMACIEN.GARDES.QUAND', {
      jour: this.i18n.t('COMMON.DAYS.' + d.getUTCDay()),
      date: `${jj}/${mm}`,
      heure: iso.slice(11, 16),
    });
  }

  proposer(choix: 'nuit' | 'weekend'): void {
    const p = choix === 'nuit' ? cetteNuit(new Date()) : ceWeekEnd(new Date());
    this.debut.set(p.debut);
    this.fin.set(p.fin);
  }

  editer(g: GardePharmacieView): void {
    this.enEdition.set(g.id);
    this.debut.set(g.debut.slice(0, 16));
    this.fin.set(g.fin.slice(0, 16));
  }

  annulerEdition(): void {
    this.enEdition.set(null);
    this.debut.set('');
    this.fin.set('');
  }

  enregistrer(): void {
    if (!this.valide() || this.enCours()) return;
    const dto = { debut: this.debut(), fin: this.fin() };
    const id = this.enEdition();
    this.enCours.set(true);
    (id ? this.service.modifierGarde(id, dto) : this.service.declarerGarde(dto)).subscribe({
      next: () => {
        this.enCours.set(false);
        this.toastr.success(this.i18n.t(id ? 'PHARMACIEN.GARDES.MODIFIEE' : 'PHARMACIEN.GARDES.DECLAREE'));
        this.annulerEdition();
        this.charger();
      },
      error: (e: { error?: { message?: string } }) => {
        this.enCours.set(false);
        this.toastr.error(e.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }

  supprimer(g: GardePharmacieView): void {
    const data: ConfirmDialogData = {
      titre: this.i18n.t('PHARMACIEN.GARDES.SUPPRIMER_TITRE'),
      texte: this.i18n.t('PHARMACIEN.GARDES.SUPPRIMER_TEXTE', { debut: this.quand(g.debut) }),
      confirmer: this.i18n.t('PHARMACIEN.GARDES.SUPPRIMER'),
      annuler: this.i18n.t('COMMON.CANCEL'),
      icone: 'pi-trash',
      danger: true,
    };
    this.dialog.open(ConfirmDialogComponent, { data, width: '420px', autoFocus: false }).afterClosed().subscribe((ok) => {
      if (!ok) return;
      this.service.supprimerGarde(g.id).subscribe({
        next: () => {
          this.toastr.success(this.i18n.t('PHARMACIEN.GARDES.SUPPRIMEE'));
          if (this.enEdition() === g.id) this.annulerEdition();
          this.charger();
        },
        error: (e: { error?: { message?: string } }) =>
          this.toastr.error(e.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE')),
      });
    });
  }

  ouvrirFin(g: GardePharmacieView): void {
    this.aFinir.set(g);
    this.motif.set('');
  }

  finir(): void {
    const g = this.aFinir();
    if (!g || this.motif().trim().length < 5 || this.enCours()) return;
    this.enCours.set(true);
    this.service.finirGarde(g.id, this.motif().trim()).subscribe({
      next: () => {
        this.enCours.set(false);
        this.aFinir.set(null);
        this.toastr.success(this.i18n.t('PHARMACIEN.GARDES.FINIE'));
        this.charger();
      },
      error: (e: { error?: { message?: string } }) => {
        this.enCours.set(false);
        this.toastr.error(e.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }
}
