// Le super admin renomme directement une structure (2026-12-31). Comme une
// demande, le changement porte un objectif et une explication : il figure
// ensuite dans l'onglet des demandes de changement de nom, au journal aussi.
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import { OBJECTIFS_CHANGEMENT_NOM, type ObjectifChangementNom, type StructureAdminView } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

const EXPLICATION_MIN = 10;

/** Le meme nom, aux espaces et a la casse pres. */
function normaliser(nom: string): string {
  return nom.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

@Component({
  selector: 'app-renommer-structure-dialog',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './renommer-structure-dialog.component.html',
  styleUrl: './renommer-structure-dialog.component.scss',
})
export class RenommerStructureDialogComponent {
  private readonly admin = inject(AdminService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly structure = input.required<StructureAdminView>();
  readonly fermer = output<void>();
  readonly renommee = output<{ id: string; nom: string }>();

  readonly objectifs = OBJECTIFS_CHANGEMENT_NOM;
  readonly nom = signal('');
  readonly objectif = signal<ObjectifChangementNom>('PHASE_TEST');
  readonly explication = signal('');
  readonly enCours = signal(false);

  readonly peutEnvoyer = computed(() => {
    const nom = this.nom().trim();
    return !this.enCours()
      && nom.length >= 2 && nom.length <= 160
      && normaliser(nom) !== normaliser(this.structure().nom)
      && this.explication().trim().length >= EXPLICATION_MIN;
  });

  champ(evenement: Event): string {
    return (evenement.target as HTMLInputElement).value;
  }

  choisirObjectif(evenement: Event) {
    this.objectif.set(this.champ(evenement) as ObjectifChangementNom);
  }

  envoyer() {
    if (!this.peutEnvoyer()) return;
    const id = this.structure().id;
    const nom = this.nom().trim().replace(/\s+/g, ' ');
    this.enCours.set(true);
    this.admin.renommerStructure(id, { nom, objectif: this.objectif(), explication: this.explication().trim() }).subscribe({
      next: () => {
        this.enCours.set(false);
        this.toastr.success(this.i18n.t('NOM_STRUCTURE.ADMIN.RENOMMEE'));
        this.renommee.emit({ id, nom });
      },
      error: (err: { error?: { error?: string; message?: string } }) => {
        this.enCours.set(false);
        this.toastr.error(err?.error?.error ?? err?.error?.message ?? this.i18n.t('NOM_STRUCTURE.ADMIN.ERR'));
      },
    });
  }
}
