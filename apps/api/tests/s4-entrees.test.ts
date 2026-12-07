// S4 : ce que l'API recoit est verifie sur le serveur, avant d'etre lu.
//
//   - toute route d'ecriture qui lit son corps passe par un schema (ou figure
//     ci-dessous, avec la verification qui la remplace) ;
//   - un champ multipart hors schema a sa propre borne ;
//   - une image n'est decodee que sous une taille reelle, en pixels.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import sharp from 'sharp';
import { inventaireDesRoutes } from './outils/inventaire-routes';
import { LIBELLE_PIECE_MAX, validerPieces } from '../src/services/piece-agrement.service';
import { IMAGE_PIXELS_MAX, LECTURE_IMAGE } from '../src/utils/image-limites';
import { preparerImage } from '../src/services/fichier-message.service';

/** Les routes qui lisent leur corps sans schema, et ce qui le verifie a la place. */
const SANS_SCHEMA: Record<string, string> = {
  'admin-structure POST /structures/:id/pieces': 'libelles bornes et noms de champ confrontes a l enum (validerPieces)',
  'messagerie POST /conversations/:id/fichiers': 'legende tronquee a la longueur d un message (enregistrerFichier)',
  'messagerie POST /conversations/:id/vocaux': 'duree : entier de 1 a DUREE_MAX_VOCAL (envoyerVocal)',
  'webhook-chapchap POST /chapchap': 'signature HMAC sur les octets bruts, avant toute lecture',
};

const ECRITURES = ['POST', 'PUT', 'PATCH'];
const lisentLeCorps = (code: string) => /req\.body\b/.test(code);
const valide = (code: string) => /safeParse\(req\.body\)|\.parse\(req\.body\)/.test(code);

describe('S4 entrees : toute ecriture verifie son corps', () => {
  const routes = inventaireDesRoutes().filter((r) => ECRITURES.includes(r.methode));

  it('chaque route qui lit son corps passe par un schema, ou figure dans la liste', () => {
    const fautives = routes
      .filter((r) => lisentLeCorps(r.code))
      .filter((r) => !valide(r.code) && !r.intermediaires.some(valide))
      .map((r) => r.clef)
      .filter((clef) => !SANS_SCHEMA[clef]);
    expect(fautives).toEqual([]);
  });

  it('chaque exception existe encore, et lit encore son corps sans schema', () => {
    for (const clef of Object.keys(SANS_SCHEMA)) {
      const r = routes.find((x) => x.clef === clef);
      expect({ clef, existe: !!r }).toEqual({ clef, existe: true });
      expect({ clef, sansSchema: !!r && lisentLeCorps(r.code) && !valide(r.code) && !r.intermediaires.some(valide) })
        .toEqual({ clef, sansSchema: true });
    }
  });
});

describe('S4 entrees : le libelle d une piece « Autre »', () => {
  const pdf = Buffer.from('%PDF-1.4\n%contenu');

  it('est accepte jusqu a sa borne', () => {
    // Le libelle passe : seul le reste du dossier manque.
    expect(() => validerPieces('CHU', [{ fieldname: 'AUTRE', buffer: pdf }], { AUTRE: 'a'.repeat(LIBELLE_PIECE_MAX) }))
      .toThrow('Dossier incomplet');
  });

  it('est refuse au-dela, au lieu d entrer en base', () => {
    expect(() => validerPieces('CHU', [{ fieldname: 'AUTRE', buffer: pdf }], { AUTRE: 'a'.repeat(LIBELLE_PIECE_MAX + 1) }))
      .toThrow(`${LIBELLE_PIECE_MAX} caractères`);
  });
});

describe('S4 entrees : la taille reelle des images', () => {
  it('chaque lecture d une image recue porte la limite de pixels', () => {
    const fichiers: string[] = [];
    const parcourir = (dossier: string) => {
      for (const nom of readdirSync(dossier)) {
        const chemin = join(dossier, nom);
        if (statSync(chemin).isDirectory()) { if (nom !== 'generated') parcourir(chemin); }
        else if (nom.endsWith('.ts')) fichiers.push(chemin);
      }
    };
    parcourir(join(__dirname, '..', 'src'));
    const sansLimite = fichiers.flatMap((f) => readFileSync(f, 'utf8').split(/\r?\n/)
      .map((ligne, i) => ({ ligne, i }))
      .filter(({ ligne }) => /\bsharp\(/.test(ligne) && !/^\s*(\/\/|\/?\*)/.test(ligne))
      // Une image que nous venons de fabriquer nous-memes (pixels bruts) n'a
      // pas a etre bornee : elle ne vient de personne.
      .filter(({ ligne }) => !ligne.includes('LECTURE_IMAGE') && !ligne.includes('raw:'))
      .map(({ i }) => `${f.split(/[\\/]src[\\/]/)[1]}:${i + 1}`));
    expect(sansLimite).toEqual([]);
  });

  it('la limite est bien plus basse que celle de sharp par defaut, et passee telle quelle', () => {
    expect(IMAGE_PIXELS_MAX).toBeLessThan(268_402_689);
    expect(IMAGE_PIXELS_MAX).toBeGreaterThanOrEqual(50_000_000);
    expect(LECTURE_IMAGE).toEqual({ limitInputPixels: IMAGE_PIXELS_MAX });
  });

  it('une photo qui annonce plus de pixels est refusee avant d etre decodee', async () => {
    // 8 100 x 8 000 = 64,8 millions de pixels, d'une seule couleur : quelques
    // dizaines de kilo-octets en PNG, plus de 250 Mo une fois decodee.
    const piege = await sharp({ create: { width: 8_100, height: 8_000, channels: 3, background: '#ffffff' } }).png().toBuffer();
    expect(piege.length).toBeLessThan(2 * 1024 * 1024);
    await expect(preparerImage(piege, 'image/png')).rejects.toThrow();
  }, 60_000);
});
