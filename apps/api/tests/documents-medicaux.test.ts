// A3 (2026-12-26) : compte rendu de sortie, certificat medical, arret de travail.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    episodeSoins: { findFirst: jest.fn() },
    consultation: { findUnique: jest.fn() },
    documentMedical: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'DM-2026-000001') }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(async () => undefined) }));
jest.mock('../src/services/access-control.service', () => ({ assertCanAccessConsultation: jest.fn(async () => undefined) }));
jest.mock('../src/services/document-emetteur.service', () => ({
  identiteDocument: jest.fn(async () => ({ nom: 'Clinique Espoir', logoUrl: '', telephone: '620000000', emailContact: '', copyright: 'Émis par Clinique Espoir' })),
}));
jest.mock('../src/services/hopital.service', () => ({
  echapper: (v: string | null | undefined) => (v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
}));

import {
  annulerDocument, corpsDocument, creerDocument, documentImprimable, documentsDu, mesDocuments,
} from '../src/services/documents-medicaux.service';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M };
    episodeSoins: { findFirst: M };
    consultation: { findUnique: M };
    documentMedical: { findFirst: M; findMany: M; findUnique: M; findUniqueOrThrow: M; create: M; updateMany: M };
  };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const medecin = { userId: 'u-med', role: 'MEDECIN' } as unknown as JwtPayload;
const patient = { userId: 'u-pat', role: 'PATIENT' } as unknown as JwtPayload;
const MAINTENANT = new Date('2026-12-26T10:00:00Z');

function ligne(extra: Record<string, unknown> = {}) {
  return {
    id: 'd-1', numero: 'DM-2026-000001', type: 'CERTIFICAT_MEDICAL', idPatient: 'p-1', idStructure: 's-1',
    idEpisode: 'e-1', idConsultation: null, contenu: 'Plaie superficielle de la main droite.', diagnostic: null, traitement: null, suivi: null,
    dateDebut: null, dateFin: null, signeLe: MAINTENANT, annuleLe: null, motifAnnulation: null, idAuteur: 'u-med',
    auteur: { prenom: 'Awa', nom: 'Camara', role: 'MEDECIN' }, structure: { nom: 'Clinique Espoir' },
    patient: { idUtilisateur: 'u-pat', dateNaissance: new Date('1990-05-04T00:00:00Z'), sexe: 'F', utilisateur: { prenom: 'Fanta', nom: 'Bah' } },
    episode: { numero: 'EP-2026-000010', sejour: null },
    ...extra,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 's-1' });
  prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'e-1', idPatient: 'p-1', sejour: null });
  prisma.documentMedical.findFirst.mockResolvedValue(null);
  prisma.documentMedical.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ligne({ ...data }));
});

describe('creerDocument', () => {
  it('le medecin signe un certificat pour une visite de son etablissement ; le patient est prevenu', async () => {
    const v = await creerDocument(medecin, { type: 'CERTIFICAT_MEDICAL', idEpisode: 'e-1', contenu: 'Plaie superficielle de la main droite.' }, MAINTENANT);
    expect(prisma.episodeSoins.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { idStructure: 's-1', id: 'e-1' } }));
    expect(prisma.documentMedical.create.mock.calls[0][0].data).toMatchObject({ numero: 'DM-2026-000001', idPatient: 'p-1', idStructure: 's-1', idAuteur: 'u-med', diagnostic: null });
    expect(v).toMatchObject({ numero: 'DM-2026-000001', auteur: 'Dr Awa Camara', peutAnnuler: true, annule: false });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-pat', lienAction: '/patient/documents' }));
    // La notification ne porte pas le contenu medical.
    expect(notifierSansBloquer.mock.calls[0][0].contenu).not.toContain('Plaie');
  });

  it('un infirmier ne signe pas', async () => {
    await expect(creerDocument({ userId: 'u-inf', role: 'INFIRMIER' } as unknown as JwtPayload, { type: 'CERTIFICAT_MEDICAL', idEpisode: 'e-1', contenu: 'Texte assez long' })).rejects.toThrow(ForbiddenError);
  });

  it('une visite d un autre etablissement est introuvable', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(null);
    await expect(creerDocument(medecin, { type: 'CERTIFICAT_MEDICAL', idEpisode: 'e-x', contenu: 'Texte assez long' })).rejects.toThrow(NotFoundError);
  });

  it('compte rendu de sortie : seulement apres une hospitalisation dont la sortie est decidee', async () => {
    await expect(creerDocument(medecin, { type: 'COMPTE_RENDU_SORTIE', idEpisode: 'e-1', contenu: 'Resume du sejour' })).rejects.toThrow(ConflictError);
    prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'e-1', idPatient: 'p-1', sejour: { statut: 'EN_COURS', sortieDecideeLe: null, sortieLe: null } });
    await expect(creerDocument(medecin, { type: 'COMPTE_RENDU_SORTIE', idSejour: 'h-1', contenu: 'Resume du sejour' })).rejects.toThrow(/Decidez d'abord la sortie/);
  });

  it('compte rendu de sortie : un seul actif par hospitalisation', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'e-1', idPatient: 'p-1', sejour: { statut: 'EN_COURS', sortieDecideeLe: MAINTENANT, sortieLe: null } });
    prisma.documentMedical.findFirst.mockResolvedValue({ numero: 'DM-2026-000000' });
    await expect(creerDocument(medecin, { type: 'COMPTE_RENDU_SORTIE', idSejour: 'h-1', contenu: 'Resume du sejour' })).rejects.toThrow(/existe deja/);
  });

  it('compte rendu de sortie : garde diagnostic, traitement et suivi', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'e-1', idPatient: 'p-1', sejour: { statut: 'TERMINE', sortieDecideeLe: MAINTENANT, sortieLe: MAINTENANT } });
    await creerDocument(medecin, { type: 'COMPTE_RENDU_SORTIE', idSejour: 'h-1', contenu: 'Paludisme grave traite', diagnostic: ' Paludisme ', traitement: 'ACT 3 jours', suivi: '' }, MAINTENANT);
    expect(prisma.documentMedical.create.mock.calls[0][0].data).toMatchObject({ diagnostic: 'Paludisme', traitement: 'ACT 3 jours', suivi: null });
  });

  it.each([
    ['sans dates', {}],
    ['fin avant debut', { dateDebut: '2026-12-26', dateFin: '2026-12-25' }],
    ['plus de 90 jours', { dateDebut: '2026-12-26', dateFin: '2027-03-26' }],
    ['commence trop tot', { dateDebut: '2026-12-10', dateFin: '2026-12-28' }],
    ['date impossible', { dateDebut: '2026-02-30', dateFin: '2026-03-02' }],
  ])('arret de travail refuse : %s', async (_cas, dates) => {
    await expect(creerDocument(medecin, { type: 'ARRET_TRAVAIL', idEpisode: 'e-1', contenu: 'Repos strict', ...dates }, MAINTENANT)).rejects.toThrow(ValidationError);
  });

  it('arret de travail : du ... au ...', async () => {
    await creerDocument(medecin, { type: 'ARRET_TRAVAIL', idEpisode: 'e-1', contenu: 'Repos strict', dateDebut: '2026-12-26', dateFin: '2026-12-30' }, MAINTENANT);
    expect(prisma.documentMedical.create.mock.calls[0][0].data).toMatchObject({ dateDebut: new Date('2026-12-26T00:00:00Z'), dateFin: new Date('2026-12-30T00:00:00Z') });
  });

  it('depuis une consultation d un autre etablissement : refuse', async () => {
    prisma.consultation.findUnique.mockResolvedValue({ id: 'c-1', idPatient: 'p-1', idEpisode: 'e-9', episode: { idStructure: 's-2', sejour: null } });
    await expect(creerDocument(medecin, { type: 'CERTIFICAT_MEDICAL', idConsultation: 'c-1', contenu: 'Texte assez long' })).rejects.toThrow(ForbiddenError);
  });
});

describe('lire et annuler', () => {
  it('le patient ne voit que ses documents non annules', async () => {
    prisma.documentMedical.findMany.mockResolvedValue([ligne()]);
    const v = await mesDocuments(patient);
    expect(prisma.documentMedical.findMany.mock.calls[0][0].where).toEqual({ patient: { idUtilisateur: 'u-pat' }, annuleLe: null });
    expect(v[0]!.peutAnnuler).toBe(false);
  });

  it('les documents d une visite, pour le praticien', async () => {
    prisma.documentMedical.findMany.mockResolvedValue([ligne()]);
    await documentsDu(medecin, { idEpisode: 'e-1' });
    expect(prisma.documentMedical.findMany.mock.calls[0][0].where).toEqual({ idEpisode: 'e-1' });
  });

  it('le document d un autre patient est introuvable ; celui d un autre etablissement aussi', async () => {
    prisma.documentMedical.findUnique.mockResolvedValue(ligne({ patient: { ...ligne().patient, idUtilisateur: 'u-autre' } }));
    await expect(documentImprimable(patient, 'd-1')).rejects.toThrow(NotFoundError);
    prisma.documentMedical.findUnique.mockResolvedValue(ligne({ idStructure: 's-2' }));
    await expect(documentImprimable(medecin, 'd-1')).rejects.toThrow(NotFoundError);
  });

  it('seul l auteur annule, une fois, avec un motif', async () => {
    prisma.documentMedical.findUnique.mockResolvedValue(ligne({ idAuteur: 'u-autre-med' }));
    await expect(annulerDocument(medecin, 'd-1', 'Erreur de patient')).rejects.toThrow(ForbiddenError);
    prisma.documentMedical.findUnique.mockResolvedValue(ligne());
    prisma.documentMedical.updateMany.mockResolvedValue({ count: 0 });
    await expect(annulerDocument(medecin, 'd-1', 'Erreur de patient')).rejects.toThrow(ConflictError);
    prisma.documentMedical.updateMany.mockResolvedValue({ count: 1 });
    prisma.documentMedical.findUniqueOrThrow.mockResolvedValue(ligne({ annuleLe: MAINTENANT, motifAnnulation: 'Erreur de patient' }));
    const v = await annulerDocument(medecin, 'd-1', '  Erreur de patient ', MAINTENANT);
    expect(prisma.documentMedical.updateMany).toHaveBeenLastCalledWith({ where: { id: 'd-1', annuleLe: null }, data: { annuleLe: MAINTENANT, motifAnnulation: 'Erreur de patient', idAnnulePar: 'u-med' } });
    expect(v).toMatchObject({ annule: true, peutAnnuler: false });
  });
});

describe('le document imprime', () => {
  it('arret de travail : le nombre de jours et les dates', () => {
    const html = corpsDocument(ligne({ type: 'ARRET_TRAVAIL', dateDebut: new Date('2026-12-26T00:00:00Z'), dateFin: new Date('2026-12-30T00:00:00Z'), contenu: 'Repos' }) as never);
    expect(html).toContain('arrêt de travail de 5 jour(s), du 26/12/2026 au 30/12/2026 inclus');
    expect(html).toContain('Dr Awa Camara, médecin');
  });

  it('echappe le texte saisi et porte l en-tete de l etablissement', async () => {
    prisma.documentMedical.findUnique.mockResolvedValue(ligne({ contenu: '<script>x</script>' }));
    const html = await documentImprimable(medecin, 'd-1');
    expect(html).toContain('Clinique Espoir');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>x');
  });

  it('un document annule le dit en tete', async () => {
    prisma.documentMedical.findUnique.mockResolvedValue(ligne({ annuleLe: MAINTENANT, motifAnnulation: 'Erreur' }));
    expect(await documentImprimable(medecin, 'd-1')).toContain('Document annulé le 26/12/2026');
  });
});
