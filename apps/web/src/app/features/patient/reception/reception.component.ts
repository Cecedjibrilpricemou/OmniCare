// La page ouverte par le QR code du bon de remise (EF-10-06, 2026-11-30).
//
// Le client scanne le bon avec l'appareil photo de son telephone : le lien
// ouvre cette page, apres connexion a son compte. Il dit « tout recu » ou
// « il y a un probleme ». Le serveur verifie que c'est bien lui le patient de
// la commande.
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import type { ReceptionView } from '@baobaoheath/shared-types';
import { CourseService } from '../../../core/services/course.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

@Component({
  selector: 'app-patient-reception',
  standalone: true,
  imports: [FormsModule, RouterLink, TranslatePipe],
  template: `
    <section class="bb-recep">
      <h1 class="bb-recep__titre">{{ 'PATIENT.RECEPTION.TITRE' | translate }}</h1>

      @if (!jeton) {
        <p class="bb-recep__erreur" role="alert">{{ 'PATIENT.RECEPTION.LIEN_INVALIDE' | translate }}</p>
      } @else if (resultat(); as r) {
        <div class="bb-recep__fin" role="status">
          <i class="pi" [class.pi-check-circle]="!r.problemeSignale" [class.pi-exclamation-circle]="r.problemeSignale" aria-hidden="true"></i>
          <p>{{ (r.problemeSignale ? 'PATIENT.RECEPTION.PROBLEME_OK' : (r.dejaConfirmee ? 'PATIENT.RECEPTION.DEJA' : 'PATIENT.RECEPTION.OK')) | translate: { numero: r.numeroCommande } }}</p>
        </div>
        <a class="bb-recep__btn" routerLink="/patient/commandes">{{ 'PATIENT.RECEPTION.MES_COMMANDES' | translate }}</a>
      } @else {
        <p class="bb-recep__aide">{{ 'PATIENT.RECEPTION.AIDE' | translate }}</p>

        @if (!probleme()) {
          <div class="bb-recep__actions">
            <button class="bb-recep__btn" type="button" data-action="tout-recu" (click)="envoyer('TOUT_RECU')" [disabled]="enCours()">
              <i class="pi pi-check" aria-hidden="true"></i> {{ 'PATIENT.RECEPTION.TOUT_RECU' | translate }}
            </button>
            <button class="bb-recep__btn bb-recep__btn--plat" type="button" data-action="probleme" (click)="probleme.set(true)" [disabled]="enCours()">
              {{ 'PATIENT.RECEPTION.PROBLEME' | translate }}
            </button>
          </div>
        } @else {
          <label class="bb-recep__label" for="recep-detail">{{ 'PATIENT.RECEPTION.DETAIL' | translate }}</label>
          <textarea id="recep-detail" class="bb-recep__champ" rows="3" maxlength="500"
                    [ngModel]="detail()" (ngModelChange)="detail.set($event)"
                    [placeholder]="'PATIENT.RECEPTION.DETAIL_EXEMPLE' | translate"></textarea>
          <div class="bb-recep__actions">
            <button class="bb-recep__btn bb-recep__btn--plat" type="button" (click)="probleme.set(false)" [disabled]="enCours()">
              {{ 'COMMON.CANCEL' | translate }}
            </button>
            <button class="bb-recep__btn" type="button" (click)="envoyer('PROBLEME')" [disabled]="enCours() || detail().trim().length < 5">
              {{ 'PATIENT.RECEPTION.SIGNALER' | translate }}
            </button>
          </div>
        }

        @if (erreur()) {
          <p class="bb-recep__erreur" role="alert">{{ erreur() }}</p>
        }
      }
    </section>
  `,
  styles: [`
    .bb-recep { max-width: 520px; margin: 24px auto; padding: 20px; display: grid; gap: 14px;
      background: var(--bb-surface-card); border: 1px solid var(--bb-border-light); border-radius: var(--bb-radius-lg); }
    .bb-recep__titre { margin: 0; font-size: 20px; font-weight: 800; color: var(--bb-text-primary); }
    .bb-recep__aide { margin: 0; color: var(--bb-text-secondary); }
    .bb-recep__actions { display: flex; flex-wrap: wrap; gap: 10px; }
    .bb-recep__btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px;
      padding: 0 18px; border: none; border-radius: var(--bb-radius-pill); cursor: pointer; font-weight: 700;
      color: #fff; background: var(--bb-primary); text-decoration: none; }
    .bb-recep__btn--plat { color: var(--bb-text-primary); background: var(--bb-surface-1); border: 1px solid var(--bb-border); }
    .bb-recep__btn:disabled { opacity: .55; cursor: not-allowed; }
    .bb-recep__label { font-size: 13px; font-weight: 700; color: var(--bb-text-secondary); }
    .bb-recep__champ { width: 100%; box-sizing: border-box; padding: 10px; font: inherit; color: var(--bb-text-primary);
      background: var(--bb-surface-0); border: 1px solid var(--bb-border); border-radius: var(--bb-radius); }
    .bb-recep__erreur { margin: 0; color: var(--bb-danger); }
    .bb-recep__fin { display: flex; gap: 10px; align-items: flex-start; color: var(--bb-text-primary);
      i { font-size: 22px; color: var(--bb-primary); } p { margin: 0; } }
  `],
})
export class PatientReceptionComponent {
  private route = inject(ActivatedRoute);
  private courses = inject(CourseService);
  private i18n = inject(I18nService);

  readonly jeton = this.route.snapshot.queryParamMap.get('j') ?? '';
  readonly probleme = signal(false);
  readonly detail = signal('');
  readonly enCours = signal(false);
  readonly erreur = signal('');
  readonly resultat = signal<ReceptionView | null>(null);

  envoyer(resultat: 'TOUT_RECU' | 'PROBLEME'): void {
    if (!this.jeton || this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set('');
    this.courses.confirmerReception({
      jeton: this.jeton,
      resultat,
      ...(resultat === 'PROBLEME' ? { detail: this.detail().trim() } : {}),
    }).subscribe({
      next: (r) => { this.enCours.set(false); this.resultat.set(r.data ?? null); },
      error: (err) => {
        this.enCours.set(false);
        const e = err as { error?: { error?: string; message?: string } };
        this.erreur.set(e?.error?.error ?? e?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
