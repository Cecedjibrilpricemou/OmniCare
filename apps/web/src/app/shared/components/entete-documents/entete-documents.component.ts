// shared/components/entete-documents — l'en-tete des documents imprimes (lot
// C des parametres, 2026-12-15).
//
// Le nom, le logo, les telephones et l'adresse viennent du profil de la
// structure. Le responsable ajoute, s'il le veut, une ligne sous le nom et
// une mention en pied de page. L'apercu suit la saisie, avant tout
// enregistrement ; la ligne « verifiable sur... » reste toujours.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { EnteteDocumentsView } from '@baobaoheath/shared-types';

import { EnteteDocumentsService } from '../../services/entete-documents.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { urlMedia } from '../../utils/url-media';

export const MAX_LIGNE_SOUS_NOM = 120;
export const MAX_MENTION_PIED = 160;

@Component({
  selector: 'app-entete-documents',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './entete-documents.component.html',
  styleUrl: './entete-documents.component.scss',
})
export class EnteteDocumentsComponent implements OnInit {
  private readonly service = inject(EnteteDocumentsService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly maxLigne = MAX_LIGNE_SOUS_NOM;
  readonly maxMention = MAX_MENTION_PIED;
  readonly vue = signal<EnteteDocumentsView | null>(null);
  readonly ligne = signal('');
  readonly mention = signal('');
  readonly enCours = signal(false);
  readonly erreur = signal(false);

  readonly change = computed(() => {
    const v = this.vue();
    return !!v && (this.ligne().trim() !== (v.ligneSousNom ?? '') || this.mention().trim() !== (v.mentionPied ?? ''));
  });
  readonly valide = computed(() => this.ligne().trim().length <= MAX_LIGNE_SOUS_NOM && this.mention().trim().length <= MAX_MENTION_PIED);

  /** Le pied de page sans la mention enregistree : la ligne de verification. */
  private readonly verification = computed(() => {
    const v = this.vue();
    if (!v) return '';
    const prefixe = v.mentionPied ? `${v.mentionPied} · ` : '';
    return prefixe && v.apercu.copyright.startsWith(prefixe) ? v.apercu.copyright.slice(prefixe.length) : v.apercu.copyright;
  });
  readonly logo = computed(() => urlMedia(this.vue()?.apercu.logoUrl ?? ''));
  /** Un logo qui ne s'affiche pas : l'apercu s'en passe. */
  readonly logoCasse = signal<string | null>(null);
  readonly coordonnees = computed(() => {
    const a = this.vue()?.apercu;
    return a ? [a.telephone, a.emailContact].filter(Boolean).join(' · ') : '';
  });
  /** Le pied de page tel qu'il s'imprimera avec la saisie en cours. */
  readonly piedApercu = computed(() => [this.mention().trim(), this.verification()].filter(Boolean).join(' · '));

  ngOnInit(): void {
    this.service.lire().subscribe({
      next: (r) => this.afficher(r.data),
      error: () => this.erreur.set(true),
    });
  }

  private afficher(v: EnteteDocumentsView | undefined): void {
    if (!v) return;
    this.vue.set(v);
    this.ligne.set(v.ligneSousNom ?? '');
    this.mention.set(v.mentionPied ?? '');
  }

  enregistrer(): void {
    if (!this.change() || !this.valide() || this.enCours()) return;
    this.enCours.set(true);
    this.service.modifier({
      ligneSousNom: this.ligne().trim() || null,
      mentionPied: this.mention().trim() || null,
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.afficher(r.data);
        this.toastr.success(this.i18n.t('PARAMETRES.ENTETE.ENREGISTREE'));
      },
      error: (e) => {
        this.enCours.set(false);
        const er = e as { error?: { error?: string; message?: string } };
        this.toastr.error(er?.error?.error ?? er?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
