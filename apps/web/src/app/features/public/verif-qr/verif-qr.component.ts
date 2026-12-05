// features/public/verif-qr — la page ouverte par un QR code (2026-12-04).
//
// N'importe quel telephone qui scanne un QR KENEYA arrive ici. Sans
// connexion, la page dit seulement si le code est authentique et valide :
// jamais un nom, une donnee medicale, un taux ni une adresse. Un professionnel
// connecte a un bouton vers le bon ecran de son espace, ou il garde ses droits
// habituels.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TYPES_QR_PUBLIC, type ApiResponse, type Role, type TypeQrPublic, type VerificationQrView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { PublicShellComponent } from '../../../shared/components/public-shell/public-shell.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/** Ou un professionnel connecte poursuit, selon le code et son metier. */
const SUITES: Record<TypeQrPublic, Partial<Record<Role, string>>> = {
  patient: { PHARMACIEN: '/pharmacien/ordonnances', TECHNICIEN_LABO: '/laboratoire/demandes', ASC: '/asc/triage' },
  carte: { PHARMACIEN: '/pharmacien/caisse', CAISSIER: '/hopital/caisse', AGENT_ACCUEIL: '/hopital/caisse' },
  livreur: { PHARMACIEN: '/pharmacien/commandes' },
  // Le QR d'une structure mene a son formulaire, pour tout le monde.
  structure: {},
};

type Etat = 'chargement' | 'valide' | 'invalide' | 'inconnu' | 'erreur';

@Component({
  selector: 'app-verif-qr',
  standalone: true,
  imports: [DatePipe, RouterLink, PublicShellComponent, TranslatePipe],
  templateUrl: './verif-qr.component.html',
  styleUrl: './verif-qr.component.scss',
})
export class VerifQrComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly type = signal<TypeQrPublic>('patient');
  readonly code = signal('');
  readonly resultat = signal<VerificationQrView | null>(null);
  readonly etat = signal<Etat>('chargement');

  readonly connecte = computed(() => this.auth.isAuthenticated());
  /** L'ecran ou continuer, pour un professionnel connecte dont le metier lit ce code. */
  readonly suite = computed(() => {
    const role = this.auth.userRole();
    return role && this.resultat()?.reconnu ? SUITES[this.type()][role as Role] ?? null : null;
  });
  readonly retourConnexion = computed(() => `/q/${this.type()}/${encodeURIComponent(this.code())}`);

  ngOnInit(): void {
    const type = this.route.snapshot.paramMap.get('type') ?? '';
    const code = this.route.snapshot.paramMap.get('code') ?? '';
    if (!(TYPES_QR_PUBLIC as readonly string[]).includes(type)) {
      this.etat.set('inconnu');
      return;
    }
    this.type.set(type as TypeQrPublic);
    this.code.set(code);
    this.api.get<ApiResponse<VerificationQrView>>(`/qr/${type}/${encodeURIComponent(code)}`).subscribe({
      next: (r) => {
        const v = r.data ?? null;
        this.resultat.set(v);
        this.etat.set(!v || !v.reconnu ? 'inconnu' : v.valide ? 'valide' : 'invalide');
      },
      error: () => this.etat.set('erreur'),
    });
  }
}
