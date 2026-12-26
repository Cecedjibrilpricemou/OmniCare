// L'argent des cliniques, lot 1 : les prix et les regles de caisse (2026-12-02).
//
// Ce que ce fichier tient :
//   - seul l'administrateur d'un etablissement qui recoit des patients fixe
//     ses prix ; ni un medecin, ni une pharmacie, ni un laboratoire ;
//   - un acte a un nom unique dans l'etablissement et un prix entier positif ;
//   - un acte se desactive, il ne se supprime pas ;
//   - sans regles enregistrees, on paie avant la consultation, tous modes
//     acceptes, sans remise ; un plafond est un pourcentage ;
//   - chaque prix saisi ou change va au journal, avec son auteur (2026-12-26).
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    acteTarife: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    reglesCaisse: { findUnique: jest.fn(), upsert: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findMany: M };
    acteTarife: { findMany: M; findFirst: M; create: M; update: M };
    reglesCaisse: { findUnique: M; upsert: M };
    journalAudit: { create: M };
  };
};

import { creerActe, definirReglesCaisse, lireReglesCaisse, listerActes, modifierActe } from '../src/services/tarifs-clinique.service';

const ADMIN_CLINIQUE = { role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } };
const ACTE = { id: 'a-1', libelle: 'Consultation de médecine générale', categorie: 'CONSULTATION', specialite: null, prixGnf: 50000, actif: true, modifieLe: new Date('2026-12-02T10:00:00Z'), idModifiePar: null as string | null };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue(ADMIN_CLINIQUE);
  prisma.acteTarife.findFirst.mockResolvedValue(null);
  prisma.acteTarife.create.mockResolvedValue(ACTE);
  prisma.acteTarife.update.mockResolvedValue(ACTE);
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-adm', prenom: 'Mariama', nom: 'Bah' }]);
});

describe('qui fixe les prix', () => {
  it.each([
    ['un medecin', { role: 'MEDECIN', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } }],
    ['l admin d une pharmacie', { role: 'ADMIN_STRUCTURE', idStructure: 'ph-1', structure: { type: 'PHARMACIE' } }],
    ['l admin d un laboratoire', { role: 'ADMIN_STRUCTURE', idStructure: 'lab-1', structure: { type: 'LABORATOIRE' } }],
  ])('pas %s', async (_qui, utilisateur) => {
    prisma.utilisateur.findUnique.mockResolvedValue(utilisateur);
    await expect(listerActes('u')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(creerActe('u', { libelle: 'Consultation', categorie: 'CONSULTATION', prixGnf: 1000 })).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.acteTarife.create).not.toHaveBeenCalled();
  });

  it('l administrateur ne voit que les prix de son etablissement', async () => {
    prisma.acteTarife.findMany.mockResolvedValue([ACTE]);
    const actes = await listerActes('u-adm');
    expect(prisma.acteTarife.findMany.mock.calls[0][0].where).toEqual({ idStructure: 'cl-1' });
    expect(actes[0]).toEqual(expect.objectContaining({ libelle: 'Consultation de médecine générale', prixGnf: 50000, modifieLe: '2026-12-02T10:00:00.000Z' }));
  });
});

describe('un acte et son prix', () => {
  it('se cree avec un nom propre, sa categorie, sa specialite', async () => {
    await creerActe('u-adm', { libelle: '  consultation   cardiologue ', categorie: 'CONSULTATION', specialite: 'CARDIOLOGIE', prixGnf: 150000 });
    expect(prisma.acteTarife.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { idStructure: 'cl-1', libelle: 'Consultation cardiologue', categorie: 'CONSULTATION', specialite: 'CARDIOLOGIE', prixGnf: 150000, idModifiePar: 'u-adm' },
    }));
  });

  it('un prix cree va au journal, et l auteur se lit dans la liste', async () => {
    prisma.acteTarife.create.mockResolvedValue({ ...ACTE, prixGnf: 30000, idModifiePar: 'u-adm' });
    const vue = await creerActe('u-adm', { libelle: 'Consultation en ligne', categorie: 'CONSULTATION', prixGnf: 30000 });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'TARIF_ACTE_CREE', ressource: 'acte_tarife', idRessource: 'a-1', idUtilisateur: 'u-adm',
      metadonnees: expect.objectContaining({ avant: null, apres: expect.objectContaining({ prixGnf: 30000 }) }),
    }) });
    expect(vue.modifiePar).toBe('Mariama Bah');
    expect(vue).not.toHaveProperty('idModifiePar');
  });

  it('un prix change garde l ancien et le nouveau au journal', async () => {
    prisma.acteTarife.findFirst.mockResolvedValueOnce(ACTE);
    prisma.acteTarife.update.mockResolvedValue({ ...ACTE, prixGnf: 25000, idModifiePar: 'u-adm' });
    await modifierActe('u-adm', 'a-1', { prixGnf: 25000 });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'TARIF_ACTE_MODIFIE', idRessource: 'a-1', idUtilisateur: 'u-adm',
      metadonnees: expect.objectContaining({ avant: expect.objectContaining({ prixGnf: 50000 }), apres: expect.objectContaining({ prixGnf: 25000 }) }),
    }) });
  });

  it('un acte d avant le journal n a pas d auteur', async () => {
    prisma.acteTarife.findMany.mockResolvedValue([ACTE]);
    const [vue] = await listerActes('u-adm');
    expect(vue.modifiePar).toBeNull();
    expect(prisma.utilisateur.findMany).not.toHaveBeenCalled();
  });

  it('refuse un nom deja pris, un prix nul ou a virgule', async () => {
    prisma.acteTarife.findFirst.mockResolvedValueOnce({ id: 'autre' });
    await expect(creerActe('u-adm', { libelle: 'Pansement', categorie: 'SOIN', prixGnf: 10000 })).rejects.toBeInstanceOf(ConflictError);
    await expect(creerActe('u-adm', { libelle: 'Pansement', categorie: 'SOIN', prixGnf: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(creerActe('u-adm', { libelle: 'Pansement', categorie: 'SOIN', prixGnf: 10.5 })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.acteTarife.create).not.toHaveBeenCalled();
  });

  it('change de prix, ou se desactive ; jamais celui d un autre etablissement', async () => {
    prisma.acteTarife.findFirst.mockResolvedValueOnce(ACTE);
    await modifierActe('u-adm', 'a-1', { prixGnf: 60000 });
    expect(prisma.acteTarife.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'a-1' }, data: { prixGnf: 60000, idModifiePar: 'u-adm' } }));

    prisma.acteTarife.findFirst.mockResolvedValueOnce(ACTE);
    await modifierActe('u-adm', 'a-1', { actif: false });
    expect(prisma.acteTarife.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { actif: false, idModifiePar: 'u-adm' } }));

    prisma.acteTarife.findFirst.mockResolvedValueOnce(null);
    await expect(modifierActe('u-adm', 'a-autre', { prixGnf: 1 })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('les regles de caisse', () => {
  it('sans reglage : payer avant, tous modes, aucune remise', async () => {
    prisma.reglesCaisse.findUnique.mockResolvedValue(null);
    expect(await lireReglesCaisse('u-adm')).toEqual({
      paiementAvantConsultation: true, modesAcceptes: ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'], plafondRemisePourcent: 0, cautionHospitalisationGnf: 0,
    });
  });

  it('l administrateur les change ; au moins un mode, un plafond entre 0 et 100', async () => {
    const regles = { paiementAvantConsultation: false, modesAcceptes: ['ESPECES', 'ESPECES', 'ORANGE_MONEY'] as never, plafondRemisePourcent: 10 };
    prisma.reglesCaisse.upsert.mockResolvedValue({ paiementAvantConsultation: false, modesAcceptes: ['ESPECES', 'ORANGE_MONEY'], plafondRemisePourcent: 10 });
    await definirReglesCaisse('u-adm', regles);
    expect(prisma.reglesCaisse.upsert.mock.calls[0][0].update).toEqual({ paiementAvantConsultation: false, modesAcceptes: ['ESPECES', 'ORANGE_MONEY'], plafondRemisePourcent: 10 });

    await expect(definirReglesCaisse('u-adm', { ...regles, modesAcceptes: [] })).rejects.toBeInstanceOf(ValidationError);
    await expect(definirReglesCaisse('u-adm', { ...regles, plafondRemisePourcent: 120 })).rejects.toBeInstanceOf(ValidationError);
  });

  it('le laboratoire autonome regle aussi sa caisse (sans fixer de tarifs)', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'lab-1', structure: { type: 'LABORATOIRE' } });
    prisma.reglesCaisse.findUnique.mockResolvedValue(null);
    expect((await lireReglesCaisse('u-lab')).paiementAvantConsultation).toBe(true);
    prisma.reglesCaisse.upsert.mockResolvedValue({ paiementAvantConsultation: false, modesAcceptes: ['ESPECES'], plafondRemisePourcent: 0 });
    await definirReglesCaisse('u-lab', { paiementAvantConsultation: false, modesAcceptes: ['ESPECES'] as never, plafondRemisePourcent: 0 });
    expect(prisma.reglesCaisse.upsert.mock.calls[0][0].where).toEqual({ idStructure: 'lab-1' });
  });

  it('pas la pharmacie', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'ph-1', structure: { type: 'PHARMACIE' } });
    await expect(lireReglesCaisse('u-ph')).rejects.toBeInstanceOf(ForbiddenError);
  });
});
