// core/services/caisse-clinique.service.ts — la caisse d'un etablissement de
// soins (l'argent des cliniques, lot 3, 2026-12-02).
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  AnnulerEncaissementDto,
  ApiResponse,
  AppliquerAssuranceFactureDto,
  CarteAssuranceVerifieeView,
  CloturerCaisseCliniqueDto,
  DemanderPaiementTelephoneDto,
  EncaisserFactureDto,
  FactureACaisserView,
  FactureCaisseView,
  OuvrirCaisseCliniqueDto,
  RemiseFactureDto,
  SessionCaisseCliniqueView,
} from '@baobaoheath/shared-types';
import { ApiService } from './api.service';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class CaisseCliniqueService {
  private readonly api = inject(ApiService);

  maCaisse(): Observable<ApiResponse<SessionCaisseCliniqueView | null>> {
    return this.api.get<ApiResponse<SessionCaisseCliniqueView | null>>('/caisse-clinique/session');
  }

  ouvrir(dto: OuvrirCaisseCliniqueDto): Observable<ApiResponse<SessionCaisseCliniqueView>> {
    return this.api.post<ApiResponse<SessionCaisseCliniqueView>>('/caisse-clinique/session', dto);
  }

  cloturer(dto: CloturerCaisseCliniqueDto): Observable<ApiResponse<SessionCaisseCliniqueView>> {
    return this.api.post<ApiResponse<SessionCaisseCliniqueView>>('/caisse-clinique/session/cloturer', dto);
  }

  factures(q = ''): Observable<ApiResponse<FactureACaisserView[]>> {
    return this.api.get<ApiResponse<FactureACaisserView[]>>('/caisse-clinique/factures', q.trim() ? { q: q.trim() } : undefined);
  }

  facture(id: string): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.get<ApiResponse<FactureCaisseView>>(`/caisse-clinique/factures/${id}`);
  }

  encaisser(id: string, dto: EncaisserFactureDto): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.post<ApiResponse<FactureCaisseView>>(`/caisse-clinique/factures/${id}/encaisser`, dto);
  }

  remise(id: string, dto: RemiseFactureDto): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.post<ApiResponse<FactureCaisseView>>(`/caisse-clinique/factures/${id}/remise`, dto);
  }

  annulerEncaissement(id: string, dto: AnnulerEncaissementDto): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.post<ApiResponse<FactureCaisseView>>(`/caisse-clinique/encaissements/${id}/annuler`, dto);
  }

  /** Lot 3b : la demande de paiement part sur le telephone du patient. */
  demanderTelephone(id: string, dto: DemanderPaiementTelephoneDto): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.post<ApiResponse<FactureCaisseView>>(`/caisse-clinique/factures/${id}/telephone`, dto);
  }

  /** Relit chez l'operateur un paiement qui attend sa confirmation. */
  verifier(idEncaissement: string): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.post<ApiResponse<FactureCaisseView>>(`/caisse-clinique/encaissements/${idEncaissement}/verifier`, {});
  }

  /** Le patient n'a pas confirme : la demande est abandonnee (jamais un paiement acquis). */
  abandonner(idEncaissement: string): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.post<ApiResponse<FactureCaisseView>>(`/caisse-clinique/encaissements/${idEncaissement}/abandonner`, {});
  }

  // ── Lot 5 : la carte d'assurance du patient ─────────────────────────

  /** La carte presentee : valable, conventionnee ? Le controle est enregistre. */
  verifierCarte(jetonCarte: string): Observable<ApiResponse<CarteAssuranceVerifieeView>> {
    return this.api.post<ApiResponse<CarteAssuranceVerifieeView>>('/assurance/cartes/verifier', { jetonCarte });
  }

  /** La photo de la fiche de l'assure, a comparer au patient present. */
  photoCarte(jetonCarte: string): Observable<Blob> {
    return this.api.postBlob('/assurance/cartes/photo', { jetonCarte });
  }

  appliquerAssurance(id: string, dto: AppliquerAssuranceFactureDto): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.post<ApiResponse<FactureCaisseView>>(`/caisse-clinique/factures/${id}/assurance`, dto);
  }

  retirerAssurance(id: string): Observable<ApiResponse<FactureCaisseView>> {
    return this.api.delete<ApiResponse<FactureCaisseView>>(`/caisse-clinique/factures/${id}/assurance`);
  }

  /** Le recu, au format ticket : il s'ouvre dans un onglet, pret pour l'imprimante. */
  ouvrirRecu(idEncaissement: string): void {
    window.open(`${environment.apiUrl}/caisse-clinique/encaissements/${idEncaissement}/recu`, '_blank', 'noopener');
  }
}
