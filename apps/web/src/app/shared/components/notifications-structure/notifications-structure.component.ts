// shared/components/notifications-structure — ce que la structure recoit par
// courriel (lot B des parametres, 2026-12-15).
//
// Le responsable (directeur, titulaire, assureur) coche les avis qu'il veut :
// un message du public, une demande de rendez-vous, un ecart de caisse, le
// resume du stock du matin. La page ne propose que ce qui concerne son type
// de structure, et dit ou partent les courriels. Jamais de SMS.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { EvenementNotificationStructure, NotificationsStructureView } from '@baobaoheath/shared-types';

import { NotificationsStructureService } from '../../services/notifications-structure.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Le libelle et l'aide de chaque avis. */
export const LIBELLES_AVIS: Record<EvenementNotificationStructure, { label: string; aide: string }> = {
  messagesPublic: { label: 'PARAMETRES.NOTIFS.MESSAGES_PUBLIC', aide: 'PARAMETRES.NOTIFS.MESSAGES_PUBLIC_AIDE' },
  demandesRendezVous: { label: 'PARAMETRES.NOTIFS.DEMANDES_RENDEZ_VOUS', aide: 'PARAMETRES.NOTIFS.DEMANDES_RENDEZ_VOUS_AIDE' },
  ecartsCaisse: { label: 'PARAMETRES.NOTIFS.ECARTS_CAISSE', aide: 'PARAMETRES.NOTIFS.ECARTS_CAISSE_AIDE' },
  resumeStock: { label: 'PARAMETRES.NOTIFS.RESUME_STOCK', aide: 'PARAMETRES.NOTIFS.RESUME_STOCK_AIDE' },
};

@Component({
  selector: 'app-notifications-structure',
  standalone: true,
  imports: [MatButtonModule, TranslatePipe],
  templateUrl: './notifications-structure.component.html',
  styleUrl: './notifications-structure.component.scss',
})
export class NotificationsStructureComponent implements OnInit {
  private readonly service = inject(NotificationsStructureService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly libelles = LIBELLES_AVIS;
  readonly vue = signal<NotificationsStructureView | null>(null);
  readonly choix = signal<Partial<Record<EvenementNotificationStructure, boolean>>>({});
  readonly enCours = signal(false);
  readonly erreur = signal(false);

  /** Vrai des qu'une case differe de ce qui est enregistre. */
  readonly change = computed(() => {
    const v = this.vue();
    if (!v) return false;
    const c = this.choix();
    return v.evenements.some((e) => !!c[e] !== v.valeurs[e]);
  });

  ngOnInit(): void {
    this.service.lire().subscribe({
      next: (r) => this.afficher(r.data),
      error: () => this.erreur.set(true),
    });
  }

  private afficher(v: NotificationsStructureView | undefined): void {
    if (!v) return;
    this.vue.set(v);
    this.choix.set({ ...v.valeurs });
  }

  basculer(e: EvenementNotificationStructure, coche: boolean): void {
    this.choix.update((c) => ({ ...c, [e]: coche }));
  }

  enregistrer(): void {
    const v = this.vue();
    if (!v || !this.change() || this.enCours()) return;
    const dto = Object.fromEntries(v.evenements.map((e) => [e, !!this.choix()[e]]));
    this.enCours.set(true);
    this.service.modifier(dto).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.afficher(r.data);
        this.toastr.success(this.i18n.t('PARAMETRES.NOTIFS.ENREGISTRES'));
      },
      error: (e) => {
        this.enCours.set(false);
        const er = e as { error?: { error?: string; message?: string } };
        this.toastr.error(er?.error?.error ?? er?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
