// S2 (D1) : seule la pharmacie qui tient la commande peut l'annuler.
//
// Pendant l'appel aux pharmacies, toutes les partenaires du quartier lisent
// la commande : elles doivent voir ce qu'on leur demande de servir. Mais
// `annulerCommande` se contentait de ce droit de lecture. Une concurrente
// sollicitée pouvait donc annuler la commande d'un patient qu'elle n'avait
// pas prise.
import { annulerCommande } from '../src/services/commande.service';
import { ForbiddenError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    commande: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
    utilisateur: { findUnique: jest.fn() },
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { commande: { findUnique: M; findUniqueOrThrow: M; update: M }; utilisateur: { findUnique: M } };
};

const qui = (userId: string, role: string) => ({ userId, role, sessionId: 's' }) as never;
const ORDONNANCE = {
  signePar: 'u-med',
  consultation: { idMedecinValideur: 'u-med', patient: { idUtilisateur: 'u-pat' } },
};
const OFFICINE = { type: 'PHARMACIE', quartier: 'Donka', estPartenaire: true };
const MOTIF = 'rupture chez le grossiste';

beforeEach(() => {
  jest.clearAllMocks();
  // Si le controle laisse passer, la mise a jour est tentee : on l'arrete la.
  prisma.commande.update.mockRejectedValue(new Error('MISE_A_JOUR_TENTEE'));
});

describe('annuler une commande cote officine', () => {
  it('refuse une partenaire du quartier sollicitee pendant l appel', async () => {
    const enAppel = { idPharmacie: null, quartierRecherche: 'Donka', statut: 'RECHERCHE_PHARMACIE', ordonnance: ORDONNANCE };
    prisma.commande.findUnique.mockResolvedValue(enAppel);
    prisma.commande.findUniqueOrThrow.mockResolvedValue({ id: 'c-1', statut: 'RECHERCHE_PHARMACIE', idPharmacie: null });
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-voisine', structure: OFFICINE });

    await expect(annulerCommande(qui('u-ph-voisine', 'PHARMACIEN'), 'c-1', MOTIF)).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.commande.update).not.toHaveBeenCalled();
  });

  it('refuse une officine qui n a pas pris la commande', async () => {
    prisma.commande.findUnique.mockResolvedValue({ idPharmacie: 'ph-gagnante', quartierRecherche: 'Donka', statut: 'A_PAYER', ordonnance: ORDONNANCE });
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-autre', structure: OFFICINE });

    await expect(annulerCommande(qui('u-ph-autre', 'PHARMACIEN'), 'c-1', MOTIF)).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.commande.update).not.toHaveBeenCalled();
  });

  it('laisse annuler la pharmacie qui tient la commande', async () => {
    prisma.commande.findUnique.mockResolvedValue({ idPharmacie: 'ph-gagnante', quartierRecherche: 'Donka', statut: 'A_PAYER', ordonnance: ORDONNANCE });
    prisma.commande.findUniqueOrThrow.mockResolvedValue({ id: 'c-1', statut: 'A_PAYER', idPharmacie: 'ph-gagnante' });
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-gagnante', structure: OFFICINE });

    await expect(annulerCommande(qui('u-ph', 'PHARMACIEN'), 'c-1', MOTIF)).rejects.toThrow('MISE_A_JOUR_TENTEE');
  });

  it('laisse toujours le patient renoncer a sa commande en appel', async () => {
    prisma.commande.findUnique.mockResolvedValue({ idPharmacie: null, quartierRecherche: 'Donka', statut: 'RECHERCHE_PHARMACIE', ordonnance: ORDONNANCE });
    prisma.commande.findUniqueOrThrow.mockResolvedValue({ id: 'c-1', statut: 'RECHERCHE_PHARMACIE', idPharmacie: null });

    await expect(annulerCommande(qui('u-pat', 'PATIENT'), 'c-1', MOTIF)).rejects.toThrow('MISE_A_JOUR_TENTEE');
  });
});

export {};
