// shared/components/boite-structure — la boite de la structure (messagerie,
// lot 3, 2026-12-05).
//
// Ce que le public ecrit a la structure, depuis la carte des soins ou son QR
// code. Une liste a gauche, le message ouvert a droite, avec ses reponses.
// Ouvrir un message le marque lu. La reponse part par courriel au visiteur,
// au nom de la structure, et reste ici sous le message.
//
// En tete, le QR code « Ecrivez-nous » de la structure, a imprimer pour
// l'accueil. Il mene au site public, quel que soit l'espace ou on l'affiche.
//
// Lot 4 : l'adresse de courriel de la structure sur la plateforme, quand elle
// en distribue. Un courriel qui y arrive entre ici aussi ; le responsable
// peut la changer une fois.
//
// Le texte vient d'un visiteur inconnu : il s'affiche en texte brut (Angular
// l'echappe), jamais en HTML.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ToastrService } from 'ngx-toastr';
import QRCode from 'qrcode';
import { MESSAGE_STRUCTURE_LONGUEUR_MAX, type FiltreMessagesContact, type MessageStructureView, type PageBoiteStructureView } from '@baobaoheath/shared-types';

import { adresseDeLEspace } from '../../../core/espace/adresses-espaces';
import { BoiteStructureService } from '../../services/boite-structure.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { lienQr } from '../../utils/lien-qr';

@Component({
  selector: 'app-boite-structure',
  standalone: true,
  imports: [DatePipe, TranslatePipe],
  templateUrl: './boite-structure.component.html',
  styleUrl: './boite-structure.component.scss',
})
export class BoiteStructureComponent implements OnInit {
  private readonly boite = inject(BoiteStructureService);
  private readonly i18n = inject(I18nService);
  private readonly toastr = inject(ToastrService);

  readonly filtres: FiltreMessagesContact[] = ['NON_LUS', 'TOUS', 'ARCHIVES'];
  readonly max = MESSAGE_STRUCTURE_LONGUEUR_MAX;

  // On ouvre sur tout ce qui n'est pas archive : un message lu reste a
  // traiter tant qu'on ne l'a pas range.
  readonly filtre = signal<FiltreMessagesContact>('TOUS');
  readonly page = signal(1);
  readonly messages = signal<MessageStructureView[]>([]);
  readonly structure = signal<PageBoiteStructureView['structure'] | null>(null);
  readonly nonLus = signal(0);
  readonly totalPages = signal(0);
  readonly chargement = signal(true);
  readonly erreur = signal('');
  readonly ouvert = signal<MessageStructureView | null>(null);

  readonly reponse = signal('');
  readonly envoi = signal(false);
  readonly peutRepondre = computed(() => !this.envoi() && this.reponse().trim().length > 0 && this.reponse().length <= this.max);

  /** Le lien du QR : la page publique de la structure, sur le site des patients. */
  readonly lien = computed(() => {
    const s = this.structure();
    return s ? lienQr('structure', s.id, adresseDeLEspace('front', window.location)) : '';
  });
  readonly qrImage = signal('');

  /** Lot 4 : la nouvelle adresse, la partie avant l'arobase. */
  readonly nouvelleAdresse = signal('');
  readonly changementAdresse = signal(false);
  readonly domaine = computed(() => this.structure()?.adresseBoite?.split('@')[1] ?? '');
  readonly adresseValide = computed(() => /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(this.nouvelleAdresse().trim().toLowerCase())
    && !this.nouvelleAdresse().includes('--'));

  ngOnInit(): void {
    this.charger();
  }

  choisirFiltre(f: FiltreMessagesContact): void {
    this.filtre.set(f);
    this.ouvert.set(null);
    this.charger();
  }

  charger(page = 1): void {
    this.page.set(page);
    this.chargement.set(true);
    this.erreur.set('');
    this.boite.lister(this.filtre(), page).subscribe({
      next: (res) => {
        const d = res.data;
        const avant = this.structure()?.id;
        this.structure.set(d?.structure ?? null);
        this.messages.set(d?.messages ?? []);
        this.nonLus.set(d?.nonLus ?? 0);
        this.totalPages.set(d?.meta?.totalPages ?? 0);
        this.chargement.set(false);
        if (d?.structure && d.structure.id !== avant) void this.dessinerQr();
      },
      error: (err) => {
        this.chargement.set(false);
        this.erreur.set(this.messageDe(err));
      },
    });
  }

  private async dessinerQr(): Promise<void> {
    try {
      this.qrImage.set(await QRCode.toDataURL(this.lien(), { width: 320, margin: 2, errorCorrectionLevel: 'Q' }));
    } catch {
      this.qrImage.set('');
    }
  }

  ouvrir(m: MessageStructureView): void {
    this.ouvert.set(m);
    this.reponse.set('');
    if (m.luLe) return;
    this.boite.lire(m.id).subscribe({
      next: (res) => {
        if (!res.data) return;
        this.remplacer(res.data);
        this.nonLus.update((n) => Math.max(0, n - 1));
      },
      error: (err) => this.toastr.error(this.messageDe(err)),
    });
  }

  changerAdresse(): void {
    if (!this.adresseValide() || this.changementAdresse()) return;
    this.changementAdresse.set(true);
    this.boite.changerAdresse(this.nouvelleAdresse().trim().toLowerCase()).subscribe({
      next: (res) => {
        this.changementAdresse.set(false);
        this.nouvelleAdresse.set('');
        this.structure.update((s) => (s ? { ...s, adresseBoite: res.data?.adresse ?? s.adresseBoite, adresseModifiable: false } : s));
        this.toastr.success(this.i18n.t('BOITE_STRUCTURE.ADRESSE_OK'));
      },
      error: (err) => {
        this.changementAdresse.set(false);
        this.toastr.error(this.messageDe(err));
      },
    });
  }

  repondre(): void {
    const m = this.ouvert();
    if (!m || !this.peutRepondre()) return;
    this.envoi.set(true);
    this.boite.repondre(m.id, this.reponse().trim()).subscribe({
      next: (res) => {
        this.envoi.set(false);
        this.reponse.set('');
        if (res.data) this.remplacer(res.data);
        this.toastr.success(this.i18n.t('BOITE_STRUCTURE.REPONSE_OK'));
      },
      error: (err) => {
        this.envoi.set(false);
        this.toastr.error(this.messageDe(err));
      },
    });
  }

  marquerNonLu(): void {
    const m = this.ouvert();
    if (!m) return;
    this.boite.modifier(m.id, { lu: false }).subscribe({
      next: () => {
        this.ouvert.set(null);
        this.charger(this.page());
      },
      error: (err) => this.toastr.error(this.messageDe(err)),
    });
  }

  basculerArchive(): void {
    const m = this.ouvert();
    if (!m) return;
    const archiver = m.archiveLe === null;
    this.boite.modifier(m.id, { archive: archiver }).subscribe({
      next: () => {
        this.toastr.success(this.i18n.t(archiver ? 'BOITE_STRUCTURE.ARCHIVE_OK' : 'BOITE_STRUCTURE.DESARCHIVE_OK'));
        this.ouvert.set(null);
        this.charger(this.page());
      },
      error: (err) => this.toastr.error(this.messageDe(err)),
    });
  }

  private remplacer(m: MessageStructureView): void {
    this.messages.update((l) => l.map((x) => (x.id === m.id ? m : x)));
    if (this.ouvert()?.id === m.id) this.ouvert.set(m);
  }

  private messageDe(err: unknown): string {
    const e = err as { error?: { error?: string; message?: string } };
    return e?.error?.error ?? e?.error?.message ?? this.i18n.t('BOITE_STRUCTURE.ERR');
  }
}
