// shared/components/profil-structure — le profil de la structure (2026-12-05).
//
// Une page pour toutes les structures : hopital, clinique, laboratoire,
// pharmacie, assurance. Son responsable y trouve :
//   - le logo (deplace depuis « Apparence », qui ne garde que les couleurs) ;
//   - le nom et le type, en lecture : le nom porte l'agrement, la plateforme
//     seule le change ;
//   - les coordonnees qu'il change : deux telephones, l'e-mail de contact,
//     l'adresse, le quartier, la commune ;
//   - pour une structure de soins, le numero d'urgence joignable 24 h/24
//     (2026-12-12), montre a ses patients qui signalent un signe d'urgence ;
//   - les numeros officiels, en lecture (ils vivent dans le dossier) ;
//   - son mot de passe, a cote, dans le meme onglet.
//
// Tous les champs sont des signaux : l'application est zoneless.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ToastrService } from 'ngx-toastr';
import type { ModifierProfilStructureDto, ProfilStructureView, TypeStructure } from '@baobaoheath/shared-types';

import { monogramme } from '../../utils/monogramme';
import { urlMedia } from '../../utils/url-media';
import { PaletteStructureService } from '../../services/palette-structure.service';
import { ProfilStructureService } from '../../services/profil-structure.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { ChangerMotDePasseComponent } from '../changer-mot-de-passe/changer-mot-de-passe.component';
import { DemandeNomStructureComponent } from './demande-nom/demande-nom.component';

/** Les champs que le responsable change, dans l'ordre du formulaire. */
export const CHAMPS_PROFIL = ['telephone', 'telephone2', 'telephoneUrgence', 'email', 'adresse', 'quartier', 'commune'] as const;
type Champ = (typeof CHAMPS_PROFIL)[number];

/** Les structures qui soignent : elles seules ont un numero d'urgence. */
export const TYPES_AVEC_URGENCE: readonly TypeStructure[] = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'];
const TELEPHONES: readonly Champ[] = ['telephone', 'telephone2', 'telephoneUrgence'];

@Component({
  selector: 'app-profil-structure',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, TranslatePipe, ChangerMotDePasseComponent, DemandeNomStructureComponent],
  templateUrl: './profil-structure.component.html',
  styleUrl: './profil-structure.component.scss',
})
export class ProfilStructureComponent implements OnInit {
  private service = inject(ProfilStructureService);
  private palette = inject(PaletteStructureService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  /** Les champs montres : sans numero d'urgence pour une pharmacie, un laboratoire ou une assurance. */
  readonly champs = computed(() => {
    const type = this.vue()?.type;
    return CHAMPS_PROFIL.filter((c) => c !== 'telephoneUrgence' || (!!type && TYPES_AVEC_URGENCE.includes(type)));
  });

  estTelephone(c: Champ): boolean {
    return TELEPHONES.includes(c);
  }

  readonly vue = signal<ProfilStructureView | null>(null);
  readonly isLoading = signal(true);
  /** La page refusee (un membre qui n'est pas le responsable). */
  readonly refusee = signal(false);
  readonly enCours = signal(false);

  /** Le formulaire : une valeur par champ, partie de la fiche. */
  readonly saisie = signal<Record<Champ, string>>(this.depuis(null));

  /** Rien n'a change : le bouton reste eteint. */
  readonly inchange = computed(() => {
    const v = this.vue();
    const s = this.saisie();
    return !v || CHAMPS_PROFIL.every((c) => s[c].trim() === (v[c] ?? ''));
  });

  readonly logo = computed(() => urlMedia(this.vue()?.logoUrl ?? ''));
  readonly initiales = computed(() => monogramme(this.vue()?.nom ?? ''));
  readonly envoiLogo = signal(false);
  /** Un logo introuvable : l'apercu montre les initiales, pas une image cassee. */
  readonly logoCasse = signal<string | null>(null);

  ngOnInit() {
    this.service.lire().subscribe({
      next: (r) => { this.poser(r.data ?? null); this.isLoading.set(false); },
      error: (err: { status?: number }) => {
        this.isLoading.set(false);
        if (err?.status === 403) { this.refusee.set(true); return; }
        this.erreur(err);
      },
    });
  }

  changer(champ: Champ, valeur: string) {
    this.saisie.update((s) => ({ ...s, [champ]: valeur }));
  }

  enregistrer() {
    const v = this.vue();
    if (!v || this.enCours() || this.inchange()) return;
    const s = this.saisie();
    // Seuls les champs changes partent ; un champ vide efface la valeur.
    const dto: ModifierProfilStructureDto = {};
    for (const c of CHAMPS_PROFIL) {
      const valeur = s[c].trim();
      if (valeur !== (v[c] ?? '')) dto[c] = valeur || null;
    }
    this.enCours.set(true);
    this.service.modifier(dto).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.poser(r.data ?? null);
        this.toastr.success(this.i18n.t('PROFIL_STRUCTURE.ENREGISTRE'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err) => { this.enCours.set(false); this.erreur(err); },
    });
  }

  /** Revenir a ce qui est enregistre. */
  annuler() {
    this.saisie.set(this.depuis(this.vue()));
  }

  choisirLogo(evenement: Event) {
    const champ = evenement.target as HTMLInputElement;
    const fichier = champ.files?.[0];
    champ.value = '';
    if (!fichier || this.envoiLogo()) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(fichier.type)) {
      this.toastr.error(this.i18n.t('APPARENCE.LOGO_ERR_TYPE'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    if (fichier.size > 3 * 1024 * 1024) {
      this.toastr.error(this.i18n.t('APPARENCE.LOGO_ERR_POIDS'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    this.envoiLogo.set(true);
    this.palette.televerserLogo(fichier).subscribe({
      next: (r) => {
        this.envoiLogo.set(false);
        this.nouveauLogo(r.data?.logoUrl ?? '');
        this.toastr.success(this.i18n.t('APPARENCE.LOGO_ENREGISTRE'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err) => { this.envoiLogo.set(false); this.erreur(err); },
    });
  }

  retirerLogo() {
    if (this.envoiLogo()) return;
    this.envoiLogo.set(true);
    this.palette.retirerLogo().subscribe({
      next: () => {
        this.envoiLogo.set(false);
        this.nouveauLogo('');
        this.toastr.success(this.i18n.t('APPARENCE.LOGO_RETIRE'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err) => { this.envoiLogo.set(false); this.erreur(err); },
    });
  }

  private nouveauLogo(logoUrl: string) {
    this.vue.update((v) => (v ? { ...v, logoUrl } : v));
  }

  private poser(v: ProfilStructureView | null) {
    this.vue.set(v);
    this.saisie.set(this.depuis(v));
  }

  private depuis(v: ProfilStructureView | null): Record<Champ, string> {
    return Object.fromEntries(CHAMPS_PROFIL.map((c) => [c, v?.[c] ?? ''])) as Record<Champ, string>;
  }

  private erreur(err: unknown) {
    const e = err as { status?: number; error?: { error?: string; message?: string } };
    if (e?.status === 0) {
      this.toastr.error(this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    this.toastr.error(
      e?.error?.error ?? e?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'),
      this.i18n.t('COMMON.ERROR_TITLE'),
    );
  }
}
