// features/public/ecrire-structure — « Ecrire a la structure » (messagerie,
// lot 3, 2026-12-05).
//
// Le visiteur arrive ici depuis la carte des soins ou le QR code d'une
// structure, sans compte. Son message va dans la boite de la structure ; la
// reponse lui arrive par courriel. L'API borne les champs, limite les envois
// par adresse et par structure, et ecarte en silence ce que le champ piege
// attrape.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MESSAGE_STRUCTURE_LONGUEUR_MAX, type ApiResponse, type EcrireStructureDto, type StructureBoitePubliqueView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { PublicShellComponent } from '../../../shared/components/public-shell/public-shell.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

type Etat = 'chargement' | 'pret' | 'introuvable';
type Champ = 'nom' | 'email' | 'sujet' | 'message' | 'site';

@Component({
  selector: 'app-ecrire-structure',
  standalone: true,
  imports: [RouterLink, PublicShellComponent, TranslatePipe],
  templateUrl: './ecrire-structure.component.html',
  styleUrl: './ecrire-structure.component.scss',
})
export class EcrireStructureComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);

  readonly max = MESSAGE_STRUCTURE_LONGUEUR_MAX;
  readonly etat = signal<Etat>('chargement');
  readonly structure = signal<StructureBoitePubliqueView | null>(null);

  /** `site` est le champ piege : invisible, un humain le laisse vide. */
  readonly formulaire = signal<Record<Champ, string>>({ nom: '', email: '', sujet: '', message: '', site: '' });
  readonly enCours = signal(false);
  readonly envoye = signal(false);
  /** `null` : pas d'erreur ; vide : erreur sans message du serveur. */
  readonly erreur = signal<string | null>(null);

  /** Les memes bornes que l'API : un nom, une adresse, dix caracteres de message. */
  readonly peutEnvoyer = computed(() => {
    const f = this.formulaire();
    return !this.enCours()
      && f.nom.trim().length >= 2
      && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())
      && f.message.trim().length >= 10
      && f.message.length <= this.max;
  });

  private id = '';

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') ?? '';
    this.api.get<ApiResponse<StructureBoitePubliqueView>>(`/boite-structure/public/${encodeURIComponent(this.id)}`).subscribe({
      next: (r) => {
        this.structure.set(r.data ?? null);
        this.etat.set(r.data ? 'pret' : 'introuvable');
      },
      error: () => this.etat.set('introuvable'),
    });
  }

  saisir(champ: Champ, valeur: string): void {
    this.formulaire.update((f) => ({ ...f, [champ]: valeur }));
  }

  envoyer(): void {
    if (!this.peutEnvoyer()) return;
    const { nom, email, sujet, message, site } = this.formulaire();
    const corps: EcrireStructureDto = {
      nom: nom.trim(),
      email: email.trim(),
      message: message.trim(),
      ...(sujet.trim() ? { sujet: sujet.trim() } : {}),
      ...(site ? { site } : {}),
    };
    this.enCours.set(true);
    this.erreur.set(null);
    this.api.post(`/boite-structure/public/${encodeURIComponent(this.id)}`, corps).subscribe({
      next: () => {
        this.enCours.set(false);
        this.envoye.set(true);
        this.formulaire.set({ nom: '', email: '', sujet: '', message: '', site: '' });
      },
      error: (err: { error?: { error?: string } }) => {
        this.enCours.set(false);
        this.erreur.set(err?.error?.error ?? '');
      },
    });
  }
}
