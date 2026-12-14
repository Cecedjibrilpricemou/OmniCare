// shared/components/erreur-chargement — A2 (2026-12-14).
//
// Ce qu'un ecran montre quand son chargement n'a pas abouti, a la place
// d'une liste vide qui laissait croire qu'il n'y avait rien : le message, et
// un bouton pour reessayer sans recharger toute la page.
import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-erreur-chargement',
  standalone: true,
  imports: [MatButtonModule, TranslatePipe],
  template: `
    <div class="bb-erreur-chargement" role="alert" data-role="erreur-chargement">
      <i class="pi pi-exclamation-circle bb-erreur-chargement__icone" aria-hidden="true"></i>
      <p class="bb-erreur-chargement__texte">{{ message() }}</p>
      <button matButton="outlined" type="button" data-action="reessayer" (click)="reessayer.emit()">
        <i class="pi pi-refresh" aria-hidden="true"></i> {{ 'COMMON.REESSAYER' | translate }}
      </button>
    </div>
  `,
  styles: [`
    .bb-erreur-chargement {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      margin: 16px 0;
      padding: 28px 20px;
      text-align: center;
      border: 1px solid var(--bb-danger-border);
      border-radius: 12px;
      background: var(--bb-danger-bg);
    }
    .bb-erreur-chargement__icone {
      font-size: 28px;
      color: var(--bb-danger);
    }
    .bb-erreur-chargement__texte {
      margin: 0;
      max-width: 420px;
      font-size: 14px;
      line-height: 1.5;
      color: var(--bb-text-primary);
    }
  `],
})
export class ErreurChargementComponent {
  readonly message = input.required<string>();
  readonly reessayer = output<void>();
}
