// shared/components/messagerie — la messagerie interne d'une structure
// (2026-12-05). Une seule page pour tous les espaces du personnel.
//
// A gauche, ses conversations : le fil « Toute l'equipe » en tete, puis les
// conversations a deux, les plus recentes d'abord. « Nouveau message » ouvre
// l'annuaire de son equipe. A droite, la conversation choisie ; sur un
// telephone, l'une ou l'autre.
//
// Le fil d'equipe se lit par tous ; le responsable seul y publie. Une
// conversation avec un collegue parti se relit, sans y ecrire.
//
// Lot 5 (2026-12-05), a la maniere de WhatsApp, aux couleurs de la plateforme :
//   - la photo ronde et le nom de l'auteur au premier message d'une serie ;
//     dans le fil d'equipe, son nom en couleur (toujours la meme pour lui) ;
//   - les coches : ✓ envoye, ✓✓ gris recu, ✓✓ bleu lu ; dans le fil d'equipe,
//     bleu quand tous ont lu, et « Lu par 8 sur 12 » en touchant le message ;
//   - « En ligne », « ecrit... », les separateurs de jour ;
//   - supprimer un message (le sien dans l'heure ; tout, pour le responsable
//     dans le fil d'equipe) ;
//   - citer un membre par @ dans le fil d'equipe ; le son a l'arrivee.
//
// Lot M6a (2026-12-06) : photos, videos, sons, documents (25 Mo). Le fichier
// est lu par une route gardee puis montre depuis la memoire du navigateur :
// une petite photo s'affiche seule, le reste attend qu'on le demande (les
// forfaits sont chers). Un document se telecharge.
//
// Lot M6b (2026-12-06) : les messages vocaux. Le micro enregistre dans la
// page (5 minutes au plus : a la limite, le vocal part seul). Rien ne part
// avant « Envoyer » ; la corbeille jette tout. Un vocal ne se charge qu'a
// l'ecoute.
//
// Lot M7 (2026-12-06) : appeler un collegue (audio ou video) depuis la tete
// de la conversation ; l'appel lui-meme vit dans AppelComponent, a la racine.
// Le fil garde « Appel video - 3 min » ou « Appel manque », avec « Rappeler ».
//
// Tous les champs sont des signaux : l'application est zoneless.
import { Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import {
  DELAI_SUPPRESSION_MESSAGE_MS, DUREE_MAX_VOCAL, MESSAGE_INTERNE_LONGUEUR_MAX, TAILLE_MAX_FICHIER_MESSAGE, etatMessageInterne,
} from '@baobaoheath/shared-types';
import type { AppelMessageView, FichierMessageView } from '@baobaoheath/shared-types';
import type {
  CollegueView,
  ConversationView,
  EcritureEvent,
  EtatConversationEvent,
  EtatMessageInterne,
  HorodatageApi,
  MessageInterneView,
  RepereLectureView,
} from '@baobaoheath/shared-types';

import { AvatarComponent } from '../avatar/avatar.component';
import { MessagerieService } from '../../services/messagerie.service';
import { AppelService } from '../../services/appel.service';
import { I18nService } from '../../services/i18n.service';
import { AuthService } from '../../../core/services/auth.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Une page de messages, comme l'API. */
const PAGE = 50;
/** Deux messages de la meme personne a moins de 5 minutes : une seule serie. */
const SERIE_MS = 5 * 60 * 1000;
/** « ecrit... » s'efface sans nouveau signal. */
const ECRITURE_MS = 4000;

export function initiales(prenom: string, nom: string): string {
  return `${prenom.charAt(0)}${nom.charAt(0)}`.toUpperCase();
}

/** Une teinte fixe par personne, tiree de son identifiant. */
export function teinte(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export interface Segment { texte: string; mention: boolean; moi: boolean }

/** Le texte d'un message, les mentions mises a part pour les surligner. */
export function segments(m: MessageInterneView, idMoi: string | null): Segment[] {
  if (m.supprime || m.mentions.length === 0) return [{ texte: m.contenu, mention: false, moi: false }];
  const parLibelle = new Map(m.mentions.map((x) => [`@${x.prenom} ${x.nom}`, x.id]));
  const motif = new RegExp(`(${[...parLibelle.keys()].sort((a, b) => b.length - a.length).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return m.contenu.split(motif).filter((t) => t !== '').map((texte) => {
    const id = parLibelle.get(texte);
    return { texte, mention: !!id, moi: !!id && id === idMoi };
  });
}

/** Lot M6a : une photo jusqu'a cette taille s'affiche sans qu'on la demande. */
export const PHOTO_AUTO_OCTETS = 1.5 * 1024 * 1024;

/**
 * Lot M6b : les formats d'enregistrement, du prefere au dernier recours.
 * Chrome et Firefox font du WebM/Opus, Safari du MP4.
 */
const FORMATS_VOCAL = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

type Ligne =
  | { type: 'jour'; cle: string; libelle: string }
  | { type: 'message'; cle: string; m: MessageInterneView; premier: boolean; teinte: number; etat: EtatMessageInterne | null; meCite: boolean; segments: Segment[] };

const t = (d: HorodatageApi) => new Date(d).getTime();
const plusTard = (a: HorodatageApi | null, b: HorodatageApi | null) => (!a ? b : !b ? a : t(a) >= t(b) ? a : b);

@Component({
  selector: 'app-messagerie',
  standalone: true,
  imports: [AvatarComponent, DatePipe, MatButtonModule, TranslatePipe],
  templateUrl: './messagerie.component.html',
  styleUrl: './messagerie.component.scss',
})
export class MessagerieComponent implements OnInit {
  readonly service = inject(MessagerieService);
  /** Lot M7 : les appels. */
  readonly appels = inject(AppelService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);
  private auth = inject(AuthService);
  private detruit = inject(DestroyRef);

  private zoneFil = viewChild<ElementRef<HTMLElement>>('zoneFil');
  private champ = viewChild<ElementRef<HTMLTextAreaElement>>('champ');

  readonly max = MESSAGE_INTERNE_LONGUEUR_MAX;
  readonly initiales = initiales;
  readonly teinte = teinte;

  readonly conversations = signal<ConversationView[]>([]);
  readonly chargement = signal(true);
  readonly idActive = signal<string | null>(null);
  readonly active = computed(() => this.conversations().find((c) => c.id === this.idActive()) ?? null);

  readonly fil = signal<MessageInterneView[]>([]);
  readonly chargementFil = signal(false);
  /** Il reste des messages plus anciens a charger. */
  readonly plusAnciens = signal(false);

  readonly brouillon = signal('');
  readonly envoi = signal(false);

  /** L'annuaire de l'equipe, ouvert par « Nouveau message ». */
  readonly annuaireOuvert = signal(false);
  readonly recherche = signal('');
  readonly collegues = signal<CollegueView[]>([]);
  readonly colleguesFiltres = computed(() => {
    const q = this.recherche().trim().toLowerCase();
    return this.collegues().filter((c) => !q || `${c.prenom} ${c.nom} ${c.structure}`.toLowerCase().includes(q));
  });

  /** Lot 5 : jusqu'ou chacun a recu et lu la conversation ouverte. */
  readonly reperes = signal<RepereLectureView[]>([]);
  /** Lot 5 : le message touche (ses actions), et celui dont on confirme la suppression. */
  readonly selection = signal<string | null>(null);
  readonly aConfirmer = signal<string | null>(null);
  /** Lot 5 : le message dont on regarde qui l'a lu. */
  readonly infosDe = signal<string | null>(null);
  /** Lot 5 : qui ecrit, par conversation. */
  readonly ecrivent = signal<Record<string, { prenom: string; jusqua: number }>>({});
  /** Lot 5 : les mentions proposees en tapant @. */
  readonly suggestions = signal<RepereLectureView[]>([]);
  readonly indexSuggestion = signal(0);
  private mention: { debut: number; fin: number } | null = null;
  private mentionsChoisies = new Map<string, string>();

  readonly idMoi = computed(() => this.auth.currentUser()?.id ?? null);

  // ── Lot M6a : les fichiers ─────────────────────────────────────────
  /** Ce que le selecteur propose ; le serveur tranche sur les octets. */
  readonly accepte = 'image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.txt,.csv';
  private readonly selecteur = viewChild<ElementRef<HTMLInputElement>>('selecteur');
  /** Le fichier choisi, pas encore envoye ; sa vignette si c'est une photo. */
  readonly piece = signal<File | null>(null);
  readonly apercuPiece = signal<string | null>(null);
  /** Les fichiers deja lus : leur adresse en memoire. */
  readonly urls = signal<Record<string, string>>({});
  readonly chargements = signal<Record<string, 'encours' | 'erreur'>>({});
  /** La photo agrandie. */
  readonly agrandie = signal<string | null>(null);

  // ── Lot M6b : les messages vocaux ──────────────────────────────────
  /** Le navigateur sait enregistrer (HTTPS ou localhost, et MediaRecorder). */
  readonly micro = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  readonly dureeMax = DUREE_MAX_VOCAL;
  /** La conversation pour laquelle on enregistre ; null si rien n'est en cours. */
  readonly enregistrement = signal<string | null>(null);
  readonly secondes = signal(0);
  /** Le vocal qu'on vient de demander a ecouter : lui seul demarre seul. */
  readonly aJouer = signal<string | null>(null);
  private enregistreur: MediaRecorder | null = null;
  private flux: MediaStream | null = null;
  private morceaux: Blob[] = [];
  private minuteur: ReturnType<typeof setInterval> | null = null;
  private debutVocal = 0;
  private dureeVocal = 0;
  private envoyerALaFin = false;
  /** Pendant la demande d'acces au micro : un second clic ne relance rien. */
  private demandeMicro = false;

  /** Une photo jusqu'a 1,5 Mo s'affiche seule ; au-dela, on la demande. */
  private readonly autoPhoto = effect(() => {
    for (const m of this.fil()) {
      const f = m.fichier;
      if (f && f.genre === 'IMAGE' && f.taille <= PHOTO_AUTO_OCTETS) untracked(() => this.chargerFichier(f));
    }
  });

  /** Les lignes du fil : separateurs de jour, series, coches. */
  readonly lignes = computed<Ligne[]>(() => {
    const c = this.active();
    const reperes = this.reperes();
    const moi = this.idMoi();
    const lignes: Ligne[] = [];
    let precedent: MessageInterneView | null = null;
    for (const m of this.fil()) {
      const jour = new Date(m.envoyeLe).toDateString();
      const nouveauJour = !precedent || new Date(precedent.envoyeLe).toDateString() !== jour;
      if (nouveauJour) lignes.push({ type: 'jour', cle: `j-${jour}`, libelle: this.libelleJour(m.envoyeLe) });
      const premier = nouveauJour || !precedent || precedent.expediteur.id !== m.expediteur.id
        || t(m.envoyeLe) - t(precedent.envoyeLe) > SERIE_MS;
      // Pas de coches dans le fil d'equipe pour qui n'en voit pas les lectures.
      // Lot M7 : un appel n'a pas de coches.
      const etat = m.deMoi && !m.supprime && !m.appel && !(c?.type === 'EQUIPE' && reperes.length === 0)
        ? etatMessageInterne(m.envoyeLe, reperes)
        : null;
      lignes.push({
        type: 'message', cle: m.id, m, premier, teinte: teinte(m.expediteur.id), etat,
        meCite: !!moi && m.mentions.some((x) => x.id === moi),
        segments: segments(m, moi),
      });
      precedent = m;
    }
    return lignes;
  });

  ngOnInit() {
    this.service.suivreNonLus();
    this.charger(this.route.snapshot.queryParamMap.get('c'));
    this.service.arrivees().pipe(takeUntilDestroyed(this.detruit)).subscribe((m) => this.recu(m));
    this.service.etats().pipe(takeUntilDestroyed(this.detruit)).subscribe((e) => this.etat(e));
    this.service.presences().pipe(takeUntilDestroyed(this.detruit)).subscribe((p) =>
      this.conversations.update((l) => l.map((c) => (c.autre?.id === p.idUtilisateur ? { ...c, enLigne: p.enLigne } : c))));
    this.service.ecritures().pipe(takeUntilDestroyed(this.detruit)).subscribe((e) => this.ecrit(e));
    this.service.suppressions().pipe(takeUntilDestroyed(this.detruit)).subscribe((s) => {
      if (s.idConversation === this.idActive()) {
        this.fil.update((f) => f.map((m) => (m.id === s.idMessage ? { ...m, supprime: true, contenu: '', mentions: [], fichier: null } : m)));
      }
      this.charger();
    });
    this.detruit.onDestroy(() => {
      this.service.conversationOuverte.set(null);
      // Ce que le navigateur garde en memoire pour les fichiers est rendu.
      for (const u of Object.values(this.urls())) URL.revokeObjectURL(u);
      const a = this.apercuPiece();
      if (a) URL.revokeObjectURL(a);
      // Quitter la page coupe le micro, sans rien envoyer.
      this.annulerVocal();
    });
  }

  /** L icone d un genre de fichier, pour l apercu de la liste. */
  icone(genre: string): string {
    return ({ IMAGE: 'pi-image', VIDEO: 'pi-video', AUDIO: 'pi-volume-up', VOCAL: 'pi-microphone' } as Record<string, string>)[genre] ?? 'pi-file';
  }

  /**
   * Lot M7 : « Appel video - 3 min », « Appel audio manque » (recu) ou « sans
   * reponse » (emis).
   */
  libelleAppel(ap: AppelMessageView, deMoi: boolean): string {
    const genre = ap.video ? 'VIDEO' : 'AUDIO';
    if (ap.issue === 'TERMINE') {
      const s = ap.duree ?? 0;
      const duree = s < 60 ? this.i18n.t('MESSAGERIE.APPEL.SECONDES', { n: s }) : this.i18n.t('MESSAGERIE.APPEL.MINUTES', { n: Math.round(s / 60) });
      return this.i18n.t(`MESSAGERIE.APPEL.DUREE_${genre}`, { duree });
    }
    return this.i18n.t(`MESSAGERIE.APPEL.${deMoi ? 'SANS_REPONSE' : 'MANQUE'}_${genre}`);
  }

  /** Lot M7 : appeler le collegue de la conversation ouverte. */
  appeler(video: boolean) {
    const c = this.active();
    if (c) void this.appels.appeler(c, video);
  }

  /** « 0:07 », « 4:32 ». */
  duree(secondes: number): string {
    const s = Math.max(0, Math.round(secondes));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** « 350 Ko », « 4,2 Mo ». */
  taille(octets: number): string {
    if (octets < 1024 * 1024) return this.i18n.t('MESSAGERIE.FICHIER.KO', { n: String(Math.max(1, Math.round(octets / 1024))) });
    return this.i18n.t('MESSAGERIE.FICHIER.MO', { n: (octets / (1024 * 1024)).toLocaleString(this.i18n.lang(), { maximumFractionDigits: 1 }) });
  }

  /** Choisir un fichier : trop gros, il est refuse tout de suite, sans l'envoyer. */
  choisirFichier(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const fichier = input.files?.[0] ?? null;
    input.value = '';
    if (!fichier) return;
    if (fichier.size > TAILLE_MAX_FICHIER_MESSAGE) {
      this.toastr.error(this.i18n.t('MESSAGERIE.FICHIER.TROP_GROS'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    this.retirerPiece();
    this.piece.set(fichier);
    if (fichier.type.startsWith('image/')) this.apercuPiece.set(URL.createObjectURL(fichier));
  }

  ouvrirSelecteur() { this.selecteur()?.nativeElement.click(); }

  retirerPiece() {
    const a = this.apercuPiece();
    if (a) URL.revokeObjectURL(a);
    this.apercuPiece.set(null);
    this.piece.set(null);
  }

  /** Lire un fichier joint, une seule fois : la suite vient de la memoire. */
  chargerFichier(f: FichierMessageView) {
    if (this.urls()[f.id] || this.chargements()[f.id] === 'encours') return;
    this.chargements.update((c) => ({ ...c, [f.id]: 'encours' }));
    this.service.fichier(f.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(new Blob([blob], { type: f.type }));
        this.urls.update((u) => ({ ...u, [f.id]: url }));
        this.chargements.update(({ [f.id]: _fini, ...reste }) => reste);
      },
      error: () => this.chargements.update((c) => ({ ...c, [f.id]: 'erreur' })),
    });
  }

  /** Lot M6b : ecouter un vocal le charge, puis le joue. */
  ecouter(f: FichierMessageView) {
    this.aJouer.set(f.id);
    this.chargerFichier(f);
  }

  /** Lot M6b : demander le micro, puis enregistrer. */
  async enregistrer() {
    const id = this.idActive();
    if (!this.micro || !id || this.enregistrement() || this.demandeMicro || this.envoi() || this.piece() || !this.active()?.peutEcrire) return;
    this.demandeMicro = true;
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const absent = (e as DOMException)?.name === 'NotFoundError';
      this.toastr.error(this.i18n.t(absent ? 'MESSAGERIE.VOCAL.PAS_DE_MICRO' : 'MESSAGERIE.VOCAL.MICRO_REFUSE'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    } finally {
      this.demandeMicro = false;
    }
    // On a change de conversation pendant la demande : on n'enregistre pas.
    if (this.idActive() !== id) { flux.getTracks().forEach((p) => p.stop()); return; }

    const format = FORMATS_VOCAL.find((f) => MediaRecorder.isTypeSupported?.(f));
    const enregistreur = new MediaRecorder(flux, { ...(format ? { mimeType: format } : {}), audioBitsPerSecond: 32_000 });
    this.flux = flux;
    this.enregistreur = enregistreur;
    this.morceaux = [];
    enregistreur.ondataavailable = (e) => { if (e.data.size) this.morceaux.push(e.data); };
    enregistreur.onstop = () => this.finVocal(id, enregistreur.mimeType || format || 'audio/webm');
    enregistreur.start(1000);
    this.debutVocal = Date.now();
    this.secondes.set(0);
    this.enregistrement.set(id);
    this.minuteur = setInterval(() => {
      const s = Math.floor((Date.now() - this.debutVocal) / 1000);
      this.secondes.set(Math.min(s, DUREE_MAX_VOCAL));
      if (s >= DUREE_MAX_VOCAL) {
        this.toastr.info(this.i18n.t('MESSAGERIE.VOCAL.LIMITE'));
        this.terminerVocal();
      }
    }, 250);
  }

  /** « Envoyer » : l'enregistrement s'arrete et part. */
  terminerVocal() {
    if (!this.enregistrement()) return;
    this.envoyerALaFin = true;
    this.arreterVocal();
  }

  /** La corbeille, ou quitter la conversation : rien ne part. */
  annulerVocal() {
    this.envoyerALaFin = false;
    this.arreterVocal();
  }

  private arreterVocal() {
    if (this.minuteur) { clearInterval(this.minuteur); this.minuteur = null; }
    if (!this.enregistreur) return;
    this.dureeVocal = Math.min(DUREE_MAX_VOCAL, Math.round((Date.now() - this.debutVocal) / 1000));
    const enregistreur = this.enregistreur;
    this.enregistreur = null;
    // Le micro s'eteint tout de suite : le voyant du telephone aussi.
    this.flux?.getTracks().forEach((p) => p.stop());
    this.flux = null;
    this.enregistrement.set(null);
    if (enregistreur.state !== 'inactive') enregistreur.stop();
  }

  /** Les morceaux sont tous arrives : le vocal part, s'il doit partir. */
  private finVocal(id: string, format: string) {
    const morceaux = this.morceaux;
    this.morceaux = [];
    if (!this.envoyerALaFin) return;
    this.envoyerALaFin = false;
    if (this.dureeVocal < 1 || !morceaux.length) {
      this.toastr.error(this.i18n.t('MESSAGERIE.VOCAL.TROP_COURT'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    const son = new Blob(morceaux, { type: format.split(';')[0] });
    this.envoi.set(true);
    this.service.envoyerVocal(id, son, this.dureeVocal).subscribe({
      next: (r) => {
        this.envoi.set(false);
        if (r.data && this.idActive() === id) this.fil.update((f) => [...f, r.data!]);
        this.enBas();
        this.charger(id);
      },
      error: (err) => { this.envoi.set(false); this.erreur(err); },
    });
  }

  /** Un document se telecharge sous son nom. */
  telecharger(f: FichierMessageView) {
    this.service.fichier(f.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(new Blob([blob], { type: f.type }));
        const a = document.createElement('a');
        a.href = url;
        a.download = f.nom;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      },
      error: (err) => this.erreur(err),
    });
  }

  /** Le nom affiche d'une conversation. */
  titre(c: ConversationView): string {
    return c.type === 'EQUIPE' ? this.i18n.t('MESSAGERIE.FIL_EQUIPE') : `${c.autre?.prenom ?? ''} ${c.autre?.nom ?? ''}`.trim();
  }

  /** « Aujourd'hui », « Hier », ou « Lundi 1 decembre ». */
  libelleJour(d: HorodatageApi): string {
    const date = new Date(d);
    const debut = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const ecart = Math.round((debut(new Date()) - debut(date)) / 86_400_000);
    if (ecart === 0) return this.i18n.t('MESSAGERIE.AUJOURDHUI');
    if (ecart === 1) return this.i18n.t('MESSAGERIE.HIER');
    const texte = new Intl.DateTimeFormat(this.i18n.lang() === 'en' ? 'en-GB' : 'fr-FR', {
      weekday: 'long', day: 'numeric', month: 'long',
      ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {}),
    }).format(date);
    return texte.charAt(0).toUpperCase() + texte.slice(1);
  }

  /** Qui ecrit dans cette conversation, s'il y a lieu. */
  ecritDans(idConversation: string): string | null {
    const e = this.ecrivent()[idConversation];
    return e && e.jusqua > Date.now() ? e.prenom : null;
  }

  etatLibelle(etat: EtatMessageInterne): string {
    const cles: Record<EtatMessageInterne, string> = { ENVOYE: 'MESSAGERIE.ETAT_ENVOYE', RECU: 'MESSAGERIE.ETAT_RECU', LU: 'MESSAGERIE.ETAT_LU' };
    return this.i18n.t(cles[etat]);
  }

  /** Fil d'equipe : qui a lu, qui a recu, qui attend. */
  lectures(m: MessageInterneView): { lus: RepereLectureView[]; recus: RepereLectureView[]; attente: RepereLectureView[] } {
    const envoye = t(m.envoyeLe);
    const atteint = (d: HorodatageApi | null) => !!d && t(d) >= envoye;
    const lus = this.reperes().filter((r) => atteint(r.luJusquA));
    const recus = this.reperes().filter((r) => !atteint(r.luJusquA) && atteint(r.recuJusquA));
    const attente = this.reperes().filter((r) => !atteint(r.luJusquA) && !atteint(r.recuJusquA));
    return { lus, recus, attente };
  }

  peutSupprimer(m: MessageInterneView): boolean {
    if (m.supprime) return false;
    if (this.active()?.jeModere) return true;
    return m.deMoi && Date.now() - t(m.envoyeLe) <= DELAI_SUPPRESSION_MESSAGE_MS;
  }

  /** Toucher un message montre ses actions ; le toucher de nouveau les cache. */
  toucher(m: MessageInterneView) {
    if (m.supprime) return;
    this.selection.update((s) => (s === m.id ? null : m.id));
    this.aConfirmer.set(null);
  }

  supprimer(m: MessageInterneView) {
    const id = this.idActive();
    if (!id) return;
    if (this.aConfirmer() !== m.id) {
      this.aConfirmer.set(m.id);
      return;
    }
    this.aConfirmer.set(null);
    this.selection.set(null);
    this.service.supprimer(id, m.id).subscribe({
      next: () => {
        this.fil.update((f) => f.map((x) => (x.id === m.id ? { ...x, supprime: true, contenu: '', mentions: [] } : x)));
        this.charger(id);
      },
      error: (err) => this.erreur(err),
    });
  }

  basculerInfos(m: MessageInterneView) {
    this.infosDe.update((x) => (x === m.id ? null : m.id));
  }

  charger(aOuvrir: string | null = this.idActive()) {
    this.service.conversations().subscribe({
      next: (r) => {
        const liste = r.data ?? [];
        this.conversations.set(liste);
        this.chargement.set(false);
        if (aOuvrir && liste.some((c) => c.id === aOuvrir) && aOuvrir !== this.idActive()) this.choisir(aOuvrir);
      },
      error: (err) => { this.chargement.set(false); this.erreur(err); },
    });
  }

  choisir(id: string) {
    this.idActive.set(id);
    this.service.conversationOuverte.set(id);
    this.fil.set([]);
    this.reperes.set([]);
    this.brouillon.set('');
    this.suggestions.set([]);
    this.mentionsChoisies.clear();
    // Un fichier choisi ici ne part pas a quelqu'un d'autre.
    this.retirerPiece();
    this.selection.set(null);
    this.infosDe.set(null);
    this.annuaireOuvert.set(false);
    // Lot M6b : un vocal en cours ne part pas a quelqu'un d'autre.
    this.annulerVocal();
    this.aJouer.set(null);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { c: id }, replaceUrl: true });
    this.chargementFil.set(true);
    this.service.messages(id).subscribe({
      next: (r) => {
        const messages = r.data ?? [];
        this.fil.set(messages);
        this.plusAnciens.set(messages.length === PAGE);
        this.chargementFil.set(false);
        this.lu(id);
        this.enBas();
      },
      error: (err) => { this.chargementFil.set(false); this.erreur(err); },
    });
    this.service.reperes(id).subscribe({
      next: (r) => { if (this.idActive() === id) this.reperes.set(r.data ?? []); },
      error: () => undefined,
    });
  }

  /** Revenir a la liste (telephone). */
  fermer() {
    this.idActive.set(null);
    this.service.conversationOuverte.set(null);
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  remonter() {
    const id = this.idActive();
    const premier = this.fil()[0];
    if (!id || !premier) return;
    this.service.messages(id, new Date(premier.envoyeLe).toISOString()).subscribe({
      next: (r) => {
        const anciens = r.data ?? [];
        this.fil.update((f) => [...anciens, ...f]);
        this.plusAnciens.set(anciens.length === PAGE);
      },
      error: (err) => this.erreur(err),
    });
  }

  envoyer() {
    const id = this.idActive();
    const texte = this.brouillon().trim();
    const piece = this.piece();
    if (!id || (!texte && !piece) || this.envoi() || !this.active()?.peutEcrire) return;
    if (piece) { this.envoyerPiece(id, piece, texte); return; }
    // Une mention effacee du texte n'est plus une mention.
    const mentions = [...this.mentionsChoisies].filter(([, libelle]) => texte.includes(libelle)).map(([idMembre]) => idMembre);
    this.envoi.set(true);
    this.service.envoyer(id, texte, mentions).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.brouillon.set('');
        this.mentionsChoisies.clear();
        this.suggestions.set([]);
        if (r.data) this.fil.update((f) => [...f, r.data!]);
        this.enBas();
        this.charger(id);
      },
      error: (err) => { this.envoi.set(false); this.erreur(err); },
    });
  }

  /** Lot M6a : le fichier part avec le texte saisi comme legende. */
  private envoyerPiece(id: string, piece: File, legende: string) {
    this.envoi.set(true);
    this.service.envoyerFichier(id, piece, legende).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.brouillon.set('');
        this.mentionsChoisies.clear();
        this.retirerPiece();
        if (r.data) this.fil.update((f) => [...f, r.data!]);
        this.enBas();
        this.charger(id);
      },
      error: (err) => { this.envoi.set(false); this.erreur(err); },
    });
  }

  /** La saisie : le brouillon, « ecrit... », et les mentions par @. */
  saisir(e: Event) {
    const champ = e.target as HTMLTextAreaElement;
    this.brouillon.set(champ.value);
    const id = this.idActive();
    if (id && champ.value.trim()) this.service.signalerEcriture(id);
    this.chercherMention(champ);
  }

  private chercherMention(champ: HTMLTextAreaElement) {
    const c = this.active();
    if (c?.type !== 'EQUIPE' || !c.peutEcrire) return;
    const curseur = champ.selectionStart ?? champ.value.length;
    const trouve = /(^|\s)@([^\s@]{0,30})$/.exec(champ.value.slice(0, curseur));
    if (!trouve) {
      this.mention = null;
      this.suggestions.set([]);
      return;
    }
    const q = trouve[2].toLowerCase();
    this.mention = { debut: curseur - trouve[2].length - 1, fin: curseur };
    this.suggestions.set(this.reperes()
      .filter((r) => r.prenom.toLowerCase().startsWith(q) || r.nom.toLowerCase().startsWith(q) || `${r.prenom} ${r.nom}`.toLowerCase().startsWith(q))
      .slice(0, 6));
    this.indexSuggestion.set(0);
  }

  choisirMention(r: RepereLectureView) {
    const zone = this.mention;
    if (!zone) return;
    const libelle = `@${r.prenom} ${r.nom}`;
    const avant = this.brouillon().slice(0, zone.debut);
    const apres = this.brouillon().slice(zone.fin);
    const texte = `${avant}${libelle} ${apres}`;
    this.brouillon.set(texte);
    this.mentionsChoisies.set(r.id, libelle);
    this.suggestions.set([]);
    this.mention = null;
    const champ = this.champ()?.nativeElement;
    if (champ) {
      champ.value = texte;
      const position = avant.length + libelle.length + 1;
      champ.focus();
      champ.setSelectionRange(position, position);
    }
  }

  /** Entree envoie ; Maj+Entree passe a la ligne. Avec des suggestions, les fleches choisissent. */
  touche(e: KeyboardEvent) {
    const liste = this.suggestions();
    if (liste.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const pas = e.key === 'ArrowDown' ? 1 : -1;
        this.indexSuggestion.update((i) => (i + pas + liste.length) % liste.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        this.choisirMention(liste[this.indexSuggestion()]!);
        return;
      }
      if (e.key === 'Escape') {
        this.suggestions.set([]);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.envoyer();
    }
  }

  ouvrirAnnuaire() {
    this.annuaireOuvert.set(true);
    this.recherche.set('');
    this.service.collegues().subscribe({
      next: (r) => this.collegues.set(r.data ?? []),
      error: (err) => this.erreur(err),
    });
  }

  ecrireA(c: CollegueView) {
    this.service.ouvrir(c.id).subscribe({
      next: (r) => {
        if (!r.data) return;
        const conv = r.data;
        this.conversations.update((l) => (l.some((x) => x.id === conv.id) ? l : [...l, conv]));
        this.choisir(conv.id);
      },
      error: (err) => this.erreur(err),
    });
  }

  /** Un message arrive en direct. */
  private recu(m: MessageInterneView) {
    // Il a envoye : il n'ecrit plus.
    this.ecrivent.update((e) => {
      if (!e[m.idConversation]) return e;
      const { [m.idConversation]: _, ...reste } = e;
      return reste;
    });
    if (m.idConversation === this.idActive()) {
      if (!this.fil().some((x) => x.id === m.id)) this.fil.update((f) => [...f, m]);
      this.lu(m.idConversation);
      this.enBas();
    }
    this.charger();
  }

  /** Quelqu'un a recu ou lu : les coches suivent. */
  private etat(e: EtatConversationEvent) {
    if (e.idConversation !== this.idActive()) return;
    this.reperes.update((l) => l.map((r) => (r.id === e.idUtilisateur
      ? { ...r, recuJusquA: plusTard(r.recuJusquA, e.recuJusquA), luJusquA: plusTard(r.luJusquA, e.luJusquA) }
      : r)));
  }

  private ecrit(e: EcritureEvent) {
    if (e.idUtilisateur === this.idMoi()) return;
    this.ecrivent.update((x) => ({ ...x, [e.idConversation]: { prenom: e.prenom, jusqua: Date.now() + ECRITURE_MS } }));
    setTimeout(() => this.ecrivent.update((x) => {
      const entree = x[e.idConversation];
      if (!entree || entree.jusqua > Date.now()) return x;
      const { [e.idConversation]: _, ...reste } = x;
      return reste;
    }), ECRITURE_MS + 50);
  }

  /** Descendre au dernier message. */
  private enBas() {
    setTimeout(() => {
      const zone = this.zoneFil()?.nativeElement;
      if (zone) zone.scrollTop = zone.scrollHeight;
    });
  }

  private lu(id: string) {
    this.service.marquerLu(id).subscribe({
      next: () => this.conversations.update((l) => l.map((c) => (c.id === id ? { ...c, nonLus: 0 } : c))),
      error: () => undefined,
    });
  }

  private erreur(err: unknown) {
    const e = err as { status?: number; error?: { error?: string; message?: string } };
    if (e?.status === 0) {
      this.toastr.error(this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    this.toastr.error(e?.error?.error ?? e?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
  }
}
