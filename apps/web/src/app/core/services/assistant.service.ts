// core/services/assistant.service.ts — l'assistant IA, pour tous les comptes.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { EtatAssistantView, QuestionAssistantDto, ReponseAssistantView } from '@baobaoheath/shared-types';
import { ApiService } from './api.service';
import { ApiResponse } from '../models/api.model';

@Injectable({ providedIn: 'root' })
export class AssistantService {
  private api = inject(ApiService);

  /** Faux sans cle d'IA sur le serveur : l'assistant ne s'affiche pas. */
  etat(): Observable<ApiResponse<EtatAssistantView>> {
    return this.api.get<ApiResponse<EtatAssistantView>>('/assistant/etat');
  }

  /** La conversation entiere part a chaque question : le serveur n'en garde rien. */
  poser(dto: QuestionAssistantDto): Observable<ApiResponse<ReponseAssistantView>> {
    return this.api.post<ApiResponse<ReponseAssistantView>>('/assistant/questions', dto);
  }
}
