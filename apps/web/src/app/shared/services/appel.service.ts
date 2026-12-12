// shared/services/appel.service.ts — lot M7 (2026-12-06) : les appels audio
// et video de la messagerie, a deux, de navigateur a navigateur (WebRTC).
//
// Le serveur annonce l'appel et passe les messages de mise en relation ; le
// son et l'image vont directement d'un navigateur a l'autre (ou par le
// relais TURN quand les reseaux ne se joignent pas). Rien n'est enregistre.
//
// Le deroule :
//   - appelant : micro (et camera) -> « appel:lancer » -> ca sonne ->
//     « appel:accepte » -> offre -> reponse -> connecte ;
//   - appele : « appel:entrant » sonne dans tous ses onglets -> il decroche
//     dans l'un -> micro (et camera) -> « appel:repondre » -> reponse a
//     l'offre -> connecte. Les autres onglets se taisent.
//
// Une seule fenetre d'appel pour toute l'application : AppelComponent, posee
// a la racine, lit les signaux de ce service.
//
// Lot T4 (2026-12-12) : le meme appel sert la seance en ligne, strictement
// entre le medecin et le patient de la seance (« appel:seance:lancer »). Le
// patient y passe en audio seul si sa connexion est faible.
import { Injectable, Injector, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { EVENEMENTS_APPEL } from '@baobaoheath/shared-types';
import type {
  AppelEntrantEvent, AppelFinEvent, AppelLanceReponse, ConversationView, DonneesSignalAppel, ServeursAppelView, SignalAppelEvent,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { SocketService } from '../../core/services/socket.service';
import { ApiResponse } from '../../core/models/api.model';
import { I18nService } from './i18n.service';
import { AUDIO_APPEL, VIDEO_APPEL } from './medias-appel';

/** appel : on prepare (micro) ; sonne : ca sonne ; connexion : decroche, on se joint ; en_cours : on se parle. */
export type EtatAppel = 'appel' | 'sonne' | 'connexion' | 'en_cours';

export interface AppelActif {
  /** Inconnu tant que le serveur n'a pas accepte l'appel. */
  idAppel: string | null;
  /** Nul pour l'appel d'une seance en ligne (lot T4). */
  idConversation: string | null;
  /** Lot T4 : la seance en ligne de cet appel. */
  idRendezVous: string | null;
  sens: 'sortant' | 'entrant';
  video: boolean;
  autre: { prenom: string; nom: string; photoUrl: string | null };
  etat: EtatAppel;
}

/** Decroche, mais toujours pas joint au bout de 30 secondes : ca n'aboutira pas. */
const DELAI_CONNEXION_MS = 30_000;

/** La voix et l'image : les memes reglages que le test de l'appareil (lot T1). */
const AUDIO = AUDIO_APPEL;
const VIDEO = VIDEO_APPEL;

interface Sonnerie { arreter(): void }

/**
 * Une sonnerie fabriquee sur place, sans fichier : deux notes qui montent
 * pour un appel entrant (et le telephone vibre), une note longue pour « ca
 * sonne » chez l'appelant. Le navigateur peut refuser le son tant que la page
 * n'a pas ete touchee : on se tait alors, la fenetre suffit.
 */
function jouerSonnerie(genre: 'entrant' | 'retour'): Sonnerie | null {
  if (typeof AudioContext === 'undefined') return null;
  let ctx: AudioContext;
  try { ctx = new AudioContext(); } catch { return null; }
  const note = (frequence: number, debut: number, duree: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = frequence;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + debut);
    o.stop(ctx.currentTime + debut + duree);
  };
  const motif = () => {
    try {
      if (genre === 'entrant') {
        note(660, 0, 0.35);
        note(880, 0.45, 0.35);
        navigator.vibrate?.([400, 200, 400]);
      } else {
        note(425, 0, 1);
      }
    } catch { /* son refuse : on se tait */ }
  };
  motif();
  const minuteur = setInterval(motif, genre === 'entrant' ? 2000 : 4000);
  return {
    arreter: () => {
      clearInterval(minuteur);
      try { navigator.vibrate?.(0); } catch { /* rien */ }
      void ctx.close().catch(() => undefined);
    },
  };
}

@Injectable({ providedIn: 'root' })
export class AppelService {
  private injector = inject(Injector);
  // Cherches a la premiere utilisation : la messagerie lit l'etat des appels
  // (ses boutons) sans avoir besoin du socket ni des requetes.
  private get api(): ApiService { return this.injector.get(ApiService); }
  private get socket(): SocketService { return this.injector.get(SocketService); }
  private i18n = inject(I18nService);

  readonly appel = signal<AppelActif | null>(null);
  readonly fluxLocal = signal<MediaStream | null>(null);
  readonly fluxDistant = signal<MediaStream | null>(null);
  readonly microCoupe = signal(false);
  readonly cameraCoupee = signal(false);
  /** Depuis quand on se parle, en secondes. */
  readonly secondes = signal(0);

  /** Le navigateur sait appeler (WebRTC, et un micro en HTTPS ou localhost). */
  readonly possible = typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  private pc: RTCPeerConnection | null = null;
  /** Les chemins reseau arrives avant la description de l'autre. */
  private enAttente: RTCIceCandidateInit[] = [];
  private ecoute = false;
  private chrono: ReturnType<typeof setInterval> | null = null;
  private garde: ReturnType<typeof setTimeout> | null = null;
  private sonnerie: Sonnerie | null = null;
  /** La seance de l'appel qui vient d'echouer, pour choisir le bon message. */
  private dernierRendezVous: string | null = null;
  /** Change a chaque fin d'appel : une attente qui revient trop tard le voit. */
  private numero = 0;

  /** Ecouter les appels : une fois pour toute l'application. */
  ecouter(): void {
    if (this.ecoute) return;
    this.ecoute = true;
    this.socket.on<AppelEntrantEvent>(EVENEMENTS_APPEL.entrant).subscribe((e) => this.entrant(e));
    this.socket.on<{ idAppel: string }>(EVENEMENTS_APPEL.accepte).subscribe((e) => void this.accepte(e.idAppel));
    this.socket.on<SignalAppelEvent>(EVENEMENTS_APPEL.signal).subscribe((e) => void this.signal(e));
    this.socket.on<AppelFinEvent>(EVENEMENTS_APPEL.fin).subscribe((e) => this.fin(e));
  }

  /** Appeler le collegue d'une conversation a deux. */
  async appeler(c: ConversationView, video: boolean): Promise<void> {
    if (!this.possible) { this.avis('error', 'MESSAGERIE.APPEL.INDISPONIBLE'); return; }
    if (this.appel() || c.type !== 'DIRECTE' || !c.autre) return;
    const autre = { prenom: c.autre.prenom, nom: c.autre.nom, photoUrl: c.autre.photoUrl };
    this.appel.set({ idAppel: null, idConversation: c.id, idRendezVous: null, sens: 'sortant', video, autre, etat: 'appel' });
    await this.lancerSortant(video, autre, (avecImage) => ({ evenement: EVENEMENTS_APPEL.lancer, charge: { idConversation: c.id, video: avecImage } }));
  }

  /**
   * Lot T4 : appeler l'autre partie d'une seance en ligne (le medecin son
   * patient, ou le patient qui relance). Le serveur verifie qui, quelle
   * seance et quand ; sans relais TURN, il refuse et on le dit.
   */
  async appelerSeance(idRendezVous: string, autre: AppelActif['autre'], video: boolean): Promise<void> {
    if (!this.possible) { this.avis('error', 'MESSAGERIE.APPEL.INDISPONIBLE'); return; }
    if (this.appel()) return;
    this.appel.set({ idAppel: null, idConversation: null, idRendezVous, sens: 'sortant', video, autre, etat: 'appel' });
    await this.lancerSortant(video, autre, (avecImage) => ({ evenement: EVENEMENTS_APPEL.lancerSeance, charge: { idRendezVous, video: avecImage } }));
  }

  /** Micro (et camera), puis le lancement aupres du serveur, puis « ca sonne ». */
  private async lancerSortant(
    video: boolean,
    autre: AppelActif['autre'],
    demande: (avecImage: boolean) => { evenement: string; charge: Record<string, unknown> },
  ): Promise<void> {
    const n = this.numero;

    const flux = await this.prendreMedias(video);
    if (n !== this.numero) { arreterFlux(flux); return; }
    if (!flux) { this.nettoyer(); return; }
    this.fluxLocal.set(flux);
    const avecImage = flux.getVideoTracks().length > 0;
    this.appel.update((a) => (a ? { ...a, video: avecImage } : a));

    let r: AppelLanceReponse;
    try {
      const { evenement, charge } = demande(avecImage);
      r = await this.socket.emitAvecAccuse<AppelLanceReponse>(evenement, charge);
    } catch {
      if (n === this.numero) { this.nettoyer(); this.avis('error', 'MESSAGERIE.APPEL.FIN.COUPE'); }
      return;
    }
    if (n !== this.numero) {
      // Raccroche pendant l'attente : le serveur, lui, a lance l'appel.
      if (r.ok) this.socket.emit(EVENEMENTS_APPEL.raccrocher, { idAppel: r.idAppel });
      return;
    }
    if (!r.ok) {
      this.dernierRendezVous = this.appel()?.idRendezVous ?? null;
      this.nettoyer();
      const nom = `${autre.prenom} ${autre.nom}`;
      const seance = !!this.dernierRendezVous;
      if (r.raison === 'relais') this.avis('error', 'TELE_APPEL.SANS_RELAIS');
      else if (r.raison === 'absent' && seance) {
        const patient = this.injector.get(AuthService).userRole() === 'PATIENT';
        this.avis('info', patient ? 'TELE_APPEL.MEDECIN_ABSENT' : 'TELE_APPEL.PATIENT_ABSENT');
      }
      else if (r.raison === 'absent') this.avis('info', 'MESSAGERIE.APPEL.ABSENT', { nom });
      else if (r.raison === 'occupe') this.avis('info', 'MESSAGERIE.APPEL.OCCUPE', { nom });
      else this.injector.get(ToastrService).error(r.message, this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    this.appel.update((a) => (a ? { ...a, idAppel: r.idAppel, etat: 'sonne' } : a));
    this.sonnerie = jouerSonnerie('retour');
  }

  /** Decrocher un appel entrant. */
  async decrocher(): Promise<void> {
    const a = this.appel();
    if (!a || a.sens !== 'entrant' || a.etat !== 'sonne' || !a.idAppel) return;
    this.arreterSonnerie();
    this.appel.set({ ...a, etat: 'connexion' });
    const n = this.numero;

    const flux = await this.prendreMedias(a.video);
    if (n !== this.numero) { arreterFlux(flux); return; }
    if (!flux) { this.refuser(); return; }
    this.fluxLocal.set(flux);
    await this.creerConnexion();
    if (n !== this.numero) return;

    let ok = false;
    try {
      ok = (await this.socket.emitAvecAccuse<{ ok: boolean }>(EVENEMENTS_APPEL.repondre, { idAppel: a.idAppel })).ok;
    } catch { ok = false; }
    if (n === this.numero && !ok) {
      // L'appelant a renonce entre-temps.
      this.nettoyer();
      this.avis('info', 'MESSAGERIE.APPEL.FIN.COUPE');
    }
  }

  /** Refuser un appel qui sonne. */
  refuser(): void {
    const a = this.appel();
    if (!a) return;
    if (a.idAppel) this.socket.emit(EVENEMENTS_APPEL.refuser, { idAppel: a.idAppel });
    this.nettoyer();
  }

  /** Raccrocher, ou renoncer avant qu'on decroche. */
  raccrocher(): void {
    const a = this.appel();
    if (!a) return;
    if (a.sens === 'entrant' && a.etat === 'sonne') { this.refuser(); return; }
    if (a.idAppel) this.socket.emit(EVENEMENTS_APPEL.raccrocher, { idAppel: a.idAppel });
    this.nettoyer();
  }

  basculerMicro(): void {
    const coupe = !this.microCoupe();
    this.fluxLocal()?.getAudioTracks().forEach((p) => { p.enabled = !coupe; });
    this.microCoupe.set(coupe);
  }

  /**
   * Lot T4 : passer en audio seul, quand la connexion est faible. La camera
   * s'arrete pour de bon ; l'autre ne recoit plus d'image.
   */
  passerEnAudioSeul(): void {
    const flux = this.fluxLocal();
    if (!flux || flux.getVideoTracks().length === 0) return;
    for (const emetteur of this.pc?.getSenders() ?? []) {
      if (emetteur.track?.kind === 'video') void emetteur.replaceTrack(null).catch(() => undefined);
    }
    flux.getVideoTracks().forEach((p) => { p.stop(); flux.removeTrack(p); });
    this.fluxLocal.set(new MediaStream(flux.getAudioTracks()));
    this.cameraCoupee.set(false);
    this.appel.update((a) => (a ? { ...a, video: false } : a));
  }

  basculerCamera(): void {
    const coupee = !this.cameraCoupee();
    this.fluxLocal()?.getVideoTracks().forEach((p) => { p.enabled = !coupee; });
    this.cameraCoupee.set(coupee);
  }

  // ── Les evenements du serveur ────────────────────────────────────────

  private entrant(e: AppelEntrantEvent): void {
    // Deja en appel ici : le serveur ne devrait pas sonner ; on ignore.
    if (this.appel()) return;
    this.appel.set({
      idAppel: e.idAppel, idConversation: e.idConversation, idRendezVous: e.idRendezVous ?? null, sens: 'entrant', video: e.video,
      autre: { prenom: e.appelant.prenom, nom: e.appelant.nom, photoUrl: e.appelant.photoUrl }, etat: 'sonne',
    });
    this.sonnerie = jouerSonnerie('entrant');
  }

  /** L'autre a decroche : l'appelant fait son offre. */
  private async accepte(idAppel: string): Promise<void> {
    const a = this.appel();
    if (!a || a.idAppel !== idAppel || a.sens !== 'sortant') return;
    this.arreterSonnerie();
    this.appel.set({ ...a, etat: 'connexion' });
    const n = this.numero;
    try {
      const pc = await this.creerConnexion();
      if (n !== this.numero) return;
      const offre = await pc.createOffer();
      await pc.setLocalDescription(offre);
      this.envoyer({ type: 'offre', sdp: offre.sdp ?? '' });
    } catch {
      if (n === this.numero) this.echec();
    }
  }

  private async signal(e: SignalAppelEvent): Promise<void> {
    const pc = this.pc;
    if (!pc || this.appel()?.idAppel !== e.idAppel) return;
    const n = this.numero;
    const d = e.donnees;
    try {
      if (d.type === 'offre') {
        await pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
        await this.viderAttente(pc);
        const reponse = await pc.createAnswer();
        await pc.setLocalDescription(reponse);
        this.envoyer({ type: 'reponse', sdp: reponse.sdp ?? '' });
      } else if (d.type === 'reponse') {
        await pc.setRemoteDescription({ type: 'answer', sdp: d.sdp });
        await this.viderAttente(pc);
      } else if (d.type === 'ice') {
        if (pc.remoteDescription) await pc.addIceCandidate(d.candidat).catch(() => undefined);
        else this.enAttente.push(d.candidat);
      }
    } catch {
      if (n === this.numero) this.echec();
    }
  }

  private fin(e: AppelFinEvent): void {
    const a = this.appel();
    if (!a || a.idAppel !== e.idAppel) return;
    // Decroche dans un autre onglet : ici, on se tait. L'onglet qui a decroche l'ignore.
    if (e.raison === 'ailleurs') {
      if (a.etat === 'sonne') this.nettoyer();
      return;
    }
    this.nettoyer();
    const nom = `${a.autre.prenom} ${a.autre.nom}`;
    if (a.sens === 'sortant' && e.raison === 'refuse') this.avis('info', 'MESSAGERIE.APPEL.FIN.REFUSE', { nom });
    else if (a.sens === 'sortant' && e.raison === 'sans_reponse') this.avis('info', 'MESSAGERIE.APPEL.FIN.SANS_REPONSE', { nom });
    else if (e.raison === 'coupe') this.avis('warning', 'MESSAGERIE.APPEL.FIN.COUPE');
  }

  // ── La connexion ─────────────────────────────────────────────────────

  private async prendreMedias(video: boolean): Promise<MediaStream | null> {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: video ? VIDEO : false });
    } catch {
      if (video) {
        // Pas de camera : l'appel se fait sans image.
        try {
          const voix = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
          this.avis('warning', 'MESSAGERIE.APPEL.SANS_CAMERA');
          return voix;
        } catch { /* micro refuse aussi */ }
      }
      this.avis('error', 'MESSAGERIE.APPEL.MICRO_REFUSE');
      return null;
    }
  }

  private async creerConnexion(): Promise<RTCPeerConnection> {
    let iceServers: RTCIceServer[] = [];
    // Le patient n'a pas la messagerie : il lit le relais de la seance.
    const patient = this.injector.get(AuthService).userRole() === 'PATIENT';
    const url = patient ? '/patients/me/teleconsultation/serveurs' : '/messagerie/appels/serveurs';
    try {
      const r = await firstValueFrom(this.api.get<ApiResponse<ServeursAppelView>>(url));
      iceServers = r.data?.iceServers ?? [];
    } catch { /* sans relais : on essaie quand meme */ }
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;
    this.enAttente = [];
    const flux = this.fluxLocal();
    flux?.getTracks().forEach((p) => pc.addTrack(p, flux));
    pc.onicecandidate = (e) => { if (e.candidate) this.envoyer({ type: 'ice', candidat: e.candidate.toJSON() as { candidate: string } }); };
    pc.ontrack = (e) => {
      if (e.streams[0]) { this.fluxDistant.set(e.streams[0]); return; }
      const distant = this.fluxDistant() ?? new MediaStream();
      distant.addTrack(e.track);
      this.fluxDistant.set(distant);
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'connected') this.connecte();
      else if (pc.connectionState === 'failed') this.echec();
    };
    this.garde = setTimeout(() => { if (this.appel()?.etat === 'connexion') this.echec(); }, DELAI_CONNEXION_MS);
    return pc;
  }

  private async viderAttente(pc: RTCPeerConnection): Promise<void> {
    const candidats = this.enAttente;
    this.enAttente = [];
    for (const c of candidats) await pc.addIceCandidate(c).catch(() => undefined);
  }

  private connecte(): void {
    const a = this.appel();
    if (!a || a.etat === 'en_cours') return;
    if (this.garde) { clearTimeout(this.garde); this.garde = null; }
    this.appel.set({ ...a, etat: 'en_cours' });
    const debut = Date.now();
    this.secondes.set(0);
    this.chrono = setInterval(() => this.secondes.set(Math.floor((Date.now() - debut) / 1000)), 1000);
  }

  /** Les deux navigateurs ne se joignent pas : on le dit, et on raccroche. */
  private echec(): void {
    this.avis('error', 'MESSAGERIE.APPEL.FIN.ECHEC');
    this.raccrocher();
  }

  private envoyer(donnees: DonneesSignalAppel): void {
    const idAppel = this.appel()?.idAppel;
    if (idAppel) this.socket.emit(EVENEMENTS_APPEL.signal, { idAppel, donnees });
  }

  private arreterSonnerie(): void {
    this.sonnerie?.arreter();
    this.sonnerie = null;
  }

  /** Tout s'arrete : micro, camera, connexion, sonnerie. */
  private nettoyer(): void {
    this.numero++;
    this.arreterSonnerie();
    if (this.chrono) { clearInterval(this.chrono); this.chrono = null; }
    if (this.garde) { clearTimeout(this.garde); this.garde = null; }
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.ontrack = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    this.enAttente = [];
    arreterFlux(this.fluxLocal());
    this.fluxLocal.set(null);
    this.fluxDistant.set(null);
    this.microCoupe.set(false);
    this.cameraCoupee.set(false);
    this.secondes.set(0);
    this.appel.set(null);
  }

  private avis(genre: 'info' | 'warning' | 'error', cle: string, params?: Record<string, string>): void {
    const t = this.injector.get(ToastrService);
    const texte = this.i18n.t(cle, params);
    if (genre === 'error') t.error(texte, this.i18n.t('COMMON.ERROR_TITLE'));
    else if (genre === 'warning') t.warning(texte);
    else t.info(texte);
  }
}

function arreterFlux(flux: MediaStream | null): void {
  flux?.getTracks().forEach((p) => p.stop());
}
