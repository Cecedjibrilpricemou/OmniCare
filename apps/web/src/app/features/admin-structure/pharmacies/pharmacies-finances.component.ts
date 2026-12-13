// features/admin-structure/pharmacies — l'activite des pharmacies rattachees,
// dans la page des finances de la clinique (2026-12-13).
//
// Le directeur la voit, et le metier de l'accueil ou de la caisse qui a la
// delegation Finances : des totaux en lecture seule, jamais une vente
// detaillee, une ordonnance ou un client. Chaque consultation va au journal
// d'audit (cote API). Sans pharmacie rattachee, rien ne s'affiche.
import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import type { PharmacieRattacheeView } from '@baobaoheath/shared-types';

import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { ActivitePharmacieComponent } from './activite-pharmacie.component';

@Component({
  selector: 'app-pharmacies-finances',
  standalone: true,
  imports: [MatButtonModule, TranslatePipe, ActivitePharmacieComponent],
  styleUrl: '../finances/finances.component.scss',
  template: `
    @if (pharmacies().length) {
      <section class="bb-fin__bloc" data-role="pharmacies-finances" aria-labelledby="fin-pharmacies">
        <h2 id="fin-pharmacies" class="bb-fin__titre">{{ 'ACTIVITE_PHARMACIE.LISTE_TITRE' | translate }}</h2>
        <p class="bb-fin__muet">{{ 'ACTIVITE_PHARMACIE.LISTE_AIDE' | translate }}</p>
        @for (p of pharmacies(); track p.id) {
          <div class="bb-fin__bloc-tete">
            <strong>{{ p.nom }}</strong>
            <button matButton="outlined" type="button" data-action="activite" [attr.aria-expanded]="ouverte() === p.id" (click)="basculer(p.id)">
              {{ (ouverte() === p.id ? 'ACTIVITE_PHARMACIE.MASQUER' : 'ACTIVITE_PHARMACIE.VOIR') | translate }}
            </button>
          </div>
          @if (ouverte() === p.id) {
            <app-activite-pharmacie [idPharmacie]="p.id" />
          }
        }
      </section>
    }
  `,
})
export class PharmaciesFinancesComponent implements OnInit {
  private readonly admin = inject(AdminService);

  readonly pharmacies = signal<PharmacieRattacheeView[]>([]);
  /** Une seule activite ouverte a la fois : chaque ouverture est une lecture notee au journal. */
  readonly ouverte = signal<string | null>(null);

  ngOnInit(): void {
    // La liste n'empeche pas de lire les finances : son echec se tait.
    this.admin.pharmaciesSuivies().subscribe({ next: (r) => this.pharmacies.set(r.data ?? []), error: () => this.pharmacies.set([]) });
  }

  basculer(id: string): void {
    this.ouverte.update((v) => (v === id ? null : id));
  }
}
