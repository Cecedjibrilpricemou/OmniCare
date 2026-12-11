// shared/components/test-appareil — lot T1 (2026-12-11) : « Tester mon
// appareil » avant une consultation en ligne.
//
// Trois points, verifies tout de suite :
//   - la camera : le patient se voit, sur son propre ecran seulement ;
//   - le micro : une jauge bouge quand il parle ;
//   - la connexion : 256 Ko chronometres, et le relais video joint s'il y en
//     a un (les serveurs des appels du lot M7).
//
// Rien n'est envoye ni enregistre : l'image et le son restent dans le
// navigateur, et la camera s'eteint des que le test est fini ou que l'on
// quitte l'ecran. Seul le resultat (OK, CAMERA_KO...) remonte au parent.
import { Component, ElementRef, OnDestroy, computed, inject, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import type { ResultatTestAppareil } from '@baobaoheath/shared-types';
import { PatientService } from '../../../core/services/patient.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { AUDIO_APPEL, VIDEO_APPEL } from '../../services/medias-appel';
import {
  DELAI_RELAIS_MS, DUREE_ECOUTE_MS, EtatPoint, SEUIL_VOIX, aUnRelais, debitFaible, niveauSonore, resultatDuTest,
} from './test-appareil.logique';

@Component({
  selector: 'app-test-appareil',
  standalone: true,
  imports: [MatButtonModule, TranslatePipe],
  templateUrl: './test-appareil.component.html',
  styleUrl: './test-appareil.component.scss',
})
export class TestAppareilComponent implements OnDestroy {
  private patient = inject(PatientService);

  /** Le resultat, a chaque test termine. */
  readonly termine = output<ResultatTestAppareil>();

  readonly video = viewChild<ElementRef<HTMLVideoElement>>('apercu');

  readonly enCours = signal(false);
  readonly camera = signal<EtatPoint>('attente');
  readonly micro = signal<EtatPoint>('attente');
  readonly connexion = signal<EtatPoint>('attente');
  /** Le niveau du micro, de 0 a 1, pour la jauge. */
  readonly niveau = signal(0);
  /** La jauge, de 0 a 100 : une voix normale la remplit. */
  readonly jauge = computed(() => Math.min(100, Math.round(this.niveau() * 400)));
  readonly resultat = signal<ResultatTestAppareil | null>(null);
  /** L'image de la camera est-elle a l'ecran ? */
  readonly apercuVisible = signal(false);

  /** Le navigateur sait-il seulement acceder a une camera ? */
  readonly possible = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  private flux: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private pc: RTCPeerConnection | null = null;
  private detruit = false;

  async lancer(): Promise<void> {
    if (this.enCours()) return;
    this.arreter();
    this.enCours.set(true);
    this.resultat.set(null);
    this.niveau.set(0);
    this.camera.set('en_cours');
    this.micro.set('en_cours');
    this.connexion.set('en_cours');

    // La camera et le micro d'abord : la connexion se mesure pendant que le
    // patient parle.
    await this.prendreMedias();
    await Promise.all([this.ecouter(), this.mesurerConnexion()]);
    if (this.detruit) return;

    const r = resultatDuTest({ camera: this.camera(), micro: this.micro(), connexion: this.connexion() });
    this.resultat.set(r);
    this.enCours.set(false);
    this.arreter();
    this.termine.emit(r);
  }

  private async prendreMedias(): Promise<void> {
    if (!this.possible) {
      this.camera.set('ko');
      this.micro.set('ko');
      return;
    }
    try {
      this.flux = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_APPEL, video: VIDEO_APPEL });
    } catch {
      // Pas de camera, ou refusee : on teste au moins le micro.
      this.camera.set('ko');
      try {
        this.flux = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_APPEL });
      } catch {
        this.micro.set('ko');
        return;
      }
    }
    if (this.detruit) { this.arreter(); return; }
    if (this.flux.getVideoTracks().length) {
      this.camera.set('ok');
      this.apercuVisible.set(true);
      // L'element <video> n'existe qu'une fois l'apercu affiche.
      queueMicrotask(() => {
        const v = this.video()?.nativeElement;
        if (v && this.flux) {
          v.srcObject = this.flux;
          v.play?.().catch(() => undefined);
        }
      });
    } else if (this.camera() !== 'ko') {
      this.camera.set('ko');
    }
  }

  /** Ecoute quelques secondes : une voix entendue, c'est un micro qui marche. */
  private async ecouter(): Promise<void> {
    if (this.micro() === 'ko' || !this.flux?.getAudioTracks().length || typeof AudioContext === 'undefined') {
      if (this.micro() !== 'ko') this.micro.set('ko');
      return;
    }
    try {
      this.audio = new AudioContext();
      const source = this.audio.createMediaStreamSource(this.flux);
      const analyseur = this.audio.createAnalyser();
      analyseur.fftSize = 1024;
      source.connect(analyseur);
      const donnees = new Uint8Array(analyseur.fftSize);
      const debut = Date.now();
      let entendu = false;
      while (!this.detruit && Date.now() - debut < DUREE_ECOUTE_MS) {
        analyseur.getByteTimeDomainData(donnees);
        const n = niveauSonore(donnees);
        this.niveau.set(n);
        if (n >= SEUIL_VOIX) entendu = true;
        await new Promise((r) => setTimeout(r, 100));
      }
      this.micro.set(entendu ? 'ok' : 'ko');
    } catch {
      this.micro.set('ko');
    }
  }

  /** Le debit, puis le relais video s'il y en a un. */
  private async mesurerConnexion(): Promise<void> {
    try {
      const debut = performance.now();
      await firstValueFrom(this.patient.testDebitTeleconsultation());
      if (debitFaible(performance.now() - debut)) {
        this.connexion.set('ko');
        return;
      }
      const r = await firstValueFrom(this.patient.serveursTeleconsultation());
      const iceServers = r.data?.iceServers ?? [];
      this.connexion.set(!aUnRelais(iceServers) || await this.joindreRelais(iceServers) ? 'ok' : 'ko');
    } catch {
      this.connexion.set('ko');
    }
  }

  /** Le relais repond-il ? Un chemin « relay » trouve suffit : rien n'est envoye. */
  private joindreRelais(iceServers: RTCIceServer[]): Promise<boolean> {
    if (typeof RTCPeerConnection === 'undefined') return Promise.resolve(false);
    return new Promise((resolve) => {
      let fini = false;
      const finir = (ok: boolean) => {
        if (fini) return;
        fini = true;
        clearTimeout(garde);
        this.pc?.close();
        this.pc = null;
        resolve(ok);
      };
      const garde = setTimeout(() => finir(false), DELAI_RELAIS_MS);
      try {
        this.pc = new RTCPeerConnection({ iceServers, iceTransportPolicy: 'relay' });
        this.pc.onicecandidate = (e) => {
          if (e.candidate?.candidate.includes(' relay ')) finir(true);
          else if (!e.candidate) finir(false);
        };
        this.pc.createDataChannel('test');
        this.pc.createOffer()
          .then((o) => this.pc?.setLocalDescription(o))
          .catch(() => finir(false));
      } catch {
        finir(false);
      }
    });
  }

  /** Eteint la camera et le micro, et ferme ce qui a ete ouvert. */
  private arreter(): void {
    this.flux?.getTracks().forEach((t) => t.stop());
    this.flux = null;
    this.apercuVisible.set(false);
    const v = this.video()?.nativeElement;
    if (v) v.srcObject = null;
    this.audio?.close().catch(() => undefined);
    this.audio = null;
    this.pc?.close();
    this.pc = null;
  }

  ngOnDestroy(): void {
    this.detruit = true;
    this.arreter();
  }
}
