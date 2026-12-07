// Lot M6a (2026-12-06) : les fichiers joints de la messagerie interne.
//
// Photos, videos, audios, documents, 25 Mo au plus. Trois regles :
//   - **le type vient des octets**, jamais de l'en-tete du navigateur : un
//     fichier renomme ne passe pas pour un autre. Rien d'executable, rien
//     qu'un navigateur interpreterait (HTML, SVG) ;
//   - **chiffre au repos avec sa propre cle** (MESSAGERIE_FICHIERS_KEY), pas
//     celle des champs de la base : une fuite de l'une n'ouvre pas l'autre ;
//   - **jamais sous `uploads/`**, servi sans authentification : le fichier vit
//     dans `stockage-prive/messagerie/`, et seule une route gardee le rend.
//
// Une photo est reduite (2048 px au plus) et perd ses metadonnees : une photo
// de telephone porte souvent l'endroit ou elle a ete prise.
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import sharp from 'sharp';

import { env } from '../config/env';
import { logger } from '../config/logger';
import { GenreFichier } from '../config/generated/client/client';
import { ValidationError } from '../utils/app-error';
import { LECTURE_IMAGE } from '../utils/image-limites';

/** 25 Mo : une video courte de telephone, un document scanne de plusieurs pages. */
export { TAILLE_MAX_FICHIER_MESSAGE } from '@baobaoheath/shared-types';

/** Le cote le plus long d'une photo, apres reduction. */
const COTE_MAX_PHOTO = 2048;

const DOSSIER = path.join(process.cwd(), 'stockage-prive', 'messagerie');

const ALGORITHME = 'aes-256-gcm';
const VERSION = Buffer.from('KMF1', 'latin1');
const IV = 12;
const ETIQUETTE = 16;

export interface FichierReconnu {
  type: string;
  genre: GenreFichier;
}

// ── La cle ───────────────────────────────────────────────────────────

let avertie = false;

function cle(): Buffer | null {
  const hex = env.MESSAGERIE_FICHIERS_KEY;
  if (!hex) return null;
  if (!avertie && hex.toLowerCase() === env.DB_ENCRYPTION_KEY.toLowerCase()) {
    avertie = true;
    logger.warn('[MESSAGERIE] MESSAGERIE_FICHIERS_KEY est identique a DB_ENCRYPTION_KEY : donnez-lui sa propre valeur.');
  }
  return Buffer.from(hex, 'hex');
}

/** Sans cle, la messagerie marche, mais refuse les fichiers. */
export function fichiersActives(): boolean {
  return cle() !== null;
}

function cleObligatoire(): Buffer {
  const k = cle();
  if (!k) throw new ValidationError("L'envoi de fichiers n'est pas encore active sur ce serveur.");
  return k;
}

/** [KMF1][iv][etiquette][chiffre] : la version d'abord, pour pouvoir changer un jour. */
export function chiffrerFichier(clair: Buffer): Buffer {
  const iv = randomBytes(IV);
  const c = createCipheriv(ALGORITHME, cleObligatoire(), iv);
  const chiffre = Buffer.concat([c.update(clair), c.final()]);
  return Buffer.concat([VERSION, iv, c.getAuthTag(), chiffre]);
}

export function dechiffrerFichier(donnees: Buffer): Buffer {
  if (!donnees.subarray(0, VERSION.length).equals(VERSION)) throw new Error('Fichier de messagerie illisible (version)');
  const debut = VERSION.length;
  const iv = donnees.subarray(debut, debut + IV);
  const etiquette = donnees.subarray(debut + IV, debut + IV + ETIQUETTE);
  const d = createDecipheriv(ALGORITHME, cleObligatoire(), iv);
  d.setAuthTag(etiquette);
  return Buffer.concat([d.update(donnees.subarray(debut + IV + ETIQUETTE)), d.final()]);
}

// ── Reconnaitre le type ──────────────────────────────────────────────

const debutePar = (b: Buffer, sig: number[] | string, decalage = 0) => {
  const s = typeof sig === 'string' ? Buffer.from(sig, 'latin1') : Buffer.from(sig);
  return b.length >= decalage + s.length && b.subarray(decalage, decalage + s.length).equals(s);
};

const extension = (nom: string) => path.extname(nom).slice(1).toLowerCase();

/** Les documents bureautiques sont des archives (ZIP) ou des conteneurs OLE : l'extension departage. */
const BUREAUTIQUE_ZIP: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
};
const BUREAUTIQUE_OLE: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};

/** Un texte brut : de l'UTF-8 valide, sans octet nul. */
function estTexte(b: Buffer): boolean {
  if (b.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
    return true;
  } catch {
    return false;
  }
}

/**
 * Le type reel d'un fichier, lu dans ses octets de tete - ou `null` s'il
 * n'est pas de ceux qu'on accepte. `typeDeclare` ne sert qu'a departager un
 * conteneur WebM ou MP4 qui ne contient que du son.
 */
export function reconnaitreFichier(b: Buffer, nom: string, typeDeclare = ''): FichierReconnu | null {
  const ext = extension(nom);
  const sonDeclare = typeDeclare.startsWith('audio/');

  // Images
  if (debutePar(b, [0xff, 0xd8, 0xff])) return { type: 'image/jpeg', genre: GenreFichier.IMAGE };
  if (debutePar(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: 'image/png', genre: GenreFichier.IMAGE };
  if (debutePar(b, 'GIF87a') || debutePar(b, 'GIF89a')) return { type: 'image/gif', genre: GenreFichier.IMAGE };
  if (debutePar(b, 'RIFF') && debutePar(b, 'WEBP', 8)) return { type: 'image/webp', genre: GenreFichier.IMAGE };

  // Conteneurs ISO (MP4, MOV, 3GP, M4A) : la marque suit « ftyp ».
  if (debutePar(b, 'ftyp', 4)) {
    const marque = b.subarray(8, 12).toString('latin1');
    if (marque.startsWith('heic') || marque.startsWith('heix') || marque.startsWith('mif1') || marque.startsWith('avif')) return null;
    if (marque === 'M4A ' || (sonDeclare && marque !== 'qt  ')) return { type: 'audio/mp4', genre: GenreFichier.AUDIO };
    if (marque === 'qt  ') return { type: 'video/quicktime', genre: GenreFichier.VIDEO };
    if (marque.startsWith('3gp') || marque.startsWith('3g2')) return { type: 'video/3gpp', genre: GenreFichier.VIDEO };
    return { type: 'video/mp4', genre: GenreFichier.VIDEO };
  }
  // WebM / Matroska
  if (debutePar(b, [0x1a, 0x45, 0xdf, 0xa3])) {
    return sonDeclare ? { type: 'audio/webm', genre: GenreFichier.AUDIO } : { type: 'video/webm', genre: GenreFichier.VIDEO };
  }

  // Sons
  if (debutePar(b, 'OggS')) return { type: 'audio/ogg', genre: GenreFichier.AUDIO };
  if (debutePar(b, 'RIFF') && debutePar(b, 'WAVE', 8)) return { type: 'audio/wav', genre: GenreFichier.AUDIO };
  if (debutePar(b, 'ID3') || debutePar(b, [0xff, 0xfb]) || debutePar(b, [0xff, 0xf3]) || debutePar(b, [0xff, 0xf2])) {
    return { type: 'audio/mpeg', genre: GenreFichier.AUDIO };
  }
  if (debutePar(b, [0xff, 0xf1]) || debutePar(b, [0xff, 0xf9])) return { type: 'audio/aac', genre: GenreFichier.AUDIO };

  // Documents
  if (debutePar(b, '%PDF-')) return { type: 'application/pdf', genre: GenreFichier.DOCUMENT };
  if (debutePar(b, [0x50, 0x4b, 0x03, 0x04]) && BUREAUTIQUE_ZIP[ext]) return { type: BUREAUTIQUE_ZIP[ext]!, genre: GenreFichier.DOCUMENT };
  if (debutePar(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) && BUREAUTIQUE_OLE[ext]) {
    return { type: BUREAUTIQUE_OLE[ext]!, genre: GenreFichier.DOCUMENT };
  }
  if ((ext === 'txt' || ext === 'csv') && b.length > 0 && estTexte(b)) {
    return { type: ext === 'csv' ? 'text/csv' : 'text/plain', genre: GenreFichier.DOCUMENT };
  }
  return null;
}

/** Un nom sans chemin ni caractere de controle, 120 caracteres au plus, jamais vide. */
export function nomSur(nom: string): string {
  // eslint-disable-next-line no-control-regex
  const propre = path.basename(nom.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f"]/g, '').trim();
  if (!propre) return 'fichier';
  if (propre.length <= 120) return propre;
  const ext = path.extname(propre).slice(0, 10);
  return propre.slice(0, 120 - ext.length) + ext;
}

/**
 * Une photo reduite et sans metadonnees. Le GIF reste tel quel (anime). Une
 * photo que la bibliotheque ne lit pas est refusee : elle ne s'afficherait pas.
 */
export async function preparerImage(contenu: Buffer, type: string): Promise<Buffer> {
  if (type === 'image/gif') return contenu;
  try {
    const image = sharp(contenu, { ...LECTURE_IMAGE, failOn: 'error' })
      .rotate()
      .resize({ width: COTE_MAX_PHOTO, height: COTE_MAX_PHOTO, fit: 'inside', withoutEnlargement: true });
    if (type === 'image/png') return await image.png({ compressionLevel: 9 }).toBuffer();
    if (type === 'image/webp') return await image.webp({ quality: 82 }).toBuffer();
    return await image.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  } catch {
    throw new ValidationError('Cette photo est illisible : reprenez-la ou envoyez-la comme document.');
  }
}

// ── Le disque ────────────────────────────────────────────────────────

const chemin = (id: string) => {
  if (!/^[a-z0-9]+$/i.test(id)) throw new Error('Identifiant de fichier invalide');
  return path.join(DOSSIER, `${id}.bin`);
};

export async function ecrireFichier(id: string, clair: Buffer): Promise<void> {
  await fs.mkdir(DOSSIER, { recursive: true });
  await fs.writeFile(chemin(id), chiffrerFichier(clair), { mode: 0o600 });
}

export async function lireFichierDisque(id: string): Promise<Buffer> {
  return dechiffrerFichier(await fs.readFile(chemin(id)));
}

/** Effacer pour de bon ; un fichier deja absent n'est pas une erreur. */
export async function effacerFichier(id: string): Promise<void> {
  try {
    await fs.unlink(chemin(id));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.error('[MESSAGERIE] fichier non efface', { id, erreur: (e as Error).message });
    }
  }
}
