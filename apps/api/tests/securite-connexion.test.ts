// Securite (2026-12-28) : le code d'application des admins de structure, puis
// de leur personnel.
//
// Ce que ce fichier tient :
//   - super admin, admin national et admin regional : toujours, sans lecture ;
//   - admin de structure : selon l'interrupteur du super admin ;
//   - personnel : selon l'interrupteur de sa structure, et seulement si celui
//     du super admin est active ;
//   - une session ouverte avant l'activation n'est pas arretee ;
//   - les interrupteurs se changent avec mot de passe et code ; reactiver ne
//     repousse pas la date ; desactiver cote super admin retire les reglages
//     des structures ;
//   - chaque compte concerne est prevenu, une fois, par courriel et notification.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    parametresSysteme: { findUnique: jest.fn(), upsert: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() },
    utilisateur: { findUnique: jest.fn(), count: jest.fn(), findMany: jest.fn() },
    structureSante: { findUnique: jest.fn() },
    session: { findUnique: jest.fn() },
    $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
  };
  return { prisma };
});
jest.mock('../src/utils/cache', () => ({
  withCache: jest.fn((_cle: string, _ttl: number, lire: () => unknown) => lire()),
  cacheDel: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/utils/password.utils', () => ({ verifyPassword: jest.fn() }));
jest.mock('../src/services/code-application.service', () => ({ verifierSecondFacteur: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerAnnonceCodeApplication: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/message-sortant.service', () => ({ langueDe: (u: { langue?: string }) => u.langue ?? 'fr' }));
jest.mock('../src/utils/jwt.utils', () => ({ verifyAccessToken: jest.fn() }));

import { prisma } from '../src/config/prisma';
import {
  annonceEnCours, codeApplicationExige, etatSecuriteConnexion, etatSecuriteStructure, ID_SECURITE_CONNEXION,
  modifierSecuriteConnexion, modifierSecuriteStructure, PREFIXE_SECURITE_STRUCTURE, securitePersonnelDisponible,
} from '../src/services/securite-connexion.service';
import { CodeApplicationRequisError, verifySessionFromToken } from '../src/middlewares/auth.middleware';
import { modifierSecuriteConnexionSchema, modifierSecuriteConnexionStructureSchema } from '../src/validators/api.schemas';
import { ForbiddenError, ValidationError } from '../src/utils/app-error';

type M = jest.Mock;
const p = prisma as unknown as {
  parametresSysteme: { findUnique: M; upsert: M; findMany: M; deleteMany: M };
  utilisateur: { findUnique: M; count: M; findMany: M };
  structureSante: { findUnique: M };
  session: { findUnique: M };
  $transaction: M;
};
const { cacheDel } = jest.requireMock('../src/utils/cache') as { cacheDel: M };
const { verifyPassword } = jest.requireMock('../src/utils/password.utils') as { verifyPassword: M };
const { verifierSecondFacteur } = jest.requireMock('../src/services/code-application.service') as { verifierSecondFacteur: M };
const { envoyerAnnonceCodeApplication } = jest.requireMock('../src/services/email.service') as { envoyerAnnonceCodeApplication: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const { verifyAccessToken } = jest.requireMock('../src/utils/jwt.utils') as { verifyAccessToken: M };

const DEPUIS = '2026-12-28T10:00:00.000Z';
const DEPUIS_STRUCTURE = '2026-12-28T12:00:00.000Z';
const LIGNE_STRUCTURE = `${PREFIXE_SECURITE_STRUCTURE}st-1`;

/** Les lignes de ParametresSysteme, par id. */
let lignes: Record<string, unknown>;
function global(actif: boolean, depuis: string | null = actif ? DEPUIS : null) {
  lignes[ID_SECURITE_CONNEXION] = { codeApplicationStructures: actif, depuis };
}
function structure(actif: boolean, depuis: string | null = actif ? DEPUIS_STRUCTURE : null) {
  lignes[LIGNE_STRUCTURE] = { actif, depuis };
}

beforeEach(() => {
  jest.clearAllMocks();
  lignes = {};
  p.parametresSysteme.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
    Promise.resolve(where.id in lignes ? { id: where.id, valeurs: lignes[where.id] } : null));
  p.parametresSysteme.findMany.mockImplementation(() =>
    Promise.resolve(Object.entries(lignes).filter(([id]) => id.startsWith(PREFIXE_SECURITE_STRUCTURE)).map(([id, valeurs]) => ({ id, valeurs }))));
  p.utilisateur.count.mockResolvedValue(0);
  p.utilisateur.findMany.mockResolvedValue([]);
  p.structureSante.findUnique.mockResolvedValue({ id: 'st-1', nom: 'Clinique Ratoma', type: 'CLINIQUE' });
});

describe('qui doit passer par l’application', () => {
  it.each(['SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_REGIONAL'])('%s : toujours, sans lire le reglage', async (role) => {
    await expect(codeApplicationExige(role)).resolves.toBe(true);
    expect(p.parametresSysteme.findUnique).not.toHaveBeenCalled();
  });

  it.each(['PHARMACIEN', 'PATIENT', 'LIVREUR'])('%s : jamais, meme tout active', async (role) => {
    global(true); structure(true);
    await expect(codeApplicationExige(role, undefined, 'st-1')).resolves.toBe(false);
  });

  it('admin de structure : selon l’interrupteur du super admin', async () => {
    await expect(codeApplicationExige('ADMIN_STRUCTURE')).resolves.toBe(false);
    global(true);
    await expect(codeApplicationExige('ADMIN_STRUCTURE')).resolves.toBe(true);
    global(false);
    await expect(codeApplicationExige('ADMIN_STRUCTURE')).resolves.toBe(false);
  });

  it('admin de structure : sa session ouverte avant l’activation reste ouverte', async () => {
    global(true);
    await expect(codeApplicationExige('ADMIN_STRUCTURE', new Date('2026-12-28T09:00:00Z'))).resolves.toBe(false);
    await expect(codeApplicationExige('ADMIN_STRUCTURE', new Date('2026-12-28T11:00:00Z'))).resolves.toBe(true);
  });

  it('personnel : il faut les deux interrupteurs', async () => {
    structure(true);
    await expect(codeApplicationExige('MEDECIN', undefined, 'st-1')).resolves.toBe(false);
    global(true); structure(false);
    await expect(codeApplicationExige('MEDECIN', undefined, 'st-1')).resolves.toBe(false);
    structure(true);
    await expect(codeApplicationExige('MEDECIN', undefined, 'st-1')).resolves.toBe(true);
    await expect(codeApplicationExige('AGENT_ACCUEIL', undefined, 'st-1')).resolves.toBe(true);
  });

  it('personnel sans structure (medecin independant) : jamais', async () => {
    global(true); structure(true);
    await expect(codeApplicationExige('MEDECIN', undefined, null)).resolves.toBe(false);
  });

  it('personnel : sa session ouverte avant l’activation de la structure reste ouverte', async () => {
    global(true); structure(true);
    await expect(codeApplicationExige('INFIRMIER', new Date('2026-12-28T11:00:00Z'), 'st-1')).resolves.toBe(false);
    await expect(codeApplicationExige('INFIRMIER', new Date('2026-12-28T13:00:00Z'), 'st-1')).resolves.toBe(true);
  });

  it('la carte de la structure n’existe que si le super admin l’a active', async () => {
    await expect(securitePersonnelDisponible('ADMIN_STRUCTURE')).resolves.toBe(false);
    global(true);
    await expect(securitePersonnelDisponible('ADMIN_STRUCTURE')).resolves.toBe(true);
    await expect(securitePersonnelDisponible('MEDECIN')).resolves.toBe(false);
  });
});

describe('les sessions', () => {
  function session(role: string, ouverteLe: string, twoFaActive = false, idStructure: string | null = 'st-1') {
    verifyAccessToken.mockReturnValue({ userId: 'u-1', sessionId: 's-1' });
    p.session.findUnique.mockResolvedValue({
      id: 's-1', idUtilisateur: 'u-1', expireLe: new Date(Date.now() + 60_000), ouverteLe: new Date(ouverteLe),
      utilisateur: { id: 'u-1', role, estActif: true, twoFaActive, idStructure },
    });
  }

  it('admin de structure ouverte apres l’activation, sans application : conduit a la mise en place', async () => {
    global(true);
    session('ADMIN_STRUCTURE', '2026-12-28T11:00:00Z');
    await expect(verifySessionFromToken('x')).rejects.toBeInstanceOf(CodeApplicationRequisError);
  });

  it('admin de structure ouverte avant : continue', async () => {
    global(true);
    session('ADMIN_STRUCTURE', '2026-12-28T09:00:00Z');
    await expect(verifySessionFromToken('x')).resolves.toEqual({ userId: 'u-1', role: 'ADMIN_STRUCTURE', sessionId: 's-1' });
  });

  it('application deja en place : passe, sans lire le reglage', async () => {
    global(true);
    session('ADMIN_STRUCTURE', '2026-12-28T11:00:00Z', true);
    await expect(verifySessionFromToken('x')).resolves.toEqual({ userId: 'u-1', role: 'ADMIN_STRUCTURE', sessionId: 's-1' });
    expect(p.parametresSysteme.findUnique).not.toHaveBeenCalled();
  });

  it('agent d’une structure qui l’exige, session ouverte apres : conduit a la mise en place', async () => {
    global(true); structure(true);
    session('CAISSIER', '2026-12-28T13:00:00Z');
    await expect(verifySessionFromToken('x')).rejects.toBeInstanceOf(CodeApplicationRequisError);
  });

  it('agent d’une autre structure : passe', async () => {
    global(true); structure(true);
    session('CAISSIER', '2026-12-28T13:00:00Z', false, 'st-2');
    await expect(verifySessionFromToken('x')).resolves.toEqual({ userId: 'u-1', role: 'CAISSIER', sessionId: 's-1' });
  });
});

// ── Le super admin ──

function auteur(surcharge: Record<string, unknown> = {}) {
  p.utilisateur.findUnique.mockResolvedValue({
    id: 'sa-1', role: 'SUPER_ADMIN', email: 'sa@exemple.gn', prenom: 'A', nom: 'B', langue: 'fr',
    motDePasseHash: 'h', twoFaActive: true, twoFaSecret: 'chiffre', idStructure: null, ...surcharge,
  });
}
function confirme(motDePasse = true, code = true) {
  verifyPassword.mockResolvedValue(motDePasse);
  verifierSecondFacteur.mockResolvedValue(code);
}

const ADMINS = [
  { id: 'as-1', email: 'dir@clinique.gn', prenom: 'Fanta', nom: 'Camara', langue: 'fr' },
  { id: 'as-2', email: null, prenom: 'Ousmane', nom: 'Bah', langue: 'en' },
];

describe('l’etat montre au super admin', () => {
  it('le reglage et le nombre d’admins de structure actifs qui ont l’application', async () => {
    global(true);
    p.utilisateur.count.mockResolvedValueOnce(12).mockResolvedValueOnce(5);
    await expect(etatSecuriteConnexion()).resolves.toEqual({
      codeApplicationStructures: true, depuis: DEPUIS, structures: { total: 12, configures: 5 },
    });
    expect(p.utilisateur.count).toHaveBeenNthCalledWith(1, { where: { role: 'ADMIN_STRUCTURE', estActif: true, supprimeLe: null } });
    expect(p.utilisateur.count).toHaveBeenNthCalledWith(2, { where: { role: 'ADMIN_STRUCTURE', estActif: true, supprimeLe: null, twoFaActive: true } });
  });
});

describe('l’interrupteur du super admin', () => {
  const dto = { codeApplicationStructures: true, motDePasse: 'mot-de-passe', code: '123456' };

  it('un autre admin : refuse, rien ne change', async () => {
    auteur({ role: 'ADMIN_NATIONAL' });
    await expect(modifierSecuriteConnexion('sa-1', dto)).rejects.toBeInstanceOf(ForbiddenError);
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('mauvais mot de passe : refuse, le code n’est meme pas lu', async () => {
    auteur(); confirme(false);
    await expect(modifierSecuriteConnexion('sa-1', dto)).rejects.toBeInstanceOf(ValidationError);
    expect(verifierSecondFacteur).not.toHaveBeenCalled();
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('mauvais code : refuse', async () => {
    auteur(); confirme(true, false);
    await expect(modifierSecuriteConnexion('sa-1', dto)).rejects.toBeInstanceOf(ValidationError);
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('activer : la date du jour, et chaque admin de structure est prevenu', async () => {
    auteur(); confirme();
    p.utilisateur.findMany.mockResolvedValueOnce(ADMINS);
    const avant = Date.now();
    await modifierSecuriteConnexion('sa-1', dto);
    await annonceEnCours();
    const appel = p.parametresSysteme.upsert.mock.calls[0][0];
    expect(appel.where).toEqual({ id: ID_SECURITE_CONNEXION });
    expect(appel.update.valeurs.codeApplicationStructures).toBe(true);
    expect(new Date(appel.update.valeurs.depuis).getTime()).toBeGreaterThanOrEqual(avant);
    expect(cacheDel).toHaveBeenCalled();
    expect(p.utilisateur.findMany.mock.calls[0][0].where).toEqual({ role: 'ADMIN_STRUCTURE', estActif: true, supprimeLe: null });
    // Deux notifications ; un seul courriel (le second compte n'a pas d'adresse).
    expect(notifierSansBloquer).toHaveBeenCalledTimes(2);
    expect(notifierSansBloquer.mock.calls[1][0]).toMatchObject({ idUtilisateur: 'as-2', type: 'SECURITE_COMPTE', titre: 'Authenticator app required' });
    expect(envoyerAnnonceCodeApplication).toHaveBeenCalledTimes(1);
    expect(envoyerAnnonceCodeApplication).toHaveBeenCalledWith({
      destinataire: 'dir@clinique.gn', prenomNom: 'Fanta Camara', evenement: 'EXIGE', structure: null, langue: 'fr',
    });
  });

  it('un courriel qui echoue n’arrete pas les suivants', async () => {
    auteur(); confirme();
    p.utilisateur.findMany.mockResolvedValueOnce([ADMINS[0], { ...ADMINS[0], id: 'as-3', email: 'autre@clinique.gn' }]);
    envoyerAnnonceCodeApplication.mockRejectedValueOnce(new Error('smtp'));
    await modifierSecuriteConnexion('sa-1', dto);
    await annonceEnCours();
    expect(envoyerAnnonceCodeApplication).toHaveBeenCalledTimes(2);
  });

  it('reactiver alors qu’il l’est deja : la date reste, personne n’est reprevenu', async () => {
    auteur(); confirme(); global(true);
    await modifierSecuriteConnexion('sa-1', dto);
    await annonceEnCours();
    expect(p.parametresSysteme.upsert.mock.calls[0][0].update.valeurs).toEqual({ codeApplicationStructures: true, depuis: DEPUIS });
    expect(p.utilisateur.findMany).not.toHaveBeenCalled();
    expect(envoyerAnnonceCodeApplication).not.toHaveBeenCalled();
  });

  it('desactiver : plus de date, les reglages des structures sont retires, admins et personnel prevenus', async () => {
    auteur(); confirme(); global(true); structure(true);
    const agent = { id: 'ag-1', email: 'caisse@clinique.gn', prenom: 'Aïssata', nom: 'Diallo', langue: 'fr' };
    p.utilisateur.findMany.mockResolvedValueOnce([ADMINS[0]]).mockResolvedValueOnce([agent]);
    await modifierSecuriteConnexion('sa-1', { ...dto, codeApplicationStructures: false });
    await annonceEnCours();
    expect(p.parametresSysteme.upsert.mock.calls[0][0].update.valeurs).toEqual({ codeApplicationStructures: false, depuis: null });
    expect(p.parametresSysteme.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [LIGNE_STRUCTURE] } } });
    expect(p.utilisateur.findMany.mock.calls[1][0].where).toMatchObject({ idStructure: { in: ['st-1'] } });
    expect(envoyerAnnonceCodeApplication.mock.calls.map((c) => [c[0].destinataire, c[0].evenement])).toEqual([
      ['dir@clinique.gn', 'LEVE'], ['caisse@clinique.gn', 'LEVE'],
    ]);
  });
});

// ── L'administrateur de structure ──

function directeur(surcharge: Record<string, unknown> = {}) {
  auteur({ id: 'as-1', role: 'ADMIN_STRUCTURE', idStructure: 'st-1', ...surcharge });
}

describe('la carte de la structure', () => {
  it('super admin pas encore active : indisponible, et rien ne se regle', async () => {
    directeur(); confirme();
    await expect(etatSecuriteStructure('as-1')).resolves.toMatchObject({ disponible: false, actif: false });
    await expect(modifierSecuriteStructure('as-1', { actif: true, motDePasse: 'x', code: '123456' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('l’etat : le reglage, et le personnel actif de la structure qui a l’application', async () => {
    directeur(); global(true); structure(true);
    p.utilisateur.count.mockResolvedValueOnce(30).mockResolvedValueOnce(8);
    await expect(etatSecuriteStructure('as-1')).resolves.toEqual({
      disponible: true, actif: true, depuis: DEPUIS_STRUCTURE, adminAConfigure: true, personnel: { total: 30, configures: 8 },
    });
    expect(p.utilisateur.count.mock.calls[0][0].where).toMatchObject({ idStructure: 'st-1', estActif: true, supprimeLe: null });
  });

  it('une pharmacie : pas encore', async () => {
    directeur(); global(true);
    p.structureSante.findUnique.mockResolvedValue({ id: 'st-1', nom: 'Pharmacie', type: 'PHARMACIE' });
    await expect(etatSecuriteStructure('as-1')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('un autre role : refuse', async () => {
    auteur({ role: 'MEDECIN', idStructure: 'st-1' }); global(true);
    await expect(modifierSecuriteStructure('as-1', { actif: true, motDePasse: 'x', code: '123456' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('l’administrateur sans application lui-meme : il doit d’abord la mettre en place', async () => {
    directeur({ twoFaActive: false }); global(true); confirme();
    await expect(modifierSecuriteStructure('as-1', { actif: true, motDePasse: 'x', code: '123456' })).rejects.toBeInstanceOf(ValidationError);
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('mauvais code : refuse', async () => {
    directeur(); global(true); confirme(true, false);
    await expect(modifierSecuriteStructure('as-1', { actif: true, motDePasse: 'x', code: '123456' })).rejects.toBeInstanceOf(ValidationError);
    expect(p.parametresSysteme.upsert).not.toHaveBeenCalled();
  });

  it('activer : sa propre ligne, et tout son personnel est prevenu au nom de la structure', async () => {
    directeur(); global(true); confirme();
    const agent = { id: 'ag-1', email: 'accueil@clinique.gn', prenom: 'Mariama', nom: 'Sylla', langue: 'fr' };
    p.utilisateur.findMany.mockResolvedValueOnce([agent]);
    await modifierSecuriteStructure('as-1', { actif: true, motDePasse: 'x', code: '123456' });
    await annonceEnCours();
    const appel = p.parametresSysteme.upsert.mock.calls[0][0];
    expect(appel.where).toEqual({ id: LIGNE_STRUCTURE });
    expect(appel.update.valeurs.actif).toBe(true);
    expect(p.utilisateur.findMany.mock.calls[0][0].where).toMatchObject({ idStructure: 'st-1', estActif: true, supprimeLe: null });
    expect(p.utilisateur.findMany.mock.calls[0][0].where.role.in).toEqual(expect.arrayContaining(['MEDECIN', 'AGENT_ACCUEIL', 'CAISSIER', 'TECHNICIEN_LABO']));
    expect(envoyerAnnonceCodeApplication).toHaveBeenCalledWith({
      destinataire: 'accueil@clinique.gn', prenomNom: 'Mariama Sylla', evenement: 'EXIGE', structure: 'Clinique Ratoma', langue: 'fr',
    });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'ag-1', type: 'SECURITE_COMPTE' }));
  });

  it('reactiver alors qu’il l’est deja : la date reste, personne n’est reprevenu', async () => {
    directeur(); global(true); structure(true); confirme();
    await modifierSecuriteStructure('as-1', { actif: true, motDePasse: 'x', code: '123456' });
    await annonceEnCours();
    expect(p.parametresSysteme.upsert.mock.calls[0][0].update.valeurs).toEqual({ actif: true, depuis: DEPUIS_STRUCTURE });
    expect(envoyerAnnonceCodeApplication).not.toHaveBeenCalled();
  });

  it('desactiver : la ligne disparait, le personnel est prevenu du retour au courriel', async () => {
    directeur(); global(true); structure(true); confirme();
    p.utilisateur.findMany.mockResolvedValueOnce([{ id: 'ag-1', email: 'labo@clinique.gn', prenom: 'Sékou', nom: 'Touré', langue: 'fr' }]);
    await modifierSecuriteStructure('as-1', { actif: false, motDePasse: 'x', code: '123456' });
    await annonceEnCours();
    expect(p.parametresSysteme.deleteMany).toHaveBeenCalledWith({ where: { id: LIGNE_STRUCTURE } });
    expect(envoyerAnnonceCodeApplication.mock.calls[0][0]).toMatchObject({ evenement: 'LEVE', structure: 'Clinique Ratoma' });
  });
});

describe('le corps des requetes', () => {
  it('le code de l’application seulement, pas un code de secours (il resterait au journal)', () => {
    const base = { codeApplicationStructures: true, motDePasse: 'x' };
    expect(modifierSecuriteConnexionSchema.safeParse({ ...base, code: '123456' }).success).toBe(true);
    expect(modifierSecuriteConnexionSchema.safeParse({ ...base, code: 'K7QM-3XPA' }).success).toBe(false);
    expect(modifierSecuriteConnexionSchema.safeParse({ ...base, code: '123456', autre: 1 }).success).toBe(false);
    expect(modifierSecuriteConnexionStructureSchema.safeParse({ actif: true, motDePasse: 'x', code: '123456' }).success).toBe(true);
    expect(modifierSecuriteConnexionStructureSchema.safeParse({ actif: true, motDePasse: 'x', code: 'K7QM-3XPA' }).success).toBe(false);
  });
});
