// Le changement de nom de la structure (2026-12-31), dans son profil.
//
// Le nom porte l'agrement : le responsable ne le change pas, il le demande a
// la plateforme, avec un objectif et une explication. Une seule demande en
// attente a la fois ; il en suit l'etat ici (en attente, acceptee, refusee
// avec la raison).
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ToastrService } from 'ngx-toastr';
import { OBJECTIFS_CHANGEMENT_NOM, type DemandeNomView, type ObjectifChangementNom } from '@baobaoheath/shared-types';

import { ProfilStructureService } from '../../../services/profil-structure.service';
import { I18nService } from '../../../services/i18n.service';
import { TranslatePipe } from '../../../pipes/translate.pipe';

export const EXPLICATION_MIN = 10;

@Component({
  selector: 'app-demande-nom-structure',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, TranslatePipe],
  templateUrl: './demande-nom.component.html',
  styleUrl: './demande-nom.component.scss',
})
export class DemandeNomStructureComponent implements OnInit {
  private readonly service = inject(ProfilStructureService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly nomActuel = input.required<string>();

  readonly objectifs = OBJECTIFS_CHANGEMENT_NOM;
  readonly derniere = signal<DemandeNomView | null>(null);
  readonly ouvert = signal(false);
  readonly enCours = signal(false);

  readonly nom = signal('');
  readonly objectif = signal<ObjectifChangementNom>('PHASE_TEST');
  readonly explication = signal('');

  readonly enAttente = computed(() => this.derniere()?.statut === 'EN_ATTENTE');

  readonly peutEnvoyer = computed(() => {
    const n = this.nom().trim().replace(/\s+/g, ' ');
    return !this.enCours()
      && n.length >= 2 && n.length <= 160
      && n.toLocaleLowerCase('fr') !== this.nomActuel().trim().toLocaleLowerCase('fr')
      && this.explication().trim().length >= EXPLICATION_MIN;
  });

  ngOnInit(): void {
    this.service.maDemandeNom().subscribe({
      next: (r) => this.derniere.set(r.data ?? null),
      // Sans l'etat, on laisse quand meme demander : l'API refusera un doublon.
      error: () => this.derniere.set(null),
    });
  }

  ouvrir(): void {
    this.nom.set('');
    this.objectif.set('PHASE_TEST');
    this.explication.set('');
    this.ouvert.set(true);
  }

  envoyer(): void {
    if (!this.peutEnvoyer()) return;
    this.enCours.set(true);
    this.service.demanderChangementNom({
      nomDemande: this.nom().trim(), objectif: this.objectif(), explication: this.explication().trim(),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.ouvert.set(false);
        this.derniere.set(r.data ?? null);
        this.toastr.success(this.i18n.t('NOM_STRUCTURE.ENVOYEE'));
      },
      error: (e) => {
        this.enCours.set(false);
        const err = e as { error?: { error?: string; message?: string } };
        this.toastr.error(err?.error?.error ?? err?.error?.message ?? this.i18n.t('NOM_STRUCTURE.ERR'));
      },
    });
  }
}
