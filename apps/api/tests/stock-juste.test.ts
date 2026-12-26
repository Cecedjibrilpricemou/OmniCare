// PH1 (2026-12-26) : sortie sans vente, quarantaine, rappel de lot.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    lotStock: { findFirst: jest.fn(), updateMany: jest.fn() },
    stock: { updateMany: jest.fn() },
    mouvementStock: { create: jest.fn() },
    ligneVente: { findMany: jest.fn() },
    rappelLot: { create: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(async () => undefined) }));
jest.mock('../src/services/email.service', () => ({ envoyerAvisStructure: jest.fn(async () => undefined) }));

import { declarerSortie, lancerRappel, leverQuarantaine, mettreEnQuarantaine, rappelDuLot } from '../src/services/stock-juste.service';
import { ConflictError, NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M }; lotStock: { findFirst: M; updateMany: M }; stock: { updateMany: M };
    mouvementStock: { create: M }; ligneVente: { findMany: M }; rappelLot: { create: M };
  };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const { envoyerAvisStructure } = jest.requireMock('../src/services/email.service') as { envoyerAvisStructure: M };

const titulaire = { userId: 'u-tit', role: 'PHARMACIEN' } as unknown as JwtPayload;
const MAINTENANT = new Date('2026-12-26T10:00:00Z');

function lot(extra: Record<string, unknown> = {}) {
  return {
    id: 'lot-1', numeroLot: 'A123', quantite: 20, prixAchatGnf: 1500, idStock: 'st-1', quarantaineDepuis: null,
    stock: { idStructure: 'ph-1', idMedicament: 'm-1', medicament: { libelle: 'Amoxicilline 500 mg' }, structure: { nom: 'Pharmacie du Port' } },
    rappel: null, ...extra,
  };
}
const ligne = (idVente: string, patient: { id: string; email: string | null } | null, quantite = 2) => ({
  quantite: 5, lotsConsommes: [{ idLot: 'lot-1', quantite }, { idLot: 'lot-2', quantite: 3 }],
  vente: {
    id: idVente, numero: `VE-${idVente}`, creeLe: MAINTENANT,
    patient: patient ? { idUtilisateur: patient.id, utilisateur: { prenom: 'Fanta', nom: 'Bah', email: patient.email } } : null,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-1' });
  prisma.lotStock.findFirst.mockResolvedValue(lot());
  prisma.lotStock.updateMany.mockResolvedValue({ count: 1 });
  prisma.stock.updateMany.mockResolvedValue({ count: 1 });
  prisma.ligneVente.findMany.mockResolvedValue([]);
  prisma.rappelLot.create.mockResolvedValue({});
});

describe('declarerSortie', () => {
  it('sort du lot et du total, avec la raison ; la valeur au prix d achat', async () => {
    const r = await declarerSortie(titulaire, 'lot-1', { categorie: 'CASSE', quantite: 3, motif: '  flacon tombe ' });
    expect(prisma.lotStock.findFirst.mock.calls[0][0].where).toEqual({ id: 'lot-1', stock: { idStructure: 'ph-1' } });
    expect(prisma.lotStock.updateMany).toHaveBeenCalledWith({ where: { id: 'lot-1', quantite: { gte: 3 } }, data: { quantite: { decrement: 3 } } });
    expect(prisma.stock.updateMany).toHaveBeenCalledWith({ where: { id: 'st-1', quantite: { gte: 3 } }, data: { quantite: { decrement: 3 } } });
    expect(prisma.mouvementStock.create.mock.calls[0][0].data).toMatchObject({
      type: 'SORTIE', categorieSortie: 'CASSE', quantite: -3, motif: 'Casse : flacon tombe', idLot: 'lot-1', idUtilisateur: 'u-tit',
    });
    expect(r).toEqual({ idLot: 'lot-1', quantiteSortie: 3, quantiteRestante: 17, valeurGnf: 4500 });
  });

  it('refuse : plus que le lot, quantite nulle, motif trop court, lot d une autre officine, lot change entre-temps', async () => {
    await expect(declarerSortie(titulaire, 'lot-1', { categorie: 'PERTE', quantite: 21, motif: 'introuvable' })).rejects.toBeInstanceOf(ValidationError);
    await expect(declarerSortie(titulaire, 'lot-1', { categorie: 'PERTE', quantite: 0, motif: 'introuvable' })).rejects.toBeInstanceOf(ValidationError);
    await expect(declarerSortie(titulaire, 'lot-1', { categorie: 'PERTE', quantite: 1, motif: 'ok' })).rejects.toBeInstanceOf(ValidationError);
    prisma.lotStock.findFirst.mockResolvedValueOnce(null);
    await expect(declarerSortie(titulaire, 'lot-9', { categorie: 'DON', quantite: 1, motif: 'don au centre' })).rejects.toBeInstanceOf(NotFoundError);
    prisma.lotStock.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(declarerSortie(titulaire, 'lot-1', { categorie: 'PERIME', quantite: 1, motif: 'date passee' })).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.mouvementStock.create).not.toHaveBeenCalled();
  });
});

describe('quarantaine', () => {
  it('met en quarantaine, puis leve', async () => {
    await mettreEnQuarantaine(titulaire, 'lot-1', 'boites abimees', MAINTENANT);
    expect(prisma.lotStock.updateMany).toHaveBeenCalledWith({
      where: { id: 'lot-1', quarantaineDepuis: null },
      data: { quarantaineDepuis: MAINTENANT, motifQuarantaine: 'boites abimees', idQuarantainePar: 'u-tit' },
    });
    prisma.lotStock.findFirst.mockResolvedValueOnce(lot({ quarantaineDepuis: MAINTENANT }));
    await leverQuarantaine(titulaire, 'lot-1');
    expect(prisma.lotStock.updateMany).toHaveBeenLastCalledWith({ where: { id: 'lot-1' }, data: { quarantaineDepuis: null, motifQuarantaine: null, idQuarantainePar: null } });
  });

  it('refuse : deja en quarantaine ; lever sans quarantaine ; lever un lot rappele', async () => {
    prisma.lotStock.findFirst.mockResolvedValueOnce(lot({ quarantaineDepuis: MAINTENANT }));
    await expect(mettreEnQuarantaine(titulaire, 'lot-1', 'boites abimees', MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
    await expect(leverQuarantaine(titulaire, 'lot-1')).rejects.toBeInstanceOf(ConflictError);
    prisma.lotStock.findFirst.mockResolvedValueOnce(lot({ quarantaineDepuis: MAINTENANT, rappel: { creeLe: MAINTENANT, message: 'x', nombrePatients: 1 } }));
    await expect(leverQuarantaine(titulaire, 'lot-1')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('rappel de lot', () => {
  it('liste les ventes servies avec ce lot (hors ventes annulees), la quantite de ce lot seulement', async () => {
    prisma.ligneVente.findMany.mockResolvedValueOnce([ligne('v1', { id: 'u-p1', email: 'a@exemple.test' }), ligne('v2', null, 1), ligne('v3', { id: 'u-p1', email: null })]);
    const r = await rappelDuLot(titulaire, 'lot-1');
    expect(prisma.ligneVente.findMany.mock.calls[0][0].where).toEqual({
      lotsConsommes: { array_contains: [{ idLot: 'lot-1' }] },
      vente: { idStructure: 'ph-1', statut: { not: 'ANNULEE' } },
    });
    expect(r.ventes.map((v) => v.quantite)).toEqual([2, 1, 2]);
    expect(r).toMatchObject({ nombrePatients: 1, ventesSansPatient: 1, dejaRappele: null, lot: { medicament: 'Amoxicilline 500 mg', enQuarantaine: false } });
  });

  it('lance le rappel : trace, quarantaine, un message par patient (notification + e-mail s il en a un)', async () => {
    prisma.ligneVente.findMany.mockResolvedValue([ligne('v1', { id: 'u-p1', email: 'a@exemple.test' }), ligne('v3', { id: 'u-p1', email: 'a@exemple.test' }), ligne('v4', { id: 'u-p2', email: null })]);
    await lancerRappel(titulaire, 'lot-1', 'Ne prenez plus ce medicament, rapportez-le.', MAINTENANT);
    expect(prisma.rappelLot.create.mock.calls[0][0].data).toMatchObject({ idLot: 'lot-1', idStructure: 'ph-1', nombreVentes: 3, nombrePatients: 2, idPar: 'u-tit' });
    expect(prisma.lotStock.updateMany.mock.calls[0][0].data).toMatchObject({ quarantaineDepuis: MAINTENANT, idQuarantainePar: 'u-tit' });
    expect(notifierSansBloquer).toHaveBeenCalledTimes(2);
    expect(notifierSansBloquer.mock.calls[0][0]).toMatchObject({ idUtilisateur: 'u-p1', type: 'RAPPEL_LOT' });
    expect(envoyerAvisStructure).toHaveBeenCalledTimes(1);
    expect(envoyerAvisStructure.mock.calls[0][0]).toMatchObject({ destinataire: 'a@exemple.test', nomStructure: 'Pharmacie du Port' });
  });

  it('une seule fois par lot ; message trop court refuse', async () => {
    await expect(lancerRappel(titulaire, 'lot-1', 'court', MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    prisma.lotStock.findFirst.mockResolvedValueOnce(lot({ rappel: { creeLe: MAINTENANT, message: 'x', nombrePatients: 1 } }));
    await expect(lancerRappel(titulaire, 'lot-1', 'Ne prenez plus ce medicament.', MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
    prisma.rappelLot.create.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(lancerRappel(titulaire, 'lot-1', 'Ne prenez plus ce medicament.', MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('un e-mail qui echoue n arrete pas les autres', async () => {
    prisma.ligneVente.findMany.mockResolvedValue([ligne('v1', { id: 'u-p1', email: 'a@exemple.test' }), ligne('v2', { id: 'u-p2', email: 'b@exemple.test' })]);
    envoyerAvisStructure.mockRejectedValueOnce(new Error('smtp'));
    await lancerRappel(titulaire, 'lot-1', 'Ne prenez plus ce medicament.', MAINTENANT);
    expect(envoyerAvisStructure).toHaveBeenCalledTimes(2);
  });
});
