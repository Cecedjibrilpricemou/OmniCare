// services/documents-medicaux.service.ts — A3 (2026-12-26) : les documents de l'hopital.
//
// Compte rendu de sortie, certificat medical, arret de travail. Un medecin ou
// une sage-femme de l'etablissement les signe ; le patient les retrouve dans
// son espace et les imprime sous l'en-tete de l'etablissement.
//
// **Signe a l'enregistrement, jamais reecrit.** Une erreur s'annule avec un
// motif, le document reste marque « annule », et un nouveau le remplace.
// **Secret medical** : l'administration et l'accueil n'en lisent rien.
import type {
  CreerDocumentMedicalDto,
  DocumentMedicalView,
  TypeDocumentMedical,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estPraticien, nomDuPraticien, qualiteDuPraticien } from '../utils/praticien.util';
import { assertCanAccessConsultation } from './access-control.service';
import { identiteDocument } from './document-emetteur.service';
import { echapper } from './hopital.service';
import { prochainNumero } from './numero.service';
import { notifierSansBloquer } from './notification.service';

const JOUR_MS = 86_400_000;
/** Un arret de travail de plus de 90 jours se renouvelle : il ne se signe pas d'un coup. */
export const ARRET_MAX_JOURS = 90;

const LIBELLES: Record<TypeDocumentMedical, string> = {
  COMPTE_RENDU_SORTIE: "Compte rendu de sortie d'hospitalisation",
  CERTIFICAT_MEDICAL: 'Certificat médical',
  ARRET_TRAVAIL: 'Certificat d’arrêt de travail',
};

const SELECTION = {
  id: true, numero: true, type: true, idPatient: true, idStructure: true, idEpisode: true, idConsultation: true,
  contenu: true, diagnostic: true, traitement: true, suivi: true, dateDebut: true, dateFin: true,
  signeLe: true, annuleLe: true, motifAnnulation: true, idAuteur: true,
  auteur: { select: { prenom: true, nom: true, role: true } },
  structure: { select: { nom: true } },
  patient: { select: { idUtilisateur: true, dateNaissance: true, sexe: true, utilisateur: { select: { prenom: true, nom: true } } } },
  episode: { select: { numero: true, sejour: { select: { numero: true, entreeLe: true, sortieLe: true, sortieDecideeLe: true } } } },
} as const;

type Ligne = {
  id: string; numero: string; type: TypeDocumentMedical; idPatient: string; idStructure: string;
  idEpisode: string | null; idConsultation: string | null;
  contenu: string; diagnostic: string | null; traitement: string | null; suivi: string | null;
  dateDebut: Date | null; dateFin: Date | null; signeLe: Date; annuleLe: Date | null; motifAnnulation: string | null; idAuteur: string;
  auteur: { prenom: string; nom: string; role: string };
  structure: { nom: string };
  patient: { idUtilisateur: string; dateNaissance: Date | null; sexe: string | null; utilisateur: { prenom: string; nom: string } };
  episode: { numero: string; sejour: { numero: string; entreeLe: Date | null; sortieLe: Date | null; sortieDecideeLe: Date | null } | null } | null;
};

const jour = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

function vue(d: Ligne, user: JwtPayload): DocumentMedicalView {
  return {
    id: d.id,
    numero: d.numero,
    type: d.type,
    contenu: d.contenu,
    diagnostic: d.diagnostic,
    traitement: d.traitement,
    suivi: d.suivi,
    dateDebut: jour(d.dateDebut),
    dateFin: jour(d.dateFin),
    signeLe: d.signeLe.toISOString(),
    auteur: nomDuPraticien(d.auteur),
    structure: d.structure.nom,
    annule: d.annuleLe !== null,
    motifAnnulation: d.motifAnnulation,
    peutAnnuler: d.annuleLe === null && d.idAuteur === user.userId,
  };
}

// ── Qui ecrit, ou ─────────────────────────────────────────────────────

interface Contexte {
  idStructure: string;
  idPatient: string;
  idEpisode: string | null;
  idConsultation: string | null;
  sejour: { statut: string; sortieDecideeLe: Date | null; sortieLe: Date | null } | null;
}

/** L'etablissement du medecin ou de la sage-femme. */
async function etablissementDuPraticien(user: JwtPayload): Promise<string> {
  if (!estPraticien(user.role)) throw new ForbiddenError('Reserve aux medecins et aux sages-femmes');
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
  return u.idStructure;
}

/**
 * Le contexte d'un document : une hospitalisation, une visite ou une
 * consultation de l'etablissement du praticien. Rien d'autre : un certificat
 * ne se signe pas pour un patient qu'on n'a pas vu ici.
 */
async function contexte(user: JwtPayload, ref: { idSejour?: string; idEpisode?: string; idConsultation?: string }): Promise<Contexte> {
  const idStructure = await etablissementDuPraticien(user);
  if (ref.idSejour || ref.idEpisode) {
    const episode = await prisma.episodeSoins.findFirst({
      where: { idStructure, ...(ref.idSejour ? { sejour: { is: { id: ref.idSejour } } } : { id: ref.idEpisode }) },
      select: { id: true, idPatient: true, sejour: { select: { statut: true, sortieDecideeLe: true, sortieLe: true } } },
    });
    if (!episode) throw new NotFoundError('Visite introuvable dans votre etablissement');
    return { idStructure, idPatient: episode.idPatient, idEpisode: episode.id, idConsultation: null, sejour: episode.sejour };
  }
  if (ref.idConsultation) {
    await assertCanAccessConsultation(user, ref.idConsultation);
    const c = await prisma.consultation.findUnique({
      where: { id: ref.idConsultation },
      select: { id: true, idPatient: true, idEpisode: true, episode: { select: { idStructure: true, sejour: { select: { statut: true, sortieDecideeLe: true, sortieLe: true } } } } },
    });
    if (!c) throw new NotFoundError('Consultation introuvable');
    if (c.episode && c.episode.idStructure !== idStructure) throw new ForbiddenError('Cette consultation a eu lieu dans un autre etablissement');
    return { idStructure, idPatient: c.idPatient, idEpisode: c.idEpisode, idConsultation: c.id, sejour: c.episode?.sejour ?? null };
  }
  throw new ValidationError('Precisez la visite, l hospitalisation ou la consultation');
}

function lireJour(v: string | undefined, champ: string): Date {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError(`${champ} : date attendue (AAAA-MM-JJ)`);
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ValidationError(`${champ} : date invalide`);
  return d;
}

// ── Ecrire, lire, annuler ───────────────────────────────────────────────

export async function creerDocument(user: JwtPayload, dto: CreerDocumentMedicalDto, maintenant: Date = new Date()): Promise<DocumentMedicalView> {
  const ctx = await contexte(user, dto);
  const contenu = dto.contenu.trim();
  if (contenu.length < 5) throw new ValidationError('Le texte du document est trop court');

  let dateDebut: Date | null = null;
  let dateFin: Date | null = null;
  if (dto.type === 'COMPTE_RENDU_SORTIE') {
    // A la sortie : decidee par le medecin, ou deja faite.
    if (!ctx.sejour) throw new ConflictError("Un compte rendu de sortie suit une hospitalisation");
    if (!ctx.sejour.sortieDecideeLe && !ctx.sejour.sortieLe) {
      throw new ConflictError("Decidez d'abord la sortie du patient, puis redigez son compte rendu");
    }
    const deja = await prisma.documentMedical.findFirst({
      where: { idEpisode: ctx.idEpisode, type: 'COMPTE_RENDU_SORTIE', annuleLe: null },
      select: { numero: true },
    });
    if (deja) throw new ConflictError(`Un compte rendu de sortie existe deja (${deja.numero}) : annulez-le pour le refaire`);
  }
  if (dto.type === 'ARRET_TRAVAIL') {
    dateDebut = lireJour(dto.dateDebut, 'Debut de l arret');
    dateFin = lireJour(dto.dateFin, 'Fin de l arret');
    if (dateFin < dateDebut) throw new ValidationError("La fin de l'arret vient avant son debut");
    if ((dateFin.getTime() - dateDebut.getTime()) / JOUR_MS + 1 > ARRET_MAX_JOURS) {
      throw new ValidationError(`Un arret de travail dure ${ARRET_MAX_JOURS} jours au plus : renouvelez-le ensuite`);
    }
    // Un arret ne commence pas plus d'une semaine avant le jour ou on le signe.
    if (dateDebut.getTime() < maintenant.getTime() - 8 * JOUR_MS) {
      throw new ValidationError("Un arret de travail ne commence pas plus d'une semaine avant sa signature");
    }
  }
  const garde = (v?: string | null) => (v && v.trim() ? v.trim() : null);

  const d = await prisma.$transaction(async (tx) => {
    const numero = await prochainNumero('DM', tx);
    return tx.documentMedical.create({
      data: {
        numero, type: dto.type, idPatient: ctx.idPatient, idStructure: ctx.idStructure,
        idEpisode: ctx.idEpisode, idConsultation: ctx.idConsultation, idAuteur: user.userId,
        contenu,
        diagnostic: dto.type === 'COMPTE_RENDU_SORTIE' ? garde(dto.diagnostic) : null,
        traitement: dto.type === 'COMPTE_RENDU_SORTIE' ? garde(dto.traitement) : null,
        suivi: dto.type === 'COMPTE_RENDU_SORTIE' ? garde(dto.suivi) : null,
        dateDebut, dateFin, signeLe: maintenant,
      },
      select: SELECTION,
    });
  });

  // Le patient sait qu'un document l'attend ; le contenu reste dans son espace.
  await notifierSansBloquer({
    idUtilisateur: d.patient.idUtilisateur,
    type: 'RESULTATS_DISPONIBLES',
    titre: 'Un document médical vous attend',
    contenu: `${LIBELLES[d.type]} (${d.numero}), signé par ${nomDuPraticien(d.auteur)}. Retrouvez-le dans « Mes documents ».`,
    lienAction: '/patient/documents',
    metadonnees: { idDocument: d.id },
  });
  return vue(d as Ligne, user);
}

/** Les documents d'une visite, d'une hospitalisation ou d'une consultation, pour le praticien. */
export async function documentsDu(user: JwtPayload, ref: { idSejour?: string; idEpisode?: string; idConsultation?: string }): Promise<DocumentMedicalView[]> {
  const ctx = await contexte(user, ref);
  const docs = await prisma.documentMedical.findMany({
    where: ctx.idConsultation && !ctx.idEpisode ? { idConsultation: ctx.idConsultation } : { idEpisode: ctx.idEpisode },
    select: SELECTION,
    orderBy: { signeLe: 'desc' },
  });
  return (docs as Ligne[]).map((d) => vue(d, user));
}

/** Les documents du patient, signes et non annules, du plus recent au plus ancien. */
export async function mesDocuments(user: JwtPayload): Promise<DocumentMedicalView[]> {
  if (user.role !== 'PATIENT') throw new ForbiddenError('Reserve au patient');
  const docs = await prisma.documentMedical.findMany({
    where: { patient: { idUtilisateur: user.userId }, annuleLe: null },
    select: SELECTION,
    orderBy: { signeLe: 'desc' },
    take: 200,
  });
  return (docs as Ligne[]).map((d) => ({ ...vue(d, user), peutAnnuler: false }));
}

/** Le document, si l'utilisateur peut le lire : son patient, ou un praticien de l'etablissement. */
async function documentLisible(user: JwtPayload, id: string): Promise<Ligne> {
  const d = (await prisma.documentMedical.findUnique({ where: { id }, select: SELECTION })) as Ligne | null;
  if (!d) throw new NotFoundError('Document introuvable');
  if (user.role === 'PATIENT') {
    if (d.patient.idUtilisateur !== user.userId || d.annuleLe) throw new NotFoundError('Document introuvable');
    return d;
  }
  const idStructure = await etablissementDuPraticien(user);
  if (d.idStructure !== idStructure) throw new NotFoundError('Document introuvable');
  return d;
}

/** L'auteur annule son document, avec un motif. Le document reste, marque annule. */
export async function annulerDocument(user: JwtPayload, id: string, motif: string, maintenant: Date = new Date()): Promise<DocumentMedicalView> {
  const d = await documentLisible(user, id);
  if (d.idAuteur !== user.userId) throw new ForbiddenError("Seul l'auteur annule son document");
  const pris = await prisma.documentMedical.updateMany({
    where: { id, annuleLe: null },
    data: { annuleLe: maintenant, motifAnnulation: motif.trim(), idAnnulePar: user.userId },
  });
  if (pris.count !== 1) throw new ConflictError('Ce document est deja annule');
  const maj = (await prisma.documentMedical.findUniqueOrThrow({ where: { id }, select: SELECTION })) as Ligne;
  return vue(maj, user);
}

// ── Le document imprimable ─────────────────────────────────────────────

const dateFr = (d: Date | null): string =>
  d ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }) : '';

const paragraphes = (texte: string | null): string =>
  (texte ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => `<p>${echapper(l)}</p>`).join('');

/** Le texte du certificat qui ouvre le document : qui signe, pour qui. */
export function corpsDocument(d: Ligne): string {
  const p = d.patient;
  const patient = `${p.utilisateur.prenom} ${p.utilisateur.nom}`;
  const ne = p.dateNaissance ? `, né(e) le ${dateFr(p.dateNaissance)}` : '';
  const signataire = `${nomDuPraticien(d.auteur)}, ${qualiteDuPraticien(d.auteur.role).toLowerCase()}`;
  if (d.type === 'ARRET_TRAVAIL') {
    const jours = d.dateDebut && d.dateFin ? Math.round((d.dateFin.getTime() - d.dateDebut.getTime()) / JOUR_MS) + 1 : 0;
    return `<p>Je soussigné(e), ${echapper(signataire)}, certifie avoir examiné ${echapper(patient)}${echapper(ne)}, `
      + `et prescrire un arrêt de travail de ${jours} jour(s), du ${dateFr(d.dateDebut)} au ${dateFr(d.dateFin)} inclus.</p>`
      + paragraphes(d.contenu);
  }
  if (d.type === 'CERTIFICAT_MEDICAL') {
    return `<p>Je soussigné(e), ${echapper(signataire)}, certifie avoir examiné ce jour ${echapper(patient)}${echapper(ne)}.</p>`
      + paragraphes(d.contenu)
      + '<p>Certificat établi à la demande de l’intéressé(e) et remis en main propre pour faire valoir ce que de droit.</p>';
  }
  const s = d.episode?.sejour;
  const sejour = s
    ? `<p class="meta">Hospitalisation ${echapper(s.numero)}${s.entreeLe ? ` · entrée le ${dateFr(s.entreeLe)}` : ''}${(s.sortieLe ?? s.sortieDecideeLe) ? ` · sortie le ${dateFr(s.sortieLe ?? s.sortieDecideeLe)}` : ''}</p>`
    : '';
  const bloc = (titre: string, texte: string | null) => (texte ? `<h2>${titre}</h2>${paragraphes(texte)}` : '');
  return `<p>Patient : <strong>${echapper(patient)}</strong>${echapper(ne)}</p>${sejour}`
    + bloc('Résumé du séjour', d.contenu)
    + bloc('Diagnostic de sortie', d.diagnostic)
    + bloc('Traitement de sortie', d.traitement)
    + bloc('Suivi et consignes', d.suivi);
}

export async function documentImprimable(user: JwtPayload, id: string): Promise<string> {
  const d = await documentLisible(user, id);
  const identite = await identiteDocument(d.idStructure);
  const coordonnees = [identite.telephone, identite.emailContact].filter(Boolean).map(echapper).join(' &middot; ');
  const styles = [
    'body{font-family:Arial,sans-serif;color:#0d2b1a;margin:32px;font-size:13px;line-height:1.55}',
    'header{border-bottom:3px solid #2D7D46;padding-bottom:12px;margin-bottom:20px}',
    'header strong{font-size:18px;color:#2D7D46}',
    'h1{font-size:19px;margin:6px 0 2px;color:#1A5C35}',
    'h2{font-size:13px;margin:16px 0 4px;color:#1A5C35;text-transform:uppercase;letter-spacing:.05em}',
    '.meta{font-size:12px;color:#3a5848}',
    '.annule{border:2px solid #b42318;color:#b42318;padding:8px 12px;margin:12px 0;font-weight:bold}',
    '.signature{margin-top:36px;text-align:right}',
    'footer{margin-top:36px;border-top:1px solid #cfe3d6;padding-top:8px;font-size:11px;color:#3a5848}',
    '@media print{body{margin:16mm}}',
  ].join('');
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>' + echapper(LIBELLES[d.type]) + ' ' + echapper(d.numero)
    + '</title><style>' + styles + '</style></head><body>'
    + '<header><strong>' + echapper(identite.nom) + '</strong>'
    + (identite.ligneEntete ? '<div class="meta">' + echapper(identite.ligneEntete) + '</div>' : '')
    + (coordonnees ? '<div class="meta">' + coordonnees + '</div>' : '') + '</header>'
    + '<h1>' + echapper(LIBELLES[d.type]) + '</h1>'
    + '<p class="meta">N° ' + echapper(d.numero) + ' · signé le ' + dateFr(d.signeLe) + '</p>'
    + (d.annuleLe ? '<div class="annule">Document annulé le ' + dateFr(d.annuleLe) + ' : ' + echapper(d.motifAnnulation) + '</div>' : '')
    + corpsDocument(d)
    + '<div class="signature"><p>' + echapper(nomDuPraticien(d.auteur)) + '<br><span class="meta">'
    + echapper(qualiteDuPraticien(d.auteur.role)) + ' · ' + echapper(d.structure.nom) + '</span></p></div>'
    + '<footer>' + echapper(identite.copyright) + '</footer></body></html>';
}
