// Les paiements en mode demo (2026-12-30) : l'etat de l'interrupteur, pour le
// bandeau de l'espace admin. Lu une fois par le super admin, remis a jour par
// la page Parametres a chaque enregistrement.
import { Injectable, inject, signal } from '@angular/core';
import { AdminService } from '../../core/services/admin.service';

@Injectable({ providedIn: 'root' })
export class PaiementsDemoService {
  private readonly admin = inject(AdminService);
  readonly actif = signal(false);

  charger(): void {
    this.admin.getParametres().subscribe({
      next: (r) => this.actif.set(r.data?.facturation?.modeDemo === true),
      // Illisible : pas de bandeau plutot qu'un faux bandeau.
      error: () => this.actif.set(false),
    });
  }
}
