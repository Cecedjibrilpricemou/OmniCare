// shared/services/boite-structure.service.ts — la boite de la structure
// (messagerie, lot 3, 2026-12-05) : ce que le public ecrit a la structure.
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ApiResponse,
  FiltreMessagesContact,
  MessageStructureView,
  ModifierMessageContactDto,
  PageBoiteStructureView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';

@Injectable({ providedIn: 'root' })
export class BoiteStructureService {
  private readonly api = inject(ApiService);

  lister(filtre: FiltreMessagesContact, page = 1): Observable<ApiResponse<PageBoiteStructureView>> {
    return this.api.get<ApiResponse<PageBoiteStructureView>>('/boite-structure/messages', { filtre, page: String(page) });
  }

  /** Ouvrir un message le marque lu cote serveur. */
  lire(id: string): Observable<ApiResponse<MessageStructureView>> {
    return this.api.get<ApiResponse<MessageStructureView>>(`/boite-structure/messages/${encodeURIComponent(id)}`);
  }

  modifier(id: string, dto: ModifierMessageContactDto): Observable<ApiResponse<MessageStructureView>> {
    return this.api.patch<ApiResponse<MessageStructureView>>(`/boite-structure/messages/${encodeURIComponent(id)}`, dto);
  }

  /** Lot 4 : le responsable choisit l'adresse de sa structure, une seule fois. */
  changerAdresse(adresse: string): Observable<ApiResponse<{ adresse: string }>> {
    return this.api.put<ApiResponse<{ adresse: string }>>('/boite-structure/adresse', { adresse });
  }

  /** La reponse part par courriel au visiteur, au nom de la structure. */
  repondre(id: string, contenu: string): Observable<ApiResponse<MessageStructureView>> {
    return this.api.post<ApiResponse<MessageStructureView>>(`/boite-structure/messages/${encodeURIComponent(id)}/reponses`, { contenu });
  }
}
