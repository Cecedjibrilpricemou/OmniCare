// Le bon de remise d'une livraison (EF-10-06, 2026-11-30).
//
// Ce que ce fichier tient :
//   - le bon s'imprime par la pharmacie de la commande, une fois un livreur
//     choisi ; il ne porte que le prenom, le nombre d'articles, un lien a
//     jeton et un code ; la base n'en garde que les empreintes ;
//   - seul le patient de la commande peut confirmer, et seulement une fois le
//     colis remis au livreur ;
//   - le code se tente cinq fois ; un mauvais code compte un essai ;
//   - « probleme » previent la pharmacie et ne clot rien ;
//   - la pharmacie confirme a la place du client, avec un motif.
import { createHash } from 'crypto';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    course: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    commande: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/config/env', () => ({ env: { FRONTEND_URL: 'https://omnicare.exemple.test/' } }));
jest.mock('../src/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findMany: M };
    course: { findUnique: M; update: M; updateMany: M };
    commande: { updateMany: M };
    $transaction: M;
  };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

import {
  confirmerReception, confirmerReceptionParPharmacie, emettreBonDeRemise, jetonDe, TENTATIVES_CODE_MAX,
} from '../src/services/remise-livraison.service';

const PHARMACIEN = { userId: 'ph-1', role: 'PHARMACIEN' } as never;
const PATIENT = { userId: 'pat-1', role: 'PATIENT' } as never;
const empreinte = (t: string) => createHash('sha256').update(t).digest('hex');

const COURSE_PHARMACIE = {
  id: 'co-1', numero: 'LV-1', statut: 'ATTRIBUEE',
  commande: {
    id: 'cmd-1', numero: 'CM-2026-000001', idPharmacie: 'off-1', _count: { lignes: 3 },
    ordonnance: { consultation: { patient: { utilisateur: { prenom: 'Awa' } } } },
  },
};

function course(sur: Record<string, unknown> = {}) {
  return {
    id: 'co-1', numero: 'LV-1', statut: 'EN_COURS', idLivreur: 'liv-1', codeRemiseHash: empreinte('co-1:123456'),
    tentativesCodeRemise: 0, livreur: { idUtilisateur: 'u-liv' },
    commande: {
      id: 'cmd-1', numero: 'CM-2026-000001', idPharmacie: 'off-1',
      ordonnance: { consultation: { patient: { idUtilisateur: 'pat-1' } } },
    },
    ...sur,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'off-1' });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'ph-1' }, { id: 'ph-2' }]);
  prisma.course.updateMany.mockResolvedValue({ count: 1 });
  prisma.commande.updateMany.mockResolvedValue({ count: 1 });
});

describe('le bon de remise', () => {
  it('ne porte que le prenom, le nombre d articles, un lien a jeton et un code ; la base n en garde que les empreintes', async () => {
    prisma.course.findUnique.mockResolvedValue(COURSE_PHARMACIE);
    const bon = await emettreBonDeRemise(PHARMACIEN, 'co-1');

    expect(bon).toMatchObject({ numeroCommande: 'CM-2026-000001', prenomClient: 'Awa', nombreArticles: 3 });
    expect(bon.code).toMatch(/^\d{6}$/);
    expect(bon.lien.startsWith('https://omnicare.exemple.test/patient/reception?j=')).toBe(true);
    const jeton = jetonDe(bon.lien);
    expect(jeton.length).toBeGreaterThanOrEqual(30);

    const [ecrit] = prisma.course.update.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(ecrit.data).toEqual({
      jetonRemiseHash: empreinte(jeton),
      codeRemiseHash: empreinte(`co-1:${bon.code}`),
      tentativesCodeRemise: 0,
    });
  });

  it('pas par une autre pharmacie, ni avant qu un livreur soit choisi', async () => {
    prisma.course.findUnique.mockResolvedValue(COURSE_PHARMACIE);
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ idStructure: 'off-2' });
    await expect(emettreBonDeRemise(PHARMACIEN, 'co-1')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.course.findUnique.mockResolvedValue({ ...COURSE_PHARMACIE, statut: 'APPEL_OFFRES' });
    await expect(emettreBonDeRemise(PHARMACIEN, 'co-1')).rejects.toBeInstanceOf(ValidationError);
  });

  it('le jeton se lit dans le lien comme dans le texte seul', () => {
    expect(jetonDe('https://omnicare.exemple.test/patient/reception?j=abc123')).toBe('abc123');
    expect(jetonDe('  abc123 ')).toBe('abc123');
  });
});

describe('le patient confirme la reception', () => {
  it('par le QR code : la course est livree, la commande close, la pharmacie et le livreur prevenus', async () => {
    prisma.course.findUnique.mockResolvedValue(course());
    const vue = await confirmerReception(PATIENT, {
      jeton: 'https://omnicare.exemple.test/patient/reception?j=JETON-SECRET-0123456789', resultat: 'TOUT_RECU',
    });

    expect(prisma.course.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { jetonRemiseHash: empreinte('JETON-SECRET-0123456789') },
    }));
    const [maj] = prisma.course.updateMany.mock.calls[0] as [{ where: unknown; data: Record<string, unknown> }];
    expect(maj.where).toEqual({ id: 'co-1', statut: 'EN_COURS' });
    expect(maj.data).toMatchObject({ statut: 'LIVREE', receptionConfirmeePar: 'QR', jetonRemiseHash: null, codeRemiseHash: null });
    expect(prisma.commande.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'cmd-1', statut: 'RETIREE' }, data: expect.objectContaining({ statut: 'CLOTUREE' }),
    }));
    const prevenus = notifierSansBloquer.mock.calls.map(([n]) => (n as { idUtilisateur: string }).idUtilisateur);
    expect(prevenus).toEqual(['ph-1', 'ph-2', 'u-liv']);
    expect(vue).toEqual({ idCourse: 'co-1', statut: 'LIVREE', numeroCommande: 'CM-2026-000001' });
  });

  it('pas depuis un autre compte : ni le livreur, ni quiconque a trouve le papier', async () => {
    prisma.course.findUnique.mockResolvedValue(course());
    await expect(confirmerReception({ userId: 'autre', role: 'PATIENT' } as never, { jeton: 'JETON-SECRET-0123456789', resultat: 'TOUT_RECU' }))
      .rejects.toBeInstanceOf(ForbiddenError);
    await expect(confirmerReception({ userId: 'u-liv', role: 'LIVREUR' } as never, { jeton: 'JETON-SECRET-0123456789', resultat: 'TOUT_RECU' }))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.course.updateMany).not.toHaveBeenCalled();
  });

  it('un QR code inconnu ou deja utilise est refuse', async () => {
    prisma.course.findUnique.mockResolvedValue(null);
    await expect(confirmerReception(PATIENT, { jeton: 'JETON-PERIME-0123456789', resultat: 'TOUT_RECU' }))
      .rejects.toThrow(/plus, valable/);
  });

  it('pas avant que le colis ait ete remis au livreur', async () => {
    prisma.course.findUnique.mockResolvedValue(course({ statut: 'ATTRIBUEE' }));
    await expect(confirmerReception(PATIENT, { jeton: 'JETON-SECRET-0123456789', resultat: 'TOUT_RECU' }))
      .rejects.toThrow(/pas encore ete remis/);
  });

  it('par le code : le bon code clot, un mauvais compte un essai, cinq essais au plus', async () => {
    prisma.course.findUnique.mockResolvedValue(course());
    await expect(confirmerReception(PATIENT, { idCourse: 'co-1', code: '000000', resultat: 'TOUT_RECU' }))
      .rejects.toThrow(/Code incorrect. 4 essai/);
    expect(prisma.course.update).toHaveBeenCalledWith({ where: { id: 'co-1' }, data: { tentativesCodeRemise: { increment: 1 } } });

    prisma.course.findUnique.mockResolvedValue(course({ tentativesCodeRemise: TENTATIVES_CODE_MAX }));
    await expect(confirmerReception(PATIENT, { idCourse: 'co-1', code: '123456', resultat: 'TOUT_RECU' }))
      .rejects.toThrow(/Trop d essais/);

    prisma.course.findUnique.mockResolvedValue(course());
    await confirmerReception(PATIENT, { idCourse: 'co-1', code: '123456', resultat: 'TOUT_RECU' });
    const [maj] = prisma.course.updateMany.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(maj.data['receptionConfirmeePar']).toBe('CODE');
  });

  it('un probleme previent la pharmacie et ne clot rien', async () => {
    prisma.course.findUnique.mockResolvedValue(course());
    const vue = await confirmerReception(PATIENT, {
      jeton: 'JETON-SECRET-0123456789', resultat: 'PROBLEME', detail: 'Il manque une boite de paracetamol',
    });
    expect(prisma.course.updateMany).not.toHaveBeenCalled();
    expect(prisma.course.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ problemeReception: 'Il manque une boite de paracetamol' }),
    }));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'ph-1', type: 'RECEPTION_PROBLEME' }));
    expect(vue).toMatchObject({ statut: 'EN_COURS', problemeSignale: true });
  });

  it('une confirmation deja faite le dit, sans rien refaire', async () => {
    prisma.course.findUnique.mockResolvedValue(course({ statut: 'LIVREE' }));
    const vue = await confirmerReception(PATIENT, { jeton: 'JETON-SECRET-0123456789', resultat: 'TOUT_RECU' });
    expect(vue.dejaConfirmee).toBe(true);
    expect(prisma.course.updateMany).not.toHaveBeenCalled();
  });

  it('si la course a change entre-temps, rien n est clos a moitie', async () => {
    prisma.course.findUnique.mockResolvedValue(course());
    prisma.course.updateMany.mockResolvedValue({ count: 0 });
    await expect(confirmerReception(PATIENT, { jeton: 'JETON-SECRET-0123456789', resultat: 'TOUT_RECU' }))
      .rejects.toBeInstanceOf(ConflictError);
    expect(prisma.commande.updateMany).not.toHaveBeenCalled();
  });
});

describe('la pharmacie confirme a la place du client', () => {
  it('avec un motif, et elle reste l auteur de la confirmation', async () => {
    prisma.course.findUnique.mockResolvedValueOnce({ ...COURSE_PHARMACIE, statut: 'EN_COURS' }).mockResolvedValueOnce(course());
    await confirmerReceptionParPharmacie(PHARMACIEN, 'co-1', 'Telephone du client eteint, remise vue par le livreur');
    const [maj] = prisma.course.updateMany.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(maj.data).toMatchObject({
      statut: 'LIVREE', receptionConfirmeePar: 'PHARMACIE', idReceptionConfirmeePar: 'ph-1',
      motifReceptionPharmacie: 'Telephone du client eteint, remise vue par le livreur',
    });
  });

  it('jamais sans motif', async () => {
    await expect(confirmerReceptionParPharmacie(PHARMACIEN, 'co-1', 'ok')).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.course.updateMany).not.toHaveBeenCalled();
  });
});
