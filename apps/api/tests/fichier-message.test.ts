// Lot M6a (2026-12-06) : les fichiers joints de la messagerie.
//
// Ce que ce fichier tient :
//   - le type vient des octets : un fichier renomme ne passe pas pour un autre,
//     et rien qu'un navigateur interpreterait (HTML, SVG) n'est accepte ;
//   - le chiffrement se relit, et un octet change le rend illisible ;
//   - sans cle, aucun fichier ;
//   - une photo est reduite et perd ses metadonnees (le lieu de la prise).
import sharp from 'sharp';
import { env } from '../src/config/env';
import {
  chiffrerFichier, dechiffrerFichier, fichiersActives, nomSur, preparerImage, reconnaitreFichier,
} from '../src/services/fichier-message.service';

const CLE = 'ab'.repeat(32);
const octets = (...p: (number[] | string)[]) => Buffer.concat(p.map((x) => (typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from(x))));
const iso = (marque: string) => octets([0, 0, 0, 0x18], 'ftyp', marque, [0, 0, 0, 0]);

const avant = env.MESSAGERIE_FICHIERS_KEY;
beforeEach(() => { (env as { MESSAGERIE_FICHIERS_KEY?: string }).MESSAGERIE_FICHIERS_KEY = CLE; });
afterAll(() => { (env as { MESSAGERIE_FICHIERS_KEY?: string }).MESSAGERIE_FICHIERS_KEY = avant; });

describe('reconnaitre un fichier par ses octets', () => {
  it.each([
    ['photo.jpg', octets([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'image/jpeg', 'IMAGE'],
    ['capture.png', octets([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), 'image/png', 'IMAGE'],
    ['anim.gif', octets('GIF89a', [0, 0]), 'image/gif', 'IMAGE'],
    ['photo.webp', octets('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 '), 'image/webp', 'IMAGE'],
    ['video.mp4', iso('isom'), 'video/mp4', 'VIDEO'],
    ['video.mov', iso('qt  '), 'video/quicktime', 'VIDEO'],
    ['video.3gp', iso('3gp4'), 'video/3gpp', 'VIDEO'],
    ['son.m4a', iso('M4A '), 'audio/mp4', 'AUDIO'],
    ['son.ogg', octets('OggS', [0, 2]), 'audio/ogg', 'AUDIO'],
    ['son.mp3', octets('ID3', [3, 0, 0]), 'audio/mpeg', 'AUDIO'],
    ['son.wav', octets('RIFF', [0, 0, 0, 0], 'WAVE', 'fmt '), 'audio/wav', 'AUDIO'],
    ['resultats.pdf', octets('%PDF-1.7\n'), 'application/pdf', 'DOCUMENT'],
    ['rapport.docx', octets([0x50, 0x4b, 0x03, 0x04, 0x14, 0]), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'DOCUMENT'],
    ['ancien.xls', octets([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]), 'application/vnd.ms-excel', 'DOCUMENT'],
    ['notes.txt', octets('Garde de nuit : 3 entrees, rien a signaler.'), 'text/plain', 'DOCUMENT'],
    ['stock.csv', octets('produit;quantite\nparacetamol;12\n'), 'text/csv', 'DOCUMENT'],
  ])('%s', (nom, contenu, type, genre) => {
    expect(reconnaitreFichier(contenu, nom)).toEqual({ type, genre });
  });

  it('un son dans un conteneur video reste un son quand le navigateur le dit', () => {
    const webm = octets([0x1a, 0x45, 0xdf, 0xa3, 0]);
    expect(reconnaitreFichier(webm, 'vocal.webm', 'audio/webm')).toEqual({ type: 'audio/webm', genre: 'AUDIO' });
    expect(reconnaitreFichier(webm, 'clip.webm', 'video/webm')).toEqual({ type: 'video/webm', genre: 'VIDEO' });
  });

  it.each([
    ['page.html', octets('<!doctype html><script>alert(1)</script>')],
    ['dessin.svg', octets('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')],
    ['programme.exe', octets('MZ', [0x90, 0])],
    ['archive.zip', octets([0x50, 0x4b, 0x03, 0x04, 0x14, 0])],
    // Un HTML renomme en .jpg n est pas une photo.
    ['photo.jpg', octets('<html>pas une photo</html>')],
    ['binaire.txt', octets('abc', [0, 1, 2])],
    ['photo.heic', iso('heic')],
  ])('refuse %s', (nom, contenu) => {
    expect(reconnaitreFichier(contenu, nom)).toBeNull();
  });
});

describe('le nom', () => {
  it('sans chemin, sans caractere de controle, borne, jamais vide', () => {
    expect(nomSur('C:\\Users\\moi\\Résultats.pdf')).toBe('Résultats.pdf');
    expect(nomSur('../../etc/passwd')).toBe('passwd');
    expect(nomSur('a\u0000b"c.txt')).toBe('abc.txt');
    expect(nomSur('   ')).toBe('fichier');
    const long = nomSur(`${'x'.repeat(300)}.pdf`);
    expect(long).toHaveLength(120);
    expect(long.endsWith('.pdf')).toBe(true);
  });
});

describe('le chiffrement', () => {
  it('se relit, et ne ressemble pas au fichier', () => {
    const clair = Buffer.from('%PDF-1.7 compte rendu confidentiel');
    const chiffre = chiffrerFichier(clair);
    expect(chiffre.includes(Buffer.from('confidentiel'))).toBe(false);
    expect(dechiffrerFichier(chiffre).equals(clair)).toBe(true);
  });

  it('un octet change le rend illisible', () => {
    const chiffre = chiffrerFichier(Buffer.from('bonjour'));
    chiffre[chiffre.length - 1] ^= 0xff;
    expect(() => dechiffrerFichier(chiffre)).toThrow();
  });

  it('sans cle, aucun fichier', () => {
    (env as { MESSAGERIE_FICHIERS_KEY?: string }).MESSAGERIE_FICHIERS_KEY = undefined;
    expect(fichiersActives()).toBe(false);
    expect(() => chiffrerFichier(Buffer.from('x'))).toThrow(/pas encore active/);
  });
});

describe('une photo', () => {
  it('est reduite a 2048 px et perd ses metadonnees', async () => {
    const grande = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#3a7' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Make: 'Telephone', Copyright: 'lieu secret' } } })
      .toBuffer();
    expect((await sharp(grande).metadata()).exif).toBeDefined();

    const reduite = await preparerImage(grande, 'image/jpeg');
    const meta = await sharp(reduite).metadata();
    expect(meta.width).toBe(2048);
    expect(meta.height).toBe(1024);
    expect(meta.exif).toBeUndefined();
  });

  it('une photo illisible est refusee', async () => {
    await expect(preparerImage(Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2]), 'image/jpeg')).rejects.toThrow(/illisible/);
  });
});
