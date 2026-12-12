// shared/components/appel — lot M7 (2026-12-06) : la fenetre d'appel, posee
// une fois a la racine de l'application. Un appel entrant sonne donc sur
// n'importe quelle page de l'espace ; un appel en cours continue quand on
// change de page.
//
//   - entrant : qui appelle, « Refuser » et « Decrocher » ;
//   - sortant : « Ca sonne... », « Raccrocher » (et son image, en video) ;
//   - en cours : l'image de l'autre en grand, la sienne en petit (ou leurs
//     photos, en audio), le chrono, le micro, la camera, « Raccrocher ».
//
// Lot T4 (2026-12-12) : l'appel d'une seance en ligne. « Audio seul » quand
// la connexion est faible. Chez le medecin, la fenetre se range sur le cote
// pour laisser voir la fiche ; il peut l'agrandir.
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';

import { AppelService } from '../../services/appel.service';
import { AuthService } from '../../../core/services/auth.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { AvatarComponent } from '../avatar/avatar.component';

@Component({
  selector: 'app-appel',
  standalone: true,
  imports: [TranslatePipe, AvatarComponent],
  templateUrl: './appel.component.html',
  styleUrl: './appel.component.scss',
})
export class AppelComponent implements OnDestroy {
  readonly service = inject(AppelService);
  readonly appel = this.service.appel;
  private auth = inject(AuthService);

  /** Lot T4 : le medecin agrandit la fenetre d'une seance, ou la range a cote de la fiche. */
  readonly agrandie = signal(false);
  /** Lot T4 : une seance en ligne, vue du medecin : la fenetre laisse voir la fiche. */
  readonly rangee = computed(() => {
    const a = this.appel();
    return !!a?.idRendezVous && this.auth.userRole() !== 'PATIENT' && !this.agrandie();
  });

  /** L'image de l'autre est arrivee : on la montre en grand. */
  readonly imageDistante = computed(() => {
    const a = this.appel();
    return !!a?.video && a.etat === 'en_cours' && (this.service.fluxDistant()?.getVideoTracks().length ?? 0) > 0;
  });
  /** Sa propre image : en video, des qu'on a la camera. */
  readonly imageLocale = computed(() => !!this.appel()?.video && (this.service.fluxLocal()?.getVideoTracks().length ?? 0) > 0);

  readonly libelleEtat = computed(() => {
    const a = this.appel();
    if (!a) return '';
    if (a.etat === 'en_cours') return '';
    if (a.sens === 'entrant' && a.etat === 'sonne') return a.video ? 'MESSAGERIE.APPEL.ENTRANT_VIDEO' : 'MESSAGERIE.APPEL.ENTRANT_AUDIO';
    if (a.etat === 'sonne') return 'MESSAGERIE.APPEL.SONNE';
    if (a.etat === 'connexion') return 'MESSAGERIE.APPEL.CONNEXION';
    return 'MESSAGERIE.APPEL.APPEL';
  });

  /** Lot T4 : le medecin (ou la sage-femme), pas le patient. */
  estSoignant(): boolean {
    return this.auth.userRole() !== 'PATIENT';
  }

  constructor() {
    this.service.ecouter();
  }

  ngOnDestroy(): void {
    // Deconnexion : l'appel s'arrete avec la session.
    this.service.raccrocher();
  }

  initiales(prenom: string, nom: string): string {
    return `${prenom.charAt(0)}${nom.charAt(0)}`.toUpperCase();
  }

  /** « 0:07 », « 12:34 », « 1:02:03 ». */
  chrono(s: number): string {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  }
}
