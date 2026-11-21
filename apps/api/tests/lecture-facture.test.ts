// « Scanner la facture » : la lecture qui remplit le formulaire.
//
// Ce que ce fichier tient :
//   - le type du fichier se juge sur son contenu, pas sur son nom ;
//   - la lecture locale sert sans IA ; l'IA sert quand elle est configuree,
//     et la lecture locale reprend si elle ne repond pas ;
//   - chaque ligne dit ce qui reste a verifier ; rien n'est enregistre ;
//   - la facture est gardee dans le dossier de la pharmacie, et une reference
//     ne peut designer que la facture de sa propre pharmacie.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn() },
    approvisionnement: { findMany: jest.fn(), findFirst: jest.fn() },
    medicament: { findMany: jest.fn() },
  },
}));
jest.mock('fs/promises', () => ({ mkdir: jest.fn(), writeFile: jest.fn(), readFile: jest.fn() }));
jest.mock('../src/services/ia.service', () => ({ iaDisponible: jest.fn() }));
jest.mock('../src/services/lecteur-facture-ia.service', () => ({ lireAvecIa: jest.fn() }));
jest.mock('../src/services/lecture-locale-facture.service', () => ({ lireImage: jest.fn(), lirePdf: jest.fn() }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import path from 'path';
import {
  doutesDe,
  factureDeLApprovisionnement,
  lireFacture,
  typeDuFichier,
  verifierJustificatif,
} from '../src/services/lecture-facture.service';
// Le lecteur IA est remplace plus haut ; sa conversion, elle, est testee pour de vrai.
const { versFactureLue } = jest.requireActual('../src/services/lecteur-facture-ia.service') as typeof import('../src/services/lecteur-facture-ia.service');

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: { findUnique: M }; approvisionnement: { findMany: M; findFirst: M }; medicament: { findMany: M } };
};
const fsp = jest.requireMock('fs/promises') as { mkdir: M; writeFile: M; readFile: M };
const { iaDisponible } = jest.requireMock('../src/services/ia.service') as { iaDisponible: M };
const { lireAvecIa } = jest.requireMock('../src/services/lecteur-facture-ia.service') as { lireAvecIa: M };
const locale = jest.requireMock('../src/services/lecture-locale-facture.service') as { lireImage: M; lirePdf: M };

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const PDF = Buffer.from('%PDF-1.7\n...');
const TEXTE = ['PHARMA-DISTRIB SARL', 'FACTURE N° FA-2026-0412', 'Date : 18/11/2026', 'Amoxicilline 500 mg gélule B/12 AM24K7 03/2030 20 12 500 250 000'].join('\n');
const CATALOGUE = [{ id: 'amox500', libelle: 'Amoxicilline 500 mg gélule', dci: 'amoxicilline', nomCommercial: null, dosage: '500 mg', forme: 'gélule' }];

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-1' });
  prisma.approvisionnement.findMany.mockResolvedValue([{ fournisseur: 'Pharma-Distrib SARL' }]);
  prisma.medicament.findMany.mockResolvedValue(CATALOGUE);
  iaDisponible.mockReturnValue(false);
  locale.lireImage.mockResolvedValue(['', TEXTE]);
});

describe('le type du fichier', () => {
  it('se juge au contenu', () => {
    expect(typeDuFichier(PNG)).toBe('png');
    expect(typeDuFichier(JPEG)).toBe('jpeg');
    expect(typeDuFichier(PDF)).toBe('pdf');
    expect(typeDuFichier(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(typeDuFichier(Buffer.from('<html>pas une facture</html>'))).toBeNull();
  });

  it('un fichier qui n est ni une image ni un PDF est refuse, et rien n est garde', async () => {
    await expect(lireFacture('u1', Buffer.from('MZ executable'))).rejects.toMatchObject({ statusCode: 400 });
    expect(fsp.writeFile).not.toHaveBeenCalled();
  });
});

describe('la lecture', () => {
  it("sans IA : lecture locale, meilleure passe, produit rapproche, facture gardee dans le dossier de la pharmacie", async () => {
    const vue = await lireFacture('u1', PNG);
    expect(locale.lireImage).toHaveBeenCalledWith(PNG);
    expect(lireAvecIa).not.toHaveBeenCalled();
    expect(vue).toMatchObject({ moteur: 'LOCAL', fournisseur: 'Pharma-Distrib SARL', numeroFacture: 'FA-2026-0412', dateFacture: '2026-11-18', avertissements: [] });
    expect(vue.lignes).toEqual([{
      libelleLu: 'Amoxicilline 500 mg gélule B/12', idMedicament: 'amox500', quantite: 20, numeroLot: 'AM24K7',
      datePeremption: '2030-03-31', prixAchatGnf: 12500, doutes: [],
    }]);
    expect(vue.justificatif).toMatch(/^facture:[0-9a-f-]{36}\.png$/);
    const [chemin] = fsp.writeFile.mock.calls[0];
    expect(chemin).toBe(path.join(process.cwd(), 'stockage-prive', 'factures', 'ph-1', vue.justificatif.slice('facture:'.length)));
  });

  it("avec l'IA configuree : c'est elle qui lit, la lecture locale ne tourne pas", async () => {
    iaDisponible.mockReturnValue(true);
    lireAvecIa.mockResolvedValue({ fournisseur: 'Laborex', numeroFacture: 'L-9', dateFacture: '2026-11-18', lignes: [] });
    const vue = await lireFacture('u1', JPEG);
    expect(lireAvecIa).toHaveBeenCalledWith(JPEG, 'jpeg');
    expect(locale.lireImage).not.toHaveBeenCalled();
    expect(vue.moteur).toBe('IA');
    expect(vue.avertissements).toEqual(['AUCUNE_LIGNE']);
  });

  it("si l'IA ne repond pas, la lecture locale reprend, et le pharmacien le sait", async () => {
    iaDisponible.mockReturnValue(true);
    lireAvecIa.mockRejectedValue(new Error('reseau'));
    const vue = await lireFacture('u1', PNG);
    expect(vue.moteur).toBe('LOCAL');
    expect(vue.avertissements).toContain('IA_INDISPONIBLE');
    expect(vue.lignes).toHaveLength(1);
  });

  it('un PDF illisible le dit, sans faire echouer la demande', async () => {
    locale.lirePdf.mockRejectedValue(new Error('PDF corrompu'));
    const vue = await lireFacture('u1', PDF);
    expect(vue.avertissements).toEqual(['PDF_ILLISIBLE', 'AUCUNE_LIGNE', 'ENTETE_INCOMPLET']);
  });
});

describe('les doutes d une ligne', () => {
  const ligne = { libelle: 'x', quantite: 10, numeroLot: 'L1', datePeremption: '2030-01-31', prixAchatGnf: 500, montantVerifie: true, quantiteDeduite: false };
  const AUJ = '2026-11-21';

  it('une ligne coherente et un produit sur : rien a verifier', () => {
    expect(doutesDe(ligne, false, AUJ)).toEqual([]);
  });

  it('une quantite deduite du montant est a verifier, pas le prix', () => {
    expect(doutesDe({ ...ligne, montantVerifie: false, quantiteDeduite: true }, false, AUJ)).toEqual(['QUANTITE']);
  });

  it('un montant qui ne tombe pas juste rend le prix douteux', () => {
    expect(doutesDe({ ...ligne, montantVerifie: false }, false, AUJ)).toEqual(['PRIX']);
  });

  it('une peremption absente ou deja passee est a verifier', () => {
    expect(doutesDe({ ...ligne, datePeremption: null }, false, AUJ)).toEqual(['PEREMPTION']);
    expect(doutesDe({ ...ligne, datePeremption: '2026-10-31' }, false, AUJ)).toEqual(['PEREMPTION']);
  });

  it('un produit incertain est a verifier', () => {
    expect(doutesDe(ligne, true, AUJ)).toEqual(['PRODUIT']);
  });
});

describe('le justificatif', () => {
  const REF = 'facture:0f8fad5b-d9cb-469f-a165-70867728950e.pdf';

  it('une facture gardee pour cette pharmacie est acceptee', async () => {
    fsp.readFile.mockResolvedValue(Buffer.from('%PDF'));
    await expect(verifierJustificatif('ph-1', REF)).resolves.toBeUndefined();
    expect(fsp.readFile).toHaveBeenCalledWith(path.join(process.cwd(), 'stockage-prive', 'factures', 'ph-1', '0f8fad5b-d9cb-469f-a165-70867728950e.pdf'));
  });

  it.each(['facture:../ph-2/0f8fad5b-d9cb-469f-a165-70867728950e.pdf', 'facture:../../.env', 'facture:x.pdf'])(
    'une reference forgee (%s) est refusee sans lire le disque',
    async (ref) => {
      await expect(verifierJustificatif('ph-1', ref)).rejects.toMatchObject({ statusCode: 400 });
      expect(fsp.readFile).not.toHaveBeenCalled();
    },
  );

  it('une facture introuvable est refusee', async () => {
    fsp.readFile.mockRejectedValue(new Error('ENOENT'));
    await expect(verifierJustificatif('ph-1', REF)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('un justificatif saisi a la main (adresse) reste accepte', async () => {
    await expect(verifierJustificatif('ph-1', 'https://exemple.gn/facture.pdf')).resolves.toBeUndefined();
  });

  it("la facture d'un approvisionnement n'est lue que dans sa propre pharmacie", async () => {
    prisma.approvisionnement.findFirst.mockResolvedValue(null);
    await expect(factureDeLApprovisionnement('u1', 'ap-autre')).rejects.toMatchObject({ statusCode: 404 });
    expect(prisma.approvisionnement.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'ap-autre', idStructure: 'ph-1' } }));
  });

  it('rend le fichier et son type', async () => {
    prisma.approvisionnement.findFirst.mockResolvedValue({ justificatifUrl: REF });
    fsp.readFile.mockResolvedValue(Buffer.from('%PDF'));
    await expect(factureDeLApprovisionnement('u1', 'ap-1')).resolves.toEqual({ contenu: Buffer.from('%PDF'), type: 'application/pdf' });
  });
});

describe("la sortie de l'IA", () => {
  it('verifie le montant, ecarte une date mal formee, ignore une ligne vide', () => {
    const f = versFactureLue({
      fournisseur: ' Laborex ', numeroFacture: 'L-9', dateFacture: '18/11/2026',
      lignes: [
        { libelle: 'Amoxicilline', quantite: 20, numeroLot: 'A1', datePeremption: '2030-03-31', prixAchatGnf: 12500, montantGnf: 250000 },
        { libelle: 'Paracetamol', quantite: 10, numeroLot: null, datePeremption: null, prixAchatGnf: 100, montantGnf: 5000 },
        { libelle: '  ', quantite: 1, numeroLot: null, datePeremption: null, prixAchatGnf: 1, montantGnf: 1 },
      ],
    });
    expect(f.fournisseur).toBe('Laborex');
    expect(f.dateFacture).toBeNull();
    expect(f.lignes).toHaveLength(2);
    expect(f.lignes[0]!.montantVerifie).toBe(true);
    expect(f.lignes[1]!.montantVerifie).toBe(false);
  });
});
