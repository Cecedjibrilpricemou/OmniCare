// Un produit delivre uniquement sur ordonnance ne se livre pas (2026-11-30) :
// le patient vient le chercher a la pharmacie, avec son ordonnance. Meme
// regle qu'au comptoir (EF-05-12) : reglementes, et categories soumises par
// les parametres.
import { ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: { commande: { findUnique: jest.fn(), update: jest.fn() } },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../src/services/parametres.service', () => ({ getValeursParametres: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { commande: { findUnique: M; update: M } } };
const { getValeursParametres } = jest.requireMock('../src/services/parametres.service') as { getValeursParametres: M };

import { choisirModeRemise } from '../src/services/commande.service';

const PATIENT = { userId: 'pat-1', role: 'PATIENT' } as never;
const med = (libelle: string, estReglemente: boolean, categorie = 'MEDICAMENT') => ({ libelle, estReglemente, categorie });

function commande(lignes: { id: string; medicament: ReturnType<typeof med> }[], lignesOrdonnance: string[] = []) {
  return {
    id: 'cmd-1', statut: 'PRISE_EN_CHARGE', lignesOrdonnance,
    ordonnance: { consultation: { patient: { idUtilisateur: 'pat-1' } }, lignes },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  getValeursParametres.mockResolvedValue({ pharmacie: { categoriesExigeantOrdonnance: ['ANTIBIOTIQUE'] } });
  prisma.commande.update.mockResolvedValue({});
});

describe('livraison ou retrait', () => {
  it('refuse la livraison d un produit reglemente, en le nommant', async () => {
    const c = commande([{ id: 'l1', medicament: med('Paracetamol', false) }, { id: 'l2', medicament: med('Tramadol 50 mg', true) }]);
    prisma.commande.findUnique.mockResolvedValue(c);
    await expect(choisirModeRemise(PATIENT, 'cmd-1', 'LIVRAISON' as never)).rejects.toThrow(/Tramadol 50 mg/);
    expect(prisma.commande.update).not.toHaveBeenCalled();
  });

  it('refuse aussi une categorie que les parametres soumettent a ordonnance', async () => {
    prisma.commande.findUnique.mockResolvedValue(commande([{ id: 'l1', medicament: med('Amoxicilline', false, 'ANTIBIOTIQUE') }]));
    await expect(choisirModeRemise(PATIENT, 'cmd-1', 'LIVRAISON' as never)).rejects.toBeInstanceOf(ValidationError);
  });

  it('le retrait a la pharmacie reste toujours possible', async () => {
    prisma.commande.findUnique.mockResolvedValue(commande([{ id: 'l2', medicament: med('Tramadol 50 mg', true) }]));
    await choisirModeRemise(PATIENT, 'cmd-1', 'RETRAIT_PHARMACIE' as never).catch(() => undefined);
    expect(prisma.commande.update).toHaveBeenCalledWith({ where: { id: 'cmd-1' }, data: { modeRemise: 'RETRAIT_PHARMACIE', livraisonSouhaiteeA: null } });
  });

  it('livre une commande sans produit sous ordonnance ; ne regarde que les lignes servies', async () => {
    const c = commande(
      [{ id: 'l1', medicament: med('Paracetamol', false) }, { id: 'l2', medicament: med('Tramadol 50 mg', true) }],
      ['l1'],
    );
    prisma.commande.findUnique.mockResolvedValue(c);
    await choisirModeRemise(PATIENT, 'cmd-1', 'LIVRAISON' as never, new Date(Date.now() + 86_400_000).toISOString().slice(0, 11) + '12:00:00.000Z').catch(() => undefined);
    expect(prisma.commande.update).toHaveBeenCalledWith({ where: { id: 'cmd-1' }, data: expect.objectContaining({ modeRemise: 'LIVRAISON' }) });
  });
});
