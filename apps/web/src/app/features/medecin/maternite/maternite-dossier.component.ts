// features/medecin/maternite — un dossier de grossesse (A4) : les visites
// prenatales et leurs alertes, une nouvelle visite, puis l'accouchement (ou
// une interruption avec un motif).
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type {
  AjouterVisitePrenataleDto, ApiResponse, GrossesseView, IssueNaissance, ModeAccouchement, SexeNaissance,
} from '@baobaoheath/shared-types';
import { MaterniteService } from '../../../core/services/maternite.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

export type EnfantSaisi = { sexe: SexeNaissance; poidsGrammes: number | null; apgar1: number | null; apgar5: number | null; issue: IssueNaissance };

/** Un nombre saisi, ou rien. */
function nombre(v: number | null | undefined | ''): number | undefined {
  return v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v);
}

/** La visite a envoyer : seulement ce qui est rempli. */
export function visiteAEnvoyer(s: { poidsKg: number | null; ts: number | null; td: number | null; hu: number | null; bcf: number | null; observations: string; prochaine: string }): AjouterVisitePrenataleDto {
  const dto: AjouterVisitePrenataleDto = {};
  const poids = nombre(s.poidsKg); if (poids !== undefined) dto.poidsKg = poids;
  const ts = nombre(s.ts); if (ts !== undefined) dto.tensionSystolique = ts;
  const td = nombre(s.td); if (td !== undefined) dto.tensionDiastolique = td;
  const hu = nombre(s.hu); if (hu !== undefined) dto.hauteurUterineCm = hu;
  const bcf = nombre(s.bcf); if (bcf !== undefined) dto.bcf = bcf;
  if (s.observations.trim()) dto.observations = s.observations.trim();
  if (s.prochaine) dto.prochaineVisite = s.prochaine;
  return dto;
}

/** Maintenant, au format du champ datetime-local (heure locale). */
function maintenantChamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

@Component({
  selector: 'app-maternite-dossier',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, MatButtonModule, RouterLink, TranslatePipe],
  templateUrl: './maternite-dossier.component.html',
  styleUrl: './maternite.component.scss',
})
export class MaterniteDossierComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(MaterniteService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly modes: ModeAccouchement[] = ['VOIE_BASSE', 'VOIE_BASSE_INSTRUMENTALE', 'CESARIENNE'];
  readonly g = signal<GrossesseView | null>(null);
  readonly chargement = signal(true);
  readonly enCours = signal(false);
  readonly panneau = signal<'VISITE' | 'ACCOUCHEMENT' | 'INTERRUPTION' | null>(null);

  // Visite
  readonly poidsKg = signal<number | null>(null);
  readonly ts = signal<number | null>(null);
  readonly td = signal<number | null>(null);
  readonly hu = signal<number | null>(null);
  readonly bcf = signal<number | null>(null);
  readonly observations = signal('');
  readonly prochaine = signal('');

  // Accouchement
  readonly le = signal(maintenantChamp());
  readonly mode = signal<ModeAccouchement>('VOIE_BASSE');
  readonly complications = signal('');
  readonly enfants = signal<EnfantSaisi[]>([{ sexe: 'F', poidsGrammes: null, apgar1: null, apgar5: null, issue: 'VIVANT' }]);

  // Interruption
  readonly motif = signal('');

  get id(): string { return this.route.snapshot.paramMap.get('id') ?? ''; }

  ngOnInit(): void {
    this.service.dossier(this.id).subscribe({
      next: (r) => { this.g.set(r.data ?? null); this.chargement.set(false); },
      error: () => this.chargement.set(false),
    });
  }

  ouvrir(p: 'VISITE' | 'ACCOUCHEMENT' | 'INTERRUPTION'): void {
    this.panneau.set(this.panneau() === p ? null : p);
  }

  ajouterEnfant(): void {
    if (this.enfants().length >= 6) return;
    this.enfants.update((l) => [...l, { sexe: 'F', poidsGrammes: null, apgar1: null, apgar5: null, issue: 'VIVANT' }]);
  }
  retirerEnfant(i: number): void { this.enfants.update((l) => l.filter((_, j) => j !== i)); }
  majEnfant(i: number, champ: keyof EnfantSaisi, valeur: unknown): void {
    this.enfants.update((l) => l.map((e, j) => (j === i ? { ...e, [champ]: valeur === '' ? null : valeur } : e)));
  }

  noterVisite(): void {
    const dto = visiteAEnvoyer({ poidsKg: this.poidsKg(), ts: this.ts(), td: this.td(), hu: this.hu(), bcf: this.bcf(), observations: this.observations(), prochaine: this.prochaine() });
    if (Object.keys(dto).length === 0) return;
    this.envoyer(this.service.ajouterVisite(this.id, dto), 'MATERNITE.VISITE_NOTEE', () => {
      this.poidsKg.set(null); this.ts.set(null); this.td.set(null); this.hu.set(null); this.bcf.set(null); this.observations.set(''); this.prochaine.set('');
    });
  }

  enregistrerAccouchement(): void {
    const le = new Date(this.le());
    if (Number.isNaN(le.getTime()) || this.enfants().length === 0) return;
    this.envoyer(this.service.accouchement(this.id, {
      le: le.toISOString(), mode: this.mode(), naissances: this.enfants().map((e) => ({ ...e, poidsGrammes: nombre(e.poidsGrammes) ?? null, apgar1: nombre(e.apgar1) ?? null, apgar5: nombre(e.apgar5) ?? null })),
      ...(this.complications().trim() ? { complications: this.complications().trim() } : {}),
    }), 'MATERNITE.ACCOUCHEMENT_NOTE');
  }

  interrompre(): void {
    if (this.motif().trim().length < 5) return;
    this.envoyer(this.service.interrompre(this.id, this.motif().trim()), 'MATERNITE.CLOS');
  }

  private envoyer(obs: Observable<ApiResponse<GrossesseView>>, message: string, apres?: () => void): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    obs.subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.g.set(r.data);
        this.panneau.set(null);
        apres?.();
        this.toastr.success(this.i18n.t(message));
      },
      error: (e) => { this.enCours.set(false); this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR')); },
    });
  }
}
