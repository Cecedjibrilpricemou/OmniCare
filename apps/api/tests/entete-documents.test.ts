// L'en-tete des documents imprimes (lot C des parametres, 2026-12-15).
import { definirEntete, lireEntete } from '../src/services/entete-documents.service';
import { enteteDocumentsSchema } from '../src/validators/api.schemas';
import { ForbiddenError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    enteteDocuments: { findUnique: jest.fn(), upsert: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((ops: Promise<unknown>[]) => Promise.all(ops));
  return { prisma };
});
jest.mock('../src/services/document-emetteur.service', () => ({ identiteDocument: jest.fn() }));
jest.mock('../src/services/apparence.service', () => ({
  membre: jest.fn(),
  structureDuMembre: (m: { idStructure: string | null }) => m.idStructure,
  estResponsable: (m: { role: string }) => m.role === 'ADMIN_STRUCTURE',
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { enteteDocuments: { findUnique: M; upsert: M }; journalAudit: { create: M }; $transaction: M };
};
const { identiteDocument } = jest.requireMock('../src/services/document-emetteur.service') as { identiteDocument: M };
const apparence = jest.requireMock('../src/services/apparence.service') as { membre: M };
const DIRECTEUR = { userId: 'dir-1', role: 'ADMIN_STRUCTURE' } as never;
const IDENTITE = {
  nom: 'Clinique du Fleuve', logoUrl: '', telephone: '+224620000001', emailContact: 'contact@fleuve.gn',
  copyright: 'Émis par Clinique du Fleuve · vérifiable sur https://keneya.gn',
};

beforeEach(() => {
  jest.clearAllMocks();
  apparence.membre.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
  identiteDocument.mockResolvedValue(IDENTITE);
  prisma.enteteDocuments.findUnique.mockResolvedValue(null);
});

describe('l en-tete des documents', () => {
  it('sans reglage : aucune mention, et l en-tete tel que les documents l impriment', async () => {
    expect(await lireEntete(DIRECTEUR)).toEqual({ ligneSousNom: null, mentionPied: null, apercu: IDENTITE });
    expect(identiteDocument).toHaveBeenCalledWith('st-1');
  });

  it('le responsable seul', async () => {
    apparence.membre.mockResolvedValue({ role: 'AGENT_ACCUEIL', idStructure: 'st-1' });
    await expect(lireEntete({ userId: 'u-1' } as never)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(definirEntete({ userId: 'u-1' } as never, { ligneSousNom: 'x', mentionPied: null })).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.enteteDocuments.upsert).not.toHaveBeenCalled();
  });

  it('enregistre, nettoye, et le note au journal avec l avant et l apres', async () => {
    await definirEntete(DIRECTEUR, { ligneSousNom: '  Agrément n° 042/MS ', mentionPied: '   ' });
    const apres = { ligneSousNom: 'Agrément n° 042/MS', mentionPied: null };
    expect(prisma.enteteDocuments.upsert).toHaveBeenCalledWith({
      where: { idStructure: 'st-1' },
      create: { idStructure: 'st-1', ...apres, idModifiePar: 'dir-1' },
      update: { ...apres, idModifiePar: 'dir-1' },
    });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: {
      action: 'ENTETE_DOCUMENTS_MODIFIEE', ressource: 'entete_documents', idRessource: 'st-1', idUtilisateur: 'dir-1',
      metadonnees: { avant: { ligneSousNom: null, mentionPied: null }, apres },
    } });
  });

  it('rien de change : rien d ecrit', async () => {
    prisma.enteteDocuments.findUnique.mockResolvedValue({ ligneSousNom: 'Agrément n° 042/MS', mentionPied: null });
    await definirEntete(DIRECTEUR, { ligneSousNom: 'Agrément n° 042/MS', mentionPied: '' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('le schema : une ligne chacune, bornee ; pas de champ en trop', () => {
    expect(enteteDocumentsSchema.safeParse({ ligneSousNom: 'Agrément', mentionPied: null }).success).toBe(true);
    expect(enteteDocumentsSchema.safeParse({ ligneSousNom: 'a\nb', mentionPied: null }).success).toBe(false);
    expect(enteteDocumentsSchema.safeParse({ ligneSousNom: 'x'.repeat(121), mentionPied: null }).success).toBe(false);
    expect(enteteDocumentsSchema.safeParse({ ligneSousNom: null, mentionPied: 'x'.repeat(161) }).success).toBe(false);
    expect(enteteDocumentsSchema.safeParse({ ligneSousNom: null, mentionPied: null, logoUrl: 'x' }).success).toBe(false);
  });
});
