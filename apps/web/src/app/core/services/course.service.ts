import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  ApiResponse,
  ChoisirOffreCourseDto,
  CourseLivreurView,
  CourseView,
  LivreurZoneView,
  MesCoursesLivreurView,
  OffreCourseView,
  ProposerOffreCourseDto,
  RenoncerALaLivraisonDto,
  RemettreAuMotardDto, EchecLivraisonDto, PositionLivreurDto, SuiviTrajetView, BonDeRemiseView, ConfirmerReceptionDto, ReceptionView } from '@baobaoheath/shared-types';
import { ApiService } from './api.service';

@Injectable({ providedIn: 'root' })
export class CourseService {
  private readonly api = inject(ApiService);

  coursesOuvertes(): Observable<ApiResponse<CourseLivreurView[]>> {
    return this.api.get<ApiResponse<CourseLivreurView[]>>('/courses/ouvertes');
  }

  mesCourses(): Observable<ApiResponse<MesCoursesLivreurView>> {
    return this.api.get<ApiResponse<MesCoursesLivreurView>>('/courses/mes-courses');
  }

  /** Disponibilite et zone du motard connecte (M4). */
  profilLivreur(): Observable<ApiResponse<LivreurZoneView>> {
    return this.api.get<ApiResponse<LivreurZoneView>>('/courses/livreur/profil');
  }

  /** Entrer en service ou en sortir : seul un motard en service est prevenu des courses. */
  definirEnService(enService: boolean): Observable<ApiResponse<LivreurZoneView>> {
    return this.api.put<ApiResponse<LivreurZoneView>>('/courses/livreur/service', { enService });
  }

  /** Les communes desservies en plus de la sienne (5 au plus, verifie par l'API). */
  definirCommunes(communes: string[]): Observable<ApiResponse<LivreurZoneView>> {
    return this.api.put<ApiResponse<LivreurZoneView>>('/courses/livreur/communes', { communes });
  }

  proposer(idCourse: string, dto: ProposerOffreCourseDto): Observable<ApiResponse<OffreCourseView>> {
    return this.api.post<ApiResponse<OffreCourseView>>(`/courses/${idCourse}/offres`, dto);
  }

  offresCommande(idCommande: string): Observable<ApiResponse<OffreCourseView[]>> {
    return this.api.get<ApiResponse<OffreCourseView[]>>(`/courses/commande/${idCommande}/offres`);
  }

  choisirOffre(idCommande: string, dto: ChoisirOffreCourseDto): Observable<ApiResponse<CourseView>> {
    return this.api.post<ApiResponse<CourseView>>(`/courses/commande/${idCommande}/choisir`, dto);
  }

  declarerRecu(idCourse: string): Observable<ApiResponse<CourseView>> {
    return this.api.post<ApiResponse<CourseView>>(`/courses/${idCourse}/recu`, {});
  }

  /** R1 : rouvre une course restee sans livreur au-dela du delai final. */
  relancer(idCourse: string): Observable<ApiResponse<CourseView>> {
    return this.api.post<ApiResponse<CourseView>>(`/courses/${idCourse}/relancer`, {});
  }

  renoncer(idCourse: string, dto: RenoncerALaLivraisonDto): Observable<ApiResponse<CourseView>> {
    return this.api.post<ApiResponse<CourseView>>(`/courses/${idCourse}/renoncer`, dto);
  }

  /** EF-10-06 : la pharmacie imprime le bon de remise (le code n'est rendu qu'ici). */
  emettreBonDeRemise(idCourse: string): Observable<ApiResponse<BonDeRemiseView>> {
    return this.api.post<ApiResponse<BonDeRemiseView>>(`/courses/${idCourse}/bon-de-remise`, {});
  }

  /** EF-10-06 : le patient confirme la reception, par le QR code ou le code du bon. */
  confirmerReception(dto: ConfirmerReceptionDto): Observable<ApiResponse<ReceptionView>> {
    return this.api.post<ApiResponse<ReceptionView>>('/courses/reception', dto);
  }

  /** EF-10-06 : le client n'a pu ni scanner ni taper le code ; la pharmacie confirme, avec un motif. */
  confirmerReceptionParPharmacie(idCourse: string, motif: string): Observable<ApiResponse<ReceptionView>> {
    return this.api.post<ApiResponse<ReceptionView>>(`/courses/${idCourse}/reception-pharmacie`, { motif });
  }

  /** EF-10-10 : le livreur envoie sa position pendant la livraison. */
  envoyerPosition(idCourse: string, dto: PositionLivreurDto): Observable<ApiResponse<{ enregistreeLe: string }>> {
    return this.api.post<ApiResponse<{ enregistreeLe: string }>>(`/courses/${idCourse}/position`, dto);
  }

  /** EF-10-10 : le patient suit sa livraison sur la carte. */
  suivi(idCourse: string): Observable<ApiResponse<SuiviTrajetView>> {
    return this.api.get<ApiResponse<SuiviTrajetView>>(`/courses/${idCourse}/suivi`);
  }

  /** EF-10-08 : le livreur n'a pas pu remettre le colis. */
  signalerEchec(idCourse: string, dto: EchecLivraisonDto): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(`/courses/${idCourse}/echec`, dto);
  }

  /** EF-10-08 : la pharmacie relance le meme livreur. */
  nouvelleTentative(idCourse: string): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(`/courses/${idCourse}/nouvelle-tentative`, {});
  }

  /** EF-10-08 : le colis est revenu a la pharmacie. */
  retourColis(idCourse: string): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(`/courses/${idCourse}/retour`, {});
  }

  remettreAuMotard(idCourse: string, dto: RemettreAuMotardDto): Observable<ApiResponse<CourseView>> {
    return this.api.post<ApiResponse<CourseView>>(`/courses/${idCourse}/remettre`, dto);
  }
}
