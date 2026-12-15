// shared/components/appareils-personnel — les appareils connectes du
// personnel (lot C des parametres, 2026-12-15).
//
// Le responsable (directeur, titulaire, assureur) voit, membre par membre,
// les appareils ou son personnel est connecte. Il peut fermer une session, ou
// deconnecter un membre partout (apres confirmation) : un telephone perdu, un
// depart, un poste partage oublie ouvert. Ses propres appareils restent dans
// « Mon compte » : la page ne propose aucun bouton sur sa ligne.
import { Component, OnInit, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { filter } from 'rxjs';
import type { AppareilsMembreView, SessionAppareilView } from '@baobaoheath/shared-types';

import { AppareilsPersonnelService } from '../../services/appareils-personnel.service';
import { ConfirmDialogComponent, type ConfirmDialogData } from '../confirm-dialog/confirm-dialog.component';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

const SYSTEMES_MOBILES = ['Android', 'iOS'];

@Component({
  selector: 'app-appareils-personnel',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './appareils-personnel.component.html',
  styleUrl: './appareils-personnel.component.scss',
})
export class AppareilsPersonnelComponent implements OnInit {
  private readonly service = inject(AppareilsPersonnelService);
  private readonly dialog = inject(MatDialog);
  private readonly i18n = inject(I18nService);

  readonly membres = signal<AppareilsMembreView[]>([]);
  readonly chargement = signal(true);
  /** L'id de la session, ou du membre, en cours de fermeture. */
  readonly fermeture = signal<string | null>(null);
  readonly succes = signal('');
  readonly erreur = signal('');

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.service.lire().subscribe({
      next: (r) => {
        this.chargement.set(false);
        this.membres.set(r.data ?? []);
      },
      error: (e) => {
        this.chargement.set(false);
        this.erreur.set(this.message(e));
      },
    });
  }

  fermerSession(m: AppareilsMembreView, s: SessionAppareilView): void {
    if (m.soi || this.fermeture()) return;
    this.debut(s.id);
    this.service.fermerSession(s.id).subscribe({
      next: () => {
        this.fermeture.set(null);
        this.retirer(m.utilisateur.id, (x) => x.id !== s.id);
        this.succes.set(this.i18n.t('PARAMETRES.APPAREILS.SESSION_FERMEE', { nom: this.nom(m) }));
      },
      error: (e) => this.echec(e),
    });
  }

  deconnecterPartout(m: AppareilsMembreView): void {
    if (m.soi || this.fermeture()) return;
    const data: ConfirmDialogData = {
      titre: this.i18n.t('PARAMETRES.APPAREILS.PARTOUT'),
      texte: this.i18n.t('PARAMETRES.APPAREILS.PARTOUT_CONFIRM', { nom: this.nom(m) }),
      confirmer: this.i18n.t('PARAMETRES.APPAREILS.PARTOUT'),
      annuler: this.i18n.t('COMMON.CANCEL'),
      icone: 'pi-sign-out',
      danger: true,
    };
    this.dialog.open(ConfirmDialogComponent, { data, width: '420px', autoFocus: false })
      .afterClosed().pipe(filter((ok) => ok === true))
      .subscribe(() => {
        this.debut(m.utilisateur.id);
        this.service.deconnecter(m.utilisateur.id).subscribe({
          next: () => {
            this.fermeture.set(null);
            this.retirer(m.utilisateur.id, () => false);
            this.succes.set(this.i18n.t('PARAMETRES.APPAREILS.MEMBRE_DECONNECTE', { nom: this.nom(m) }));
          },
          error: (e) => this.echec(e),
        });
      });
  }

  nom(m: AppareilsMembreView): string {
    return `${m.utilisateur.prenom} ${m.utilisateur.nom}`.trim();
  }

  /** « Chrome sur Android », « Firefox », « Appareil inconnu ». */
  libelle(s: SessionAppareilView): string {
    if (s.navigateur && s.systeme) {
      return this.i18n.t('PROFIL_MODAL.APPAREILS_SUR', { navigateur: s.navigateur, systeme: s.systeme });
    }
    return s.navigateur ?? s.systeme ?? this.i18n.t('PROFIL_MODAL.APPAREILS_INCONNU');
  }

  icone(s: SessionAppareilView): string {
    return s.systeme && SYSTEMES_MOBILES.includes(s.systeme) ? 'pi pi-mobile' : 'pi pi-desktop';
  }

  date(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat(this.i18n.lang() === 'en' ? 'en-GB' : 'fr-FR', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(d);
  }

  private debut(id: string): void {
    this.fermeture.set(id);
    this.succes.set('');
    this.erreur.set('');
  }

  /** Garde les sessions retenues ; un membre sans session quitte la liste. */
  private retirer(idUtilisateur: string, garder: (s: SessionAppareilView) => boolean): void {
    this.membres.update((liste) => liste
      .map((m) => (m.utilisateur.id === idUtilisateur ? { ...m, sessions: m.sessions.filter(garder) } : m))
      .filter((m) => m.sessions.length > 0));
  }

  private echec(e: unknown): void {
    this.fermeture.set(null);
    // Deja fermee ailleurs : la liste se remet a jour.
    if ((e as { status?: number })?.status === 404) this.charger();
    this.erreur.set(this.message(e));
  }

  private message(e: unknown): string {
    const er = e as { error?: { error?: string; message?: string } };
    return er?.error?.error ?? er?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC');
  }
}
