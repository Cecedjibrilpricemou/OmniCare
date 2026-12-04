// Les pages ouvertes par un QR code (2026-12-04) : sans connexion, on ne dit
// que « reconnu » et « valide » ; jamais un nom ni une donnee medicale.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    patientProfile: { findUnique: jest.fn() },
    livreurProfile: { findUnique: jest.fn() },
  },
}));
jest.mock('../src/services/assurance.service', () => ({ etatPublicCarte: jest.fn() }));

import { prisma } from '../src/config/prisma';
import { etatPublicCarte } from '../src/services/assurance.service';
import { estTypeQr, verifierQr } from '../src/services/qr-public.service';

const db = prisma as unknown as {
  patientProfile: { findUnique: jest.Mock };
  livreurProfile: { findUnique: jest.Mock };
};
const carte = etatPublicCarte as jest.Mock;
const CODE = 'cmabc123def456ghi';
const actif = { estActif: true, supprimeLe: null };

beforeEach(() => jest.clearAllMocks());

describe('verifierQr', () => {
  it('seuls trois types existent', () => {
    expect(estTypeQr('patient')).toBe(true);
    expect(estTypeQr('carte')).toBe(true);
    expect(estTypeQr('livreur')).toBe(true);
    expect(estTypeQr('ordonnance')).toBe(false);
  });

  it('un code mal forme ne va pas jusqu a la base', async () => {
    for (const code of ['court', "x' OR 1=1 --xx", 'a'.repeat(129)]) {
      expect(await verifierQr('patient', code)).toEqual({ type: 'patient', reconnu: false, valide: false, statut: null, dateFin: null });
    }
    expect(db.patientProfile.findUnique).not.toHaveBeenCalled();
  });

  it('patient : ne lit que l etat du compte, jamais l identite', async () => {
    db.patientProfile.findUnique.mockResolvedValue({ utilisateur: actif });
    expect(await verifierQr('patient', CODE)).toEqual({ type: 'patient', reconnu: true, valide: true, statut: null, dateFin: null });
    expect(db.patientProfile.findUnique).toHaveBeenCalledWith({
      where: { qrCode: CODE },
      select: { utilisateur: { select: { estActif: true, supprimeLe: true } } },
    });
  });

  it('patient : compte supprime ou desactive = non valide ; inconnu = non reconnu', async () => {
    db.patientProfile.findUnique.mockResolvedValueOnce({ utilisateur: { estActif: true, supprimeLe: new Date() } });
    expect((await verifierQr('patient', CODE)).valide).toBe(false);
    db.patientProfile.findUnique.mockResolvedValueOnce({ utilisateur: { estActif: false, supprimeLe: null } });
    expect((await verifierQr('patient', CODE)).valide).toBe(false);
    db.patientProfile.findUnique.mockResolvedValueOnce(null);
    expect((await verifierQr('patient', CODE)).reconnu).toBe(false);
  });

  it('livreur : actif seulement si son profil et son compte le sont', async () => {
    db.livreurProfile.findUnique.mockResolvedValueOnce({ estActif: true, utilisateur: actif });
    expect((await verifierQr('livreur', CODE)).valide).toBe(true);
    db.livreurProfile.findUnique.mockResolvedValueOnce({ estActif: false, utilisateur: actif });
    expect(await verifierQr('livreur', CODE)).toEqual({ type: 'livreur', reconnu: true, valide: false, statut: null, dateFin: null });
  });

  it('carte : statut et date de fin seulement', async () => {
    const fin = new Date('2027-06-30T00:00:00.000Z');
    carte.mockResolvedValueOnce({ statut: 'ACTIF', dateFin: fin });
    expect(await verifierQr('carte', CODE)).toEqual({ type: 'carte', reconnu: true, valide: true, statut: 'ACTIF', dateFin: fin });
    carte.mockResolvedValueOnce({ statut: 'EXPIRE', dateFin: fin });
    expect((await verifierQr('carte', CODE)).valide).toBe(false);
    carte.mockResolvedValueOnce(null);
    expect((await verifierQr('carte', CODE)).reconnu).toBe(false);
  });
});
