// Les demandes d'ajout d'un medicament au catalogue national.
//
// Ce que ce fichier tient :
//   - la pharmacie se deduit du compte, jamais d'un parametre ;
//   - une seconde demande du meme produit, encore en attente, est refusee ;
//   - les super admins actifs sont prevenus, le demandeur aussi a la decision ;
//   - accepter cree le produit pour tout le pays (corrige au besoin), ou
//     rattache a un produit national deja la - jamais a l'article d'une officine ;
//   - une AMM deja au catalogue bloque la creation d'un doublon ;
//   - une demande deja traitee ne se traite pas deux fois ;
//   - les suggestions : meme AMM d'abord, puis ce qui ressemble.
jest.mock('../src/config/prisma', () => {
  const p = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    demandeProduit: { findMany: jest.fn(), create: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn() },
    medicament: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma: p };
});
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn() }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { accepter, creerDemande, listerPourAdmin, mesDemandes, refuser, suggestionsPour } from '../src/services/demande-produit.service';
import { accepterDemandeProduitSchema, creerDemandeProduitSchema, refuserDemandeProduitSchema } from '../src/validators/api.schemas';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: Record<string, M>; demandeProduit: Record<string, M>; medicament: Record<string, M>; $transaction: M };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const { prochainNumero } = jest.requireMock('../src/services/numero.service') as { prochainNumero: M };
const dp = prisma.demandeProduit;
const med = prisma.medicament;

const PHARMACIEN = { userId: 'u-ph', role: 'PHARMACIEN' } as JwtPayload;
const ADMIN = { userId: 'u-sa', role: 'SUPER_ADMIN' } as JwtPayload;
const T0 = new Date('2026-11-22T10:00:00Z');
const demande = (o: Record<string, unknown> = {}) => ({
  id: 'dp-1', numero: 'DP-2026-000001', libelle: 'Artesunate 60 mg injectable', dci: 'Artesunate', forme: 'Poudre injectable',
  dosage: '60 mg', nomCommercial: null, numeroAmm: 'GN-1234', laboratoire: null, commentaire: null,
  statut: 'EN_ATTENTE', motifRefus: null, creeLe: T0, traiteLe: null, medicament: null, ...o,
});
const DTO = { libelle: ' Artesunate 60 mg injectable ', dci: 'Artesunate', forme: 'Poudre injectable', dosage: '60 mg', numeroAmm: ' gn-1234 ', commentaire: '  ' };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prochainNumero.mockResolvedValue('DP-2026-000001');
  prisma.utilisateur['findUnique']!.mockResolvedValue({ structure: { id: 'st-1', nom: 'Pharmacie du Port' } });
  prisma.utilisateur['findMany']!.mockResolvedValue([{ id: 'sa-1' }, { id: 'sa-2' }]);
  dp['findMany']!.mockResolvedValue([]);
  dp['create']!.mockResolvedValue(demande());
  dp['findUnique']!.mockResolvedValue({ ...demande(), idDemandeur: 'u-ph' });
  dp['updateMany']!.mockResolvedValue({ count: 1 });
  dp['findUniqueOrThrow']!.mockResolvedValue(demande({ statut: 'ACCEPTEE', medicament: { id: 'med-9', libelle: 'Artesunate 60 mg injectable' } }));
  med['findFirst']!.mockResolvedValue(null);
  med['create']!.mockResolvedValue({ id: 'med-9' });
});

describe('creerDemande', () => {
  it('rattache la demande a la pharmacie du compte, champs nettoyes, AMM en majuscules', async () => {
    const vue = await creerDemande(PHARMACIEN, DTO);
    expect(dp['create']).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      numero: 'DP-2026-000001', libelle: 'Artesunate 60 mg injectable', numeroAmm: 'GN-1234', commentaire: null,
      idStructure: 'st-1', idDemandeur: 'u-ph',
    }) }));
    expect(vue.creeLe).toBe(T0.toISOString());
  });

  it('previent chaque super admin actif, avec le lien vers la file', async () => {
    await creerDemande(PHARMACIEN, DTO);
    expect(prisma.utilisateur['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: { role: 'SUPER_ADMIN', estActif: true } }));
    expect(notifierSansBloquer).toHaveBeenCalledTimes(2);
    expect(notifierSansBloquer.mock.calls[0][0]).toEqual(expect.objectContaining({
      idUtilisateur: 'sa-1', type: 'DEMANDE_PRODUIT', lienAction: '/admin/demandes-produits',
    }));
  });

  it('refuse un compte sans pharmacie', async () => {
    prisma.utilisateur['findUnique']!.mockResolvedValue({ structure: null });
    await expect(creerDemande(PHARMACIEN, DTO)).rejects.toThrow(/Aucune pharmacie/);
    expect(dp['create']).not.toHaveBeenCalled();
  });

  it('refuse le meme produit deja en attente, accents et casse ignores', async () => {
    dp['findMany']!.mockResolvedValue([{ numero: 'DP-2026-000007', libelle: 'ARTÉSUNATE 60 MG INJECTABLE' }]);
    await expect(creerDemande(PHARMACIEN, DTO)).rejects.toThrow(/DP-2026-000007/);
    expect(dp['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: { idStructure: 'st-1', statut: 'EN_ATTENTE' } }));
    expect(dp['create']).not.toHaveBeenCalled();
  });
});

describe('mesDemandes', () => {
  it('ne lit que les demandes de sa pharmacie', async () => {
    dp['findMany']!.mockResolvedValue([demande()]);
    await mesDemandes(PHARMACIEN);
    expect(dp['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: { idStructure: 'st-1' } }));
  });
});

describe('suggestionsPour', () => {
  const catalogue = [
    { id: 'a', libelle: 'Paracetamol 500 mg', dci: 'Paracetamol', forme: 'Comprime', dosage: '500 mg', numeroAmm: null },
    { id: 'b', libelle: 'Artesun 60', dci: 'Artesunate', forme: 'Injectable', dosage: '60 mg', numeroAmm: null },
    { id: 'c', libelle: 'Produit au nom sans rapport', dci: null, forme: null, dosage: null, numeroAmm: 'GN-1234' },
  ];
  it('met la meme AMM en tete, puis ce qui ressemble, et laisse le reste', () => {
    const s = suggestionsPour(demande(), catalogue);
    expect(s.map((x) => x.id)).toEqual(['c', 'b']);
    expect(s[0]).toEqual(expect.objectContaining({ memeAmm: true, ressemblance: 1 }));
    expect(s[1]!.memeAmm).toBe(false);
  });

  it('a molecule et dosage egaux, le nom le plus proche passe devant', () => {
    const s = suggestionsPour(
      { libelle: 'Amoxicilline 500 mg gelule', dci: 'Amoxicilline', dosage: '500 mg', numeroAmm: null },
      [
        { id: 'marque', libelle: 'Clamoxyl 500mg', dci: 'Amoxicilline', forme: 'Gelule', dosage: '500mg', numeroAmm: null },
        { id: 'generique', libelle: 'Amoxicilline 500 mg', dci: 'Amoxicilline', forme: 'Gelule', dosage: '500 mg', numeroAmm: null },
      ],
    );
    expect(s.map((x) => x.id)).toEqual(['generique', 'marque']);
  });
});

describe('listerPourAdmin', () => {
  it('joint les suggestions aux demandes en attente, depuis le catalogue national seul', async () => {
    const qui = { structure: { id: 'st-1', nom: 'Pharmacie du Port' }, demandeur: { prenom: 'A', nom: 'B' } };
    dp['findMany']!.mockResolvedValue([{ ...demande(), ...qui }, { ...demande({ id: 'dp-2', statut: 'REFUSEE' }), ...qui }]);
    med['findMany']!.mockResolvedValue([]);
    const liste = await listerPourAdmin(undefined);
    expect(med['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: { idStructure: null, estActif: true } }));
    expect(liste[0]!.suggestions).toEqual([]);
    expect(liste[1]!.suggestions).toBeUndefined();
    expect(liste[0]!.structure?.nom).toBe('Pharmacie du Port');
  });
});

describe('accepter', () => {
  it('cree le produit national avec les corrections du super admin', async () => {
    await accepter(ADMIN, 'dp-1', { libelle: 'Artesunate 60 mg poudre pour injection', prixUnitaireGnf: 45000, listeEssentielle: true });
    expect(med['create']).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      libelle: 'Artesunate 60 mg poudre pour injection', dci: 'Artesunate', numeroAmm: 'GN-1234',
      categorie: 'MEDICAMENT', prixUnitaireGnf: 45000, listeEssentielle: true, estActif: true,
    }) }));
    const data = med['create']!.mock.calls[0][0].data;
    expect(data.idStructure).toBeUndefined();
    expect(data.rechercheTexte).toContain('artesunate');
    expect(dp['updateMany']).toHaveBeenCalledWith({
      where: { id: 'dp-1', statut: 'EN_ATTENTE' },
      data: expect.objectContaining({ statut: 'ACCEPTEE', idMedicament: 'med-9', idTraitePar: 'u-sa' }),
    });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'u-ph', type: 'DEMANDE_PRODUIT_TRAITEE', lienAction: '/pharmacien/demandes-produits',
    }));
  });

  it("refuse de creer un doublon d'AMM, et nomme le produit deja la", async () => {
    med['findFirst']!.mockResolvedValue({ libelle: 'Artesun 60' });
    await expect(accepter(ADMIN, 'dp-1', {})).rejects.toThrow(/Artesun 60/);
    expect(med['create']).not.toHaveBeenCalled();
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('rattache a un produit national, sans rien creer', async () => {
    med['findFirst']!.mockResolvedValue({ id: 'med-3' });
    await accepter(ADMIN, 'dp-1', { idMedicamentExistant: 'med-3' });
    expect(med['findFirst']).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'med-3', idStructure: null, estActif: true } }));
    expect(med['create']).not.toHaveBeenCalled();
    expect(dp['updateMany']).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ idMedicament: 'med-3' }) }));
  });

  it("refuse de rattacher a l'article d'une officine ou a un produit retire", async () => {
    await expect(accepter(ADMIN, 'dp-1', { idMedicamentExistant: 'med-officine' })).rejects.toThrow(/catalogue national/);
    expect(dp['updateMany']).not.toHaveBeenCalled();
  });

  it('ne traite pas deux fois une demande', async () => {
    dp['findUnique']!.mockResolvedValue({ ...demande({ statut: 'ACCEPTEE' }), idDemandeur: 'u-ph' });
    await expect(accepter(ADMIN, 'dp-1', {})).rejects.toThrow(/deja ete traitee/);
    expect(med['create']).not.toHaveBeenCalled();
  });

  it('deux super admins en meme temps : le second echoue, sans notifier', async () => {
    dp['updateMany']!.mockResolvedValue({ count: 0 });
    await expect(accepter(ADMIN, 'dp-1', {})).rejects.toThrow(/deja ete traitee/);
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('une demande inconnue', async () => {
    dp['findUnique']!.mockResolvedValue(null);
    await expect(accepter(ADMIN, 'dp-x', {})).rejects.toThrow(/introuvable/);
  });
});

describe('refuser', () => {
  it('enregistre le motif et le dit au demandeur', async () => {
    dp['findUniqueOrThrow']!.mockResolvedValue(demande({ statut: 'REFUSEE', motifRefus: 'Pas d AMM en Guinee' }));
    await refuser(ADMIN, 'dp-1', '  Pas d AMM en Guinee ');
    expect(dp['updateMany']).toHaveBeenCalledWith({
      where: { id: 'dp-1', statut: 'EN_ATTENTE' },
      data: expect.objectContaining({ statut: 'REFUSEE', motifRefus: 'Pas d AMM en Guinee', idTraitePar: 'u-sa' }),
    });
    expect(notifierSansBloquer.mock.calls[0][0].contenu).toContain('Pas d AMM en Guinee');
  });
});

describe('validateurs', () => {
  it('exige le nom, la molecule, la forme et le dosage', () => {
    expect(creerDemandeProduitSchema.safeParse({ libelle: 'X', dci: 'Y' }).success).toBe(false);
    expect(creerDemandeProduitSchema.safeParse({ libelle: 'Artesunate', dci: 'Artesunate', forme: 'Inj', dosage: '60 mg' }).success).toBe(true);
  });
  it('refuse un champ inconnu (on ne choisit pas sa pharmacie)', () => {
    expect(creerDemandeProduitSchema.safeParse({ libelle: 'A', dci: 'A', forme: 'A', dosage: 'A', idStructure: 'st-2' }).success).toBe(false);
  });
  it('un refus sans vrai motif ne passe pas', () => {
    expect(refuserDemandeProduitSchema.safeParse({ motif: 'non' }).success).toBe(false);
  });
  it('un prix negatif ne passe pas', () => {
    expect(accepterDemandeProduitSchema.safeParse({ prixUnitaireGnf: -1 }).success).toBe(false);
  });
});
