// Le bandeau « Mode demo » de l'espace admin (2026-12-30) : tant que les
// paiements sont en mode demo, le super admin le voit en haut de chaque page.
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { PaiementsDemoService } from '../../services/paiements-demo.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-bandeau-paiements-demo',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  template: `
    @if (demo.actif()) {
      <div class="bb-demo" role="status" data-test="bandeau-paiements-demo">
        <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
        <span>{{ 'ADMIN.PAIEMENTS_DEMO.BANDEAU' | translate }}</span>
        <a routerLink="/admin/settings">{{ 'ADMIN.PAIEMENTS_DEMO.LIEN' | translate }}</a>
      </div>
    }
  `,
  styles: [`
    .bb-demo {
      display: flex; align-items: center; gap: .5rem; flex-wrap: wrap;
      padding: .5rem 1rem;
      background: var(--bb-warning-bg); color: var(--bb-warning);
      border-bottom: 1px solid var(--bb-warning-border);
      font-weight: 600;
    }
    .bb-demo a { color: inherit; text-decoration: underline; font-weight: 500; }
  `],
})
export class BandeauPaiementsDemoComponent {
  readonly demo = inject(PaiementsDemoService);

  constructor() {
    if (inject(AuthService).currentUser()?.role === 'SUPER_ADMIN') this.demo.charger();
  }
}
