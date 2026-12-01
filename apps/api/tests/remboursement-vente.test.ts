// Les remboursements au comptoir (EF-08-07, 2026-12-01).
//
// Ce que ce fichier tient :
//   - total ou partiel, jamais plus que ce que le client a paye (la base
//     tranche en dernier), motif obligatoire, vente payee seulement ;
//   - le titulaire rembourse seul ; un autre agent avec l'accord du titulaire,
//     donne par son mot de passe, et cet accord reste attache ;
//   - l'argent sort de la session de caisse ouverte de celui qui rembourse.
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    pharmacienProfile: { findUnique: jest.fn() },
    sessionCaisse: { findFirst: jest.fn() },
    venteComptoir: { findUnique: jest.fn(), updateMany: jest.fn(), findUniqueOrThrow: jest.fn() },
    remboursementVente: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/utils/password.utils', () => ({ verifyPassword: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M }; pharmacienProfile: { findUnique: M }; sessionCaisse: { findFirst: M };
    venteComptoir: { findUnique: M; updateMany: M; findUniqueOrThrow: M }; remboursementVente: { create: M };
    $transaction: M;
  };
};
const { verifyPassword } = jest.requireMock('../src/utils/password.utils') as { verifyPassword: M };

import { rembourserVente } from '../src/services/vente.service';

const TITULAIRE = { userId: 'tit-1', role: 'PHARMACIEN' } as never;
const CAISSIER = { userId: 'cai-1', role: 'PHARMACIEN' } as never;
const DTO = { montantGnf: 5000, modePaiement: 'ESPECES' as const, motif: 'Produit abime, rendu au client' };

function profil(role: string) {
  prisma.utilisateur.findUnique.mockImplementation(async (args: { where: { id?: string; telephone?: string } }) => {
    if (args.where.telephone) {
      return {
        id: 'tit-1', idStructure: 'off-1', role: 'PHARMACIEN', estActif: true, motDePasseHash: 'h',
        pharmacienProfile: { roleOfficine: 'TITULAIRE' },
      };
    }
    return { idStructure: 'off-1', structure: { type: 'PHARMACIE' }, pharmacienProfile: { roleOfficine: role } };
  });
  prisma.pharmacienProfile.findUnique.mockResolvedValue({ roleOfficine: role, roleOfficineTemporaire: null, roleOfficineExpireLe: null });
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  profil('TITULAIRE');
  prisma.venteComptoir.findUnique.mockResolvedValue({ idStructure: 'off-1', statut: 'PAYEE', montantPatientGnf: 20000, montantRembourseGnf: 0 });
  prisma.venteComptoir.updateMany.mockResolvedValue({ count: 1 });
  prisma.venteComptoir.findUniqueOrThrow.mockResolvedValue({
    id: 'v-1', numero: 'VE-1', statut: 'PAYEE', montantBrutGnf: 20000, remiseGnf: 0, montantNetGnf: 20000,
    montantAssureGnf: 0, montantPatientGnf: 20000, montantRembourseGnf: 5000, remboursements: [], lignes: [],
    vendeur: { id: 'tit-1', prenom: 'A', nom: 'B' }, creeLe: new Date(), modePaiement: 'ESPECES',
  });
  prisma.sessionCaisse.findFirst.mockResolvedValue({ id: 'sess-1' });
  verifyPassword.mockResolvedValue(true);
});

describe('rembourser une vente', () => {
  it('le titulaire rembourse en partie : la vente garde le cumul, la session et l auteur restent', async () => {
    await rembourserVente(TITULAIRE, 'v-1', DTO);
    expect(prisma.venteComptoir.updateMany).toHaveBeenCalledWith({
      where: { id: 'v-1', statut: 'PAYEE' }, data: { montantRembourseGnf: { increment: 5000 } },
    });
    expect(prisma.remboursementVente.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        idVente: 'v-1', montantGnf: 5000, modePaiement: 'ESPECES', motif: 'Produit abime, rendu au client',
        idAuteur: 'tit-1', idAutorisePar: null, idSessionCaisse: 'sess-1', idStructure: 'off-1',
      }),
    });
  });

  it('jamais plus que ce qui reste a rembourser', async () => {
    prisma.venteComptoir.findUnique.mockResolvedValue({ idStructure: 'off-1', statut: 'PAYEE', montantPatientGnf: 20000, montantRembourseGnf: 18000 });
    await expect(rembourserVente(TITULAIRE, 'v-1', DTO)).rejects.toThrow(/2.000 GNF au plus/);
    expect(prisma.remboursementVente.create).not.toHaveBeenCalled();
  });

  it('si deux remboursements se croisent, la base refuse le second', async () => {
    prisma.venteComptoir.updateMany.mockRejectedValue(new Error('violates check constraint "ventes_comptoir_rembourse_borne"'));
    await expect(rembourserVente(TITULAIRE, 'v-1', DTO)).rejects.toBeInstanceOf(ValidationError);
  });

  it('ni sans motif, ni une vente non payee, ni sans caisse ouverte', async () => {
    await expect(rembourserVente(TITULAIRE, 'v-1', { ...DTO, motif: 'non' })).rejects.toBeInstanceOf(ValidationError);
    prisma.venteComptoir.findUnique.mockResolvedValueOnce({ idStructure: 'off-1', statut: 'ANNULEE', montantPatientGnf: 20000, montantRembourseGnf: 0 });
    await expect(rembourserVente(TITULAIRE, 'v-1', DTO)).rejects.toThrow(/vente payee/);
    prisma.sessionCaisse.findFirst.mockResolvedValueOnce(null);
    await expect(rembourserVente(TITULAIRE, 'v-1', DTO)).rejects.toBeInstanceOf(ConflictError);
  });

  it('un caissier : refuse sans l accord du titulaire, accepte avec, et l accord reste attache', async () => {
    profil('CAISSIER');
    await expect(rembourserVente(CAISSIER, 'v-1', DTO)).rejects.toBeInstanceOf(ForbiddenError);

    await rembourserVente(CAISSIER, 'v-1', { ...DTO, autorisationTitulaire: { telephone: '620000001', motDePasse: 'secret' } });
    expect(prisma.remboursementVente.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ idAuteur: 'cai-1', idAutorisePar: 'tit-1' }),
    });
  });

  it('un mauvais mot de passe du titulaire est refuse', async () => {
    profil('CAISSIER');
    verifyPassword.mockResolvedValue(false);
    await expect(rembourserVente(CAISSIER, 'v-1', { ...DTO, autorisationTitulaire: { telephone: '620000001', motDePasse: 'faux' } }))
      .rejects.toThrow(/Validation du titulaire refusee/);
    expect(prisma.remboursementVente.create).not.toHaveBeenCalled();
  });
});
