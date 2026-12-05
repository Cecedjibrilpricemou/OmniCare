import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import QRCode from 'qrcode';
import { lienQr } from '../../../shared/utils/lien-qr';
import { adresseDeLEspace } from '../../../core/espace/adresses-espaces';
import type { AdresseLivraisonView, CourseLivreurView, MotifEchecLivraison } from '@baobaoheath/shared-types';
import { CourseService } from '../../../core/services/course.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { jourEtHeure } from '../../../shared/utils/heure-livraison';

/** Une position toutes les vingt secondes suffit au client, et menage la batterie. */
export const ENVOI_POSITION_MS = 20_000;
/** Une course attribuee peut passer en livraison a tout moment : on relit la liste. */
const RELECTURE_MS = 60_000;

@Component({
  selector: 'app-livreur-mes-courses',
  standalone: true,
  imports: [CommonModule, DatePipe, TranslatePipe],
  templateUrl: './mes-courses.component.html',
  styleUrl: './mes-courses.component.scss',
})
export class LivreurMesCoursesComponent implements OnInit, OnDestroy {
  private readonly coursesService = inject(CourseService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly courses = signal<CourseLivreurView[]>([]);
  readonly qrCode = signal('');
  readonly qrImage = signal('');
  readonly qrError = signal(false);
  readonly chargement = signal(true);

  ngOnInit(): void {
    this.charger();
    this.relecture = setInterval(() => {
      if (this.courses().some((c) => c.statut === 'ATTRIBUEE' || c.statut === 'EN_COURS')) this.charger(true);
    }, RELECTURE_MS);
  }

  ngOnDestroy(): void {
    if (this.relecture) clearInterval(this.relecture);
    this.arreterPosition();
  }

  // ── Le partage de position pendant la livraison (EF-10-10) ──────────
  // Seulement tant qu'une course est en cours et que cet ecran est ouvert.
  // Le livreur le voit ecrit sur la course.
  readonly partage = signal<'inactif' | 'actif' | 'refuse' | 'indisponible'>('inactif');
  private relecture: ReturnType<typeof setInterval> | null = null;
  private surveillance: number | null = null;
  private courseSuivie: string | null = null;
  private dernierEnvoi = 0;

  private suivrePosition(): void {
    const enCours = this.courses().find((c) => c.statut === 'EN_COURS');
    if (!enCours) {
      this.arreterPosition();
      return;
    }
    if (this.courseSuivie !== enCours.id) this.dernierEnvoi = 0;
    this.courseSuivie = enCours.id;
    if (this.surveillance !== null) return;
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo) {
      this.partage.set('indisponible');
      return;
    }
    this.surveillance = geo.watchPosition(
      (p) => this.positionRecue(p.coords.latitude, p.coords.longitude),
      // 1 : refuse par le livreur ; 2 : position introuvable ; 3 (delai) : on reessaie.
      (e) => { if (e.code === 1) this.partage.set('refuse'); else if (e.code === 2) this.partage.set('indisponible'); },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
  }

  positionRecue(latitude: number, longitude: number, maintenant = Date.now()): void {
    if (!this.courseSuivie) return;
    this.partage.set('actif');
    if (maintenant - this.dernierEnvoi < ENVOI_POSITION_MS) return;
    this.dernierEnvoi = maintenant;
    this.coursesService.envoyerPosition(this.courseSuivie, { latitude, longitude }).subscribe({
      // La course a change (livree, echec) : la liste le dira.
      error: (err: { status?: number }) => { if (err?.status === 409) this.charger(true); },
    });
  }

  private arreterPosition(): void {
    if (this.surveillance !== null && typeof navigator !== 'undefined') navigator.geolocation?.clearWatch(this.surveillance);
    this.surveillance = null;
    this.courseSuivie = null;
    this.partage.set('inactif');
  }

  // ── L'echec d'une livraison (EF-10-08) ─────────────────────────────
  readonly motifsEchec: MotifEchecLivraison[] = ['ABSENT', 'INJOIGNABLE', 'REFUS', 'ADRESSE_INTROUVABLE', 'AUTRE'];
  readonly echecPour = signal<CourseLivreurView | null>(null);
  readonly motifEchec = signal<MotifEchecLivraison>('ABSENT');
  readonly detailEchec = signal('');
  readonly envoiEchec = signal(false);

  ouvrirEchec(course: CourseLivreurView): void {
    this.motifEchec.set('ABSENT');
    this.detailEchec.set('');
    this.echecPour.set(course);
  }

  peutSignalerEchec(): boolean {
    return !this.envoiEchec() && (this.motifEchec() !== 'AUTRE' || this.detailEchec().trim().length >= 5);
  }

  signalerEchec(): void {
    const course = this.echecPour();
    if (!course || !this.peutSignalerEchec()) return;
    this.envoiEchec.set(true);
    const detail = this.detailEchec().trim();
    this.coursesService.signalerEchec(course.id, { motif: this.motifEchec(), ...(detail ? { detail } : {}) }).subscribe({
      next: () => {
        this.envoiEchec.set(false);
        this.echecPour.set(null);
        this.toastr.info(this.i18n.t('LIVREUR.ECHEC.ENVOYE'));
        this.charger();
      },
      error: (error: unknown) => {
        this.envoiEchec.set(false);
        const response = error as { error?: { error?: string } };
        this.toastr.error(response?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  /** EF-10-09 : le jour et l'heure de livraison choisis par le patient. */
  quand(iso: string | Date): { jour: string; heure: string } {
    return jourEtHeure(iso, this.i18n.lang());
  }

  charger(silencieux = false): void {
    if (!silencieux) this.chargement.set(true);
    this.coursesService.mesCourses().subscribe({
      next: (response) => {
        const data = response.data;
        this.courses.set(data?.courses ?? []);
        this.qrCode.set(data?.qrCode ?? '');
        this.chargement.set(false);
        if (data?.qrCode && !silencieux) void this.genererQr(data.qrCode);
        this.suivrePosition();
      },
      error: (error: unknown) => {
        this.chargement.set(false);
        const response = error as { error?: { error?: string } };
        this.toastr.error(response?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  libelleStatut(statut: string): string {
    return this.i18n.t(`LIVREUR.STATUT_${statut}`);
  }

  /** « Kipé, Ratoma » : le quartier d'abord, c'est lui qui guide sur place. */
  lieuDe(a: AdresseLivraisonView): string {
    return [a.quartier, a.commune].filter((x): x is string => !!x?.trim()).join(', ');
  }

  /**
   * M3 : l'itineraire jusqu'au patient, quand il a donne sa position. Les
   * coordonnees sont des nombres venus de l'API : elles ne peuvent rien
   * injecter d'autre dans le lien.
   */
  lienItineraire(a: AdresseLivraisonView): string | null {
    if (!Number.isFinite(a.latitude) || !Number.isFinite(a.longitude)) return null;
    return `https://www.google.com/maps/dir/?api=1&destination=${a.latitude},${a.longitude}`;
  }

  private async genererQr(code: string): Promise<void> {
    this.qrError.set(false);
    try {
      // Le livreur est dans l'espace pro ; la page du QR est sur le site public,
      // la seule que le telephone d'un client sait ouvrir.
      this.qrImage.set(await QRCode.toDataURL(lienQr('livreur', code, adresseDeLEspace('front', window.location)), {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: { dark: '#000000', light: '#FFFFFF' },
      }));
    } catch {
      this.qrImage.set('');
      this.qrError.set(true);
    }
  }
}
