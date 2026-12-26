// shared/components/documents-medicaux — les documents signes par le medecin
// ou la sage-femme (A3) : compte rendu de sortie d'une hospitalisation,
// certificat medical, arret de travail. Signe a l'enregistrement, jamais
// reecrit : une erreur s'annule avec un motif, puis on en signe un autre.
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { CreerDocumentMedicalDto, DocumentMedicalView, TypeDocumentMedical } from '@baobaoheath/shared-types';
import { ContexteDocument, DocumentsMedicauxService } from '../../../core/services/documents-medicaux.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';

/** Aujourd'hui, AAAA-MM-JJ (heure locale). */
export function aujourdhui(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Nombre de jours d'un arret, bornes comprises ; 0 si les dates sont invalides. */
export function joursArret(debut: string, fin: string): number {
  const a = Date.parse(`${debut}T00:00:00Z`), b = Date.parse(`${fin}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

@Component({
  selector: 'app-documents-medicaux',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './documents-medicaux.component.html',
  styleUrl: './documents-medicaux.component.scss',
})
export class DocumentsMedicauxComponent implements OnInit {
  private readonly service = inject(DocumentsMedicauxService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  /** Une hospitalisation (compte rendu de sortie possible) ou une consultation. */
  readonly idSejour = input<string>();
  readonly idConsultation = input<string>();
  /** La sortie est decidee : le compte rendu de sortie peut s'ecrire. */
  readonly sortieDecidee = input(false);

  readonly documents = signal<DocumentMedicalView[]>([]);
  readonly chargement = signal(true);
  readonly enCours = signal(false);

  readonly formulaire = signal(false);
  readonly type = signal<TypeDocumentMedical>('CERTIFICAT_MEDICAL');
  readonly contenu = signal('');
  readonly diagnostic = signal('');
  readonly traitement = signal('');
  readonly suivi = signal('');
  readonly dateDebut = signal(aujourdhui());
  readonly dateFin = signal(aujourdhui());

  readonly aAnnuler = signal<string | null>(null);
  readonly motif = signal('');

  /** Les types proposes : le compte rendu de sortie, seulement pour une hospitalisation. */
  readonly types = computed<TypeDocumentMedical[]>(() => {
    const t: TypeDocumentMedical[] = ['CERTIFICAT_MEDICAL', 'ARRET_TRAVAIL'];
    if (this.idSejour()) t.unshift('COMPTE_RENDU_SORTIE');
    return t;
  });

  /** Un compte rendu de sortie actif existe deja. */
  readonly compteRenduSigne = computed(() => this.documents().some((d) => d.type === 'COMPTE_RENDU_SORTIE' && !d.annule));

  readonly jours = computed(() => joursArret(this.dateDebut(), this.dateFin()));

  readonly valide = computed(() => {
    if (this.contenu().trim().length < 5) return false;
    if (this.type() === 'ARRET_TRAVAIL') return this.jours() >= 1 && this.jours() <= 90;
    if (this.type() === 'COMPTE_RENDU_SORTIE') return this.sortieDecidee() && !this.compteRenduSigne();
    return true;
  });

  private contexte(): ContexteDocument | null {
    const s = this.idSejour(); if (s) return { idSejour: s };
    const c = this.idConsultation(); if (c) return { idConsultation: c };
    return null;
  }

  ngOnInit(): void { this.charger(); }

  charger(): void {
    const ctx = this.contexte();
    if (!ctx) { this.chargement.set(false); return; }
    this.service.documentsDu(ctx).subscribe({
      next: (r) => { this.documents.set(r.data ?? []); this.chargement.set(false); },
      error: () => this.chargement.set(false),
    });
  }

  ouvrirFormulaire(type: TypeDocumentMedical): void {
    this.type.set(type);
    this.contenu.set(''); this.diagnostic.set(''); this.traitement.set(''); this.suivi.set('');
    this.dateDebut.set(aujourdhui()); this.dateFin.set(aujourdhui());
    this.formulaire.set(true);
  }

  signer(): void {
    const ctx = this.contexte();
    if (!ctx || !this.valide() || this.enCours()) return;
    const dto: CreerDocumentMedicalDto = { type: this.type(), ...ctx, contenu: this.contenu().trim() };
    if (this.type() === 'COMPTE_RENDU_SORTIE') {
      if (this.diagnostic().trim()) dto.diagnostic = this.diagnostic().trim();
      if (this.traitement().trim()) dto.traitement = this.traitement().trim();
      if (this.suivi().trim()) dto.suivi = this.suivi().trim();
    }
    if (this.type() === 'ARRET_TRAVAIL') { dto.dateDebut = this.dateDebut(); dto.dateFin = this.dateFin(); }
    this.enCours.set(true);
    this.service.creer(dto).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.documents.update((l) => [r.data!, ...l]);
        this.formulaire.set(false);
        this.toastr.success(this.i18n.t('DOCUMENTS.SIGNE'));
      },
      error: (e) => { this.enCours.set(false); this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR')); },
    });
  }

  annuler(d: DocumentMedicalView): void {
    const motif = this.motif().trim();
    if (motif.length < 5 || this.enCours()) return;
    this.enCours.set(true);
    this.service.annuler(d.id, motif).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.documents.update((l) => l.map((x) => (x.id === d.id ? r.data! : x)));
        this.aAnnuler.set(null);
        this.toastr.success(this.i18n.t('DOCUMENTS.ANNULE'));
      },
      error: (e) => { this.enCours.set(false); this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR')); },
    });
  }

  imprimer(d: DocumentMedicalView): void { this.service.ouvrir(d.id); }
}
