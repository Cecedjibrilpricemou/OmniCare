// features/admin-structure/metiers — les metiers propres a l'etablissement
// (2026-12-04).
//
// L'administrateur cree ses metiers (« Secretaire medicale », « Major de
// service »...) sur un metier de base, et coche leurs permissions dans une
// liste fixe. Un metier ne coche que les permissions de son metier de base :
// il restreint, il n'ajoute pas. Avant d'enregistrer un changement, on lui dit
// combien de personnes il touche : il s'applique aussitot a leurs comptes.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { Observable } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import {
  PERMISSIONS_METIER,
  estDelegation,
  permissionsDuRole,
  permissionsNativesDuRole,
  type ApiResponse,
  type CodePermission,
  type MetierStructureView,
  type RoleBaseMetier,
  type ServiceHospitalierView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { messageDErreur } from '../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../shared/components/erreur-chargement/erreur-chargement.component';

/** Des modeles, pour aller vite : on part de l'un d'eux, puis on ajuste. */
export const MODELES_METIER: { cle: string; roleBase: RoleBaseMetier; permissions: CodePermission[] }[] = [
  { cle: 'SECRETAIRE', roleBase: 'AGENT_ACCUEIL', permissions: ['ACCUEIL_ADMISSION', 'ACCUEIL_RENDEZ_VOUS', 'LITS_VOIR'] },
  { cle: 'MAJOR', roleBase: 'INFIRMIER', permissions: ['LITS_VOIR', 'LITS_MENAGE'] },
  { cle: 'CAISSIER_SANS_REMISE', roleBase: 'CAISSIER', permissions: ['CAISSE_ENCAISSER', 'CAISSE_ASSURANCE'] },
  // Lot M-b (2026-12-05) : une delegation, signalee comme telle.
  { cle: 'CAISSIER_COMPTABLE', roleBase: 'CAISSIER', permissions: ['CAISSE_ENCAISSER', 'CAISSE_REMISE', 'CAISSE_ASSURANCE', 'GESTION_FINANCES'] },
];

interface ListeMetiers { metiers: MetierStructureView[]; rolesBase: RoleBaseMetier[] }

@Component({
  selector: 'app-admin-metiers',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe, ErreurChargementComponent],
  templateUrl: './metiers.component.html',
  styleUrl: './metiers.component.scss',
})
export class MetiersComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly chargement = signal(true);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  readonly enCours = signal(false);
  readonly metiers = signal<MetierStructureView[]>([]);
  readonly rolesBase = signal<RoleBaseMetier[]>([]);
  readonly modeles = computed(() => MODELES_METIER.filter((m) => this.rolesBase().includes(m.roleBase)));

  // ── Le formulaire, pour creer ou modifier ─────────────────────────
  /** null : un nouveau metier ; sinon, celui qu'on modifie. */
  readonly edite = signal<MetierStructureView | null>(null);
  readonly formulaireOuvert = signal(false);
  readonly nom = signal('');
  readonly description = signal('');
  readonly roleBase = signal<RoleBaseMetier | ''>('');
  readonly cochees = signal<ReadonlySet<CodePermission>>(new Set());
  /** La confirmation demandee quand un changement touche des comptes. */
  readonly aConfirmer = signal(false);
  /** Lot M-b : les services ouverts, et le perimetre coche ; vide = toute la structure. */
  readonly services = signal<ServiceHospitalierView[]>([]);
  readonly servicesCoches = signal<ReadonlySet<string>>(new Set());
  readonly estDelegation = estDelegation;

  /** Les permissions que le metier de base permet, rangees par domaine. */
  readonly permissionsProposees = computed(() => {
    const role = this.roleBase();
    if (!role) return [];
    const permises = new Set<string>(permissionsDuRole(role));
    const domaines = new Map<string, typeof PERMISSIONS_METIER[number][]>();
    for (const p of PERMISSIONS_METIER) {
      if (!permises.has(p.code)) continue;
      if (!domaines.has(p.domaine)) domaines.set(p.domaine, []);
      domaines.get(p.domaine)!.push(p);
    }
    return [...domaines.entries()].map(([domaine, permissions]) => ({ domaine, permissions }));
  });

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.erreurChargement.set(null);
    this.api.get<ApiResponse<ListeMetiers>>('/admin-structure/metiers').subscribe({
      next: (r) => { this.metiers.set(r.data?.metiers ?? []); this.rolesBase.set(r.data?.rolesBase ?? []); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
    });
    // Les services, pour le perimetre ; une structure sans services n'en propose pas.
    this.api.get<ApiResponse<ServiceHospitalierView[]>>('/admin-structure/services').subscribe({
      next: (r) => this.services.set((r.data ?? []).filter((s) => s.actif)),
      error: () => this.services.set([]),
    });
  }

  /** « Maternite, Pediatrie » : les services du perimetre d'un metier. */
  nomsServices(ids: readonly string[]): string {
    return ids.map((id) => this.services().find((s) => s.id === id)?.nom ?? '').filter(Boolean).join(', ');
  }

  basculerService(id: string, coche: boolean): void {
    const s = new Set(this.servicesCoches());
    if (coche) s.add(id); else s.delete(id);
    this.servicesCoches.set(s);
    this.aConfirmer.set(false);
  }

  libelleRole(r: string): string {
    return this.i18n.t(`METIERS.ROLE_${r}`);
  }

  libellePermission(code: string): string {
    return this.i18n.t(`METIERS.PERM_${code}`);
  }

  // ── Creer ou modifier ─────────────────────────────────────────────
  nouveau(modele?: (typeof MODELES_METIER)[number]): void {
    this.edite.set(null);
    this.nom.set(modele ? this.i18n.t(`METIERS.MODELE_${modele.cle}`) : '');
    this.description.set('');
    this.roleBase.set(modele?.roleBase ?? this.rolesBase()[0] ?? '');
    // Par defaut, ce que le metier de base a d'office ; une delegation se coche expres.
    this.cochees.set(new Set(modele?.permissions ?? permissionsNativesDuRole(this.roleBase())));
    this.servicesCoches.set(new Set());
    this.aConfirmer.set(false);
    this.formulaireOuvert.set(true);
  }

  modifier(m: MetierStructureView): void {
    this.edite.set(m);
    this.nom.set(m.nom);
    this.description.set(m.description ?? '');
    this.roleBase.set(m.roleBase);
    this.cochees.set(new Set(m.permissions));
    this.servicesCoches.set(new Set(m.idServices));
    this.aConfirmer.set(false);
    this.formulaireOuvert.set(true);
  }

  changerRoleBase(role: RoleBaseMetier): void {
    // Un nouveau metier de base : on repart de tout ce qu'il permet.
    this.roleBase.set(role);
    this.cochees.set(new Set(permissionsNativesDuRole(role)));
  }

  basculer(code: CodePermission, coche: boolean): void {
    const s = new Set(this.cochees());
    if (coche) s.add(code); else s.delete(code);
    this.cochees.set(s);
    this.aConfirmer.set(false);
  }

  peutEnregistrer(): boolean {
    return !this.enCours() && this.nom().trim().length >= 2 && !!this.roleBase();
  }

  enregistrer(): void {
    if (!this.peutEnregistrer()) return;
    const role = this.roleBase() as RoleBaseMetier;
    const permissions = permissionsDuRole(role).filter((c) => this.cochees().has(c));
    const m = this.edite();
    if (!m) {
      this.envoyer(this.api.post<ApiResponse<MetierStructureView>>('/admin-structure/metiers', {
        nom: this.nom().trim(), description: this.description().trim() || null, roleBase: role, permissions, idServices: [...this.servicesCoches()],
      }), (cree) => {
        this.metiers.update((l) => [...l, cree]);
        this.formulaireOuvert.set(false);
        this.toastr.success(this.i18n.t('METIERS.CREE', { nom: cree.nom }));
      });
      return;
    }
    // Un changement qui touche des comptes se confirme d'abord.
    if (m.nombrePersonnes > 0 && !this.aConfirmer()) { this.aConfirmer.set(true); return; }
    this.envoyer(this.api.patch<ApiResponse<MetierStructureView>>(`/admin-structure/metiers/${m.id}`, {
      nom: this.nom().trim(), description: this.description().trim() || null, permissions, idServices: [...this.servicesCoches()],
    }), (maj) => {
      this.metiers.update((l) => l.map((x) => (x.id === maj.id ? maj : x)));
      this.formulaireOuvert.set(false);
      this.toastr.success(this.i18n.t('METIERS.MODIFIE', { nom: maj.nom }));
    });
  }

  basculerActif(m: MetierStructureView): void {
    this.envoyer(this.api.patch<ApiResponse<MetierStructureView>>(`/admin-structure/metiers/${m.id}`, { actif: !m.actif }),
      (maj) => this.metiers.update((l) => l.map((x) => (x.id === maj.id ? maj : x))));
  }

  private envoyer<T>(requete: Observable<ApiResponse<T>>, ok: (data: T) => void): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    requete.subscribe({
      next: (r) => { this.enCours.set(false); if (r.data) ok(r.data); },
      error: (e) => {
        this.enCours.set(false);
        const r = e as { error?: { error?: string } };
        this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
