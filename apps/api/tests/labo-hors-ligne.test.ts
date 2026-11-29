// La saisie des resultats au laboratoire pendant une coupure (EF-04-11,
// 2026-11-28).
//
// Ce que ce fichier tient :
//   - le laborantin ne remonte hors ligne que des saisies de resultats ; les
//     autres metiers ne peuvent pas en remonter ;
//   - la saisie passe par le meme chemin qu'en ligne (memes controles) ;
//   - une saisie mal formee est rejetee sans rien ecrire ;
//   - le journal de synchronisation ne garde pas les valeurs d'analyse.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    syncMutation: { upsert: jest.fn(), update: jest.fn() },
    syncEvent: { create: jest.fn() },
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/laboratoire.service', () => ({ saisirResultats: jest.fn() }));

import { applyMutation, assertEntiteAutorisee, pushSyncMutations } from '../src/services/sync.service';
import { ForbiddenError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { syncMutation: { upsert: M; update: M }; syncEvent: { create: M } };
};
const { saisirResultats } = jest.requireMock('../src/services/laboratoire.service') as { saisirResultats: M };

const qui = (role: string) => ({ userId: `u-${role}`, role, sessionId: 's' }) as unknown as JwtPayload;
const laborantin = qui('TECHNICIEN_LABO');

const SAISIE = {
  clientMutationId: 'cm-1',
  entityType: 'ResultatAnalyse',
  entityId: 'da-1',
  operation: 'UPDATE' as const,
  payload: { resultats: [{ idLigne: 'li-hb', valeur: '6.2' }, { idLigne: 'li-glu', valeur: '1.1', commentaire: 'a jeun' }] },
};

beforeEach(() => {
  jest.clearAllMocks();
  saisirResultats.mockResolvedValue({});
});

describe('qui remonte quoi', () => {
  it('le laborantin remonte ses saisies de resultats', () => {
    expect(() => assertEntiteAutorisee(laborantin, 'ResultatAnalyse')).not.toThrow();
  });

  it.each(['PatientProfile', 'Consultation', 'ConstantesVitales', 'Vaccination', 'Stock'])(
    'et rien d autre (%s)',
    (entite) => expect(() => assertEntiteAutorisee(laborantin, entite)).toThrow(ForbiddenError),
  );

  it.each(['ASC', 'MEDECIN', 'SAGE_FEMME', 'PHARMACIEN', 'PATIENT', 'ADMIN_STRUCTURE'])(
    'aucun autre metier ne saisit de resultats (%s)',
    (role) => expect(() => assertEntiteAutorisee(qui(role), 'ResultatAnalyse')).toThrow(ForbiddenError),
  );
});

describe('la saisie rejouee', () => {
  it('passe par la saisie en ligne, avec ses controles', async () => {
    expect(await applyMutation(laborantin, SAISIE)).toBe('da-1');
    expect(saisirResultats).toHaveBeenCalledWith(laborantin, 'da-1', SAISIE.payload);
  });

  it('sans la demande, rien n est ecrit', async () => {
    await expect(applyMutation(laborantin, { ...SAISIE, entityId: undefined })).rejects.toBeInstanceOf(ValidationError);
    await expect(applyMutation(laborantin, { ...SAISIE, operation: 'CREATE' as const })).rejects.toBeInstanceOf(ValidationError);
    expect(saisirResultats).not.toHaveBeenCalled();
  });

  it('une saisie mal formee est rejetee sans rien ecrire', async () => {
    await expect(applyMutation(laborantin, { ...SAISIE, payload: { resultats: [{ idLigne: 'li-hb' }] } }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(saisirResultats).not.toHaveBeenCalled();
  });

  it('jamais de suppression', async () => {
    await expect(applyMutation(laborantin, { ...SAISIE, operation: 'DELETE' as const })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('le journal de synchronisation', () => {
  it('garde le nombre de resultats, jamais les valeurs', async () => {
    prisma.syncMutation.upsert.mockResolvedValue({ id: 'sm-1', statut: 'RECU' });
    prisma.syncMutation.update.mockResolvedValue({ id: 'sm-1', statut: 'TRAITE' });
    await pushSyncMutations(laborantin, [SAISIE]);
    const evenement = prisma.syncEvent.create.mock.calls[0][0].data;
    expect(evenement.payload).toEqual({ nombre: 2 });
    expect(JSON.stringify(evenement)).not.toContain('6.2');
  });

  it('une demande validee entre-temps : la saisie est rejetee avec son motif', async () => {
    prisma.syncMutation.upsert.mockResolvedValue({ id: 'sm-1', statut: 'RECU' });
    prisma.syncMutation.update.mockImplementation(({ data }) => Promise.resolve({ id: 'sm-1', ...data }));
    saisirResultats.mockRejectedValue(new Error('Impossible de saisir les resultats de la demande DA-1 (statut VALIDEE)'));
    const { data } = await pushSyncMutations(laborantin, [SAISIE]);
    expect(data[0]).toEqual(expect.objectContaining({ statut: 'REJETE', erreur: expect.stringContaining('VALIDEE') }));
    expect(prisma.syncEvent.create).not.toHaveBeenCalled();
  });
});
