// Lot T1 (2026-12-11) : la demande de teleconsultation.
//
// Le patient choisit « Au cabinet » ou « En ligne ». En ligne, la demande
// porte ses reponses, le resultat du test et la version des conditions
// acceptee. Un signe d'urgence n'arrive jamais ici ; les reponses conseillent
// le cabinet sans rien bloquer ; le journal d'audit ne garde pas les reponses.
import { raisonsConseilCabinet } from '@baobaoheath/shared-types';
import type { PreparationTeleconsultationDto } from '@baobaoheath/shared-types';
import { creerDemande, orienterDemande, accepterDemande } from '../src/services/demande-rendez-vous.service';
import { infoTeleconsultation, preparationPourDemande, blocTestDebit, OCTETS_TEST_DEBIT } from '../src/services/teleconsultation.service';
import { mesConsentements, PORTEES_DURABLES } from '../src/services/consentement.service';
import { creerDemandeRendezVousSchema, updateParametresSystemeSchema } from '../src/validators/api.schemas';
import { CLES_MASQUEES_RECENTES, SENSITIVE_KEYS, sanitize } from '../src/services/audit.service';
import { PARAMETRES_PAR_DEFAUT } from '../src/services/parametres.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    patientProfile: { findUnique: jest.fn() },
    structureSante: { findFirst: jest.fn() },
    demandeRendezVous: {
      findFirst: jest.fn(), findMany: jest.fn(), findUniqueOrThrow: jest.fn(),
      create: jest.fn(), update: jest.fn(), updateMany: jest.fn(),
    },
    texteConsentement: { findFirst: jest.fn() },
    consentementPatient: { findMany: jest.fn() },
    reglesTeleconsultation: { findUnique: jest.fn(), findMany: jest.fn() },
    acteTarife: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/acces-dossier.service', () => ({ demanderAccesDossier: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({
  notifierSansBloquer: jest.fn(), envoyerSmsSimule: jest.fn(),
}));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn() }));
jest.mock('../src/services/parametres.service', () => {
  const vrai = jest.requireActual('../src/services/parametres.service');
  return { ...vrai, getValeursParametres: jest.fn(), getIdentitePlateforme: jest.fn() };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M; findMany: M };
    patientProfile: { findUnique: M };
    structureSante: { findFirst: M };
    demandeRendezVous: { findFirst: M; create: M; updateMany: M };
    texteConsentement: { findFirst: M };
    consentementPatient: { findMany: M };
    reglesTeleconsultation: { findUnique: M; findMany: M };
    acteTarife: { findFirst: M; findMany: M; count: M };
  };
};
const { getValeursParametres } = jest.requireMock('../src/services/parametres.service') as { getValeursParametres: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const TEXTE = {
  id: 'texte-tele-fr-1', scope: 'TELECONSULTATION', langue: 'fr', version: 1,
  titre: 'Conditions de la consultation en ligne', corps: 'Rien n’est enregistré.', publieLe: new Date('2026-12-11'),
};

const BONNE: PreparationTeleconsultationDto = {
  appareil: 'ANDROID', connexion: 'WIFI', endroitCalme: true, peutMontrer: 'OUI', testAppareil: 'OK',
};

function ouverte(oui: boolean) {
  getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: oui, numeroUrgence: '117' } });
}

const ligneCreee = (extra: Record<string, unknown> = {}) => ({
  id: 'dr-1', motif: 'Toux depuis une semaine', statut: 'EN_ATTENTE',
  creeLe: new Date('2026-12-11T08:00:00Z'), traiteeLe: null, motifRefus: null,
  patient: {
    id: 'pat-1', dateNaissance: new Date('1990-01-01'), sexe: 'F',
    utilisateur: { prenom: 'Aissatou', nom: 'Bah', telephone: '620000001' },
  },
  structure: { id: 'struct-A', nom: 'Clinique A', prefecture: 'Conakry' },
  medecin: null, episode: null, mode: 'CABINET', preparation: null,
  ...extra,
});

beforeEach(() => {
  jest.resetAllMocks();
  ouverte(true);
  prisma.patientProfile.findUnique.mockResolvedValue({ id: 'pat-1', idStructurePreferee: 'struct-A' });
  prisma.utilisateur.findUnique.mockResolvedValue({ langue: 'fr' });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'agent-1' }]);
  prisma.structureSante.findFirst.mockResolvedValue({ id: 'struct-A', nom: 'Clinique A' });
  prisma.demandeRendezVous.findFirst.mockResolvedValue(null);
  prisma.texteConsentement.findFirst.mockResolvedValue(TEXTE);
  prisma.demandeRendezVous.create.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve(ligneCreee({ mode: data['mode'] })));
  notifierSansBloquer.mockResolvedValue(undefined);
  // Lot T2 : la clinique A propose la consultation en ligne. Lot T7 : avec
  // une consultation cochee, que le patient choisit.
  prisma.reglesTeleconsultation.findUnique.mockResolvedValue({ proposee: true, idActe: null, dureeMinutes: 20, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0 });
  prisma.acteTarife.count.mockResolvedValue(1);
  prisma.acteTarife.findFirst.mockResolvedValue({ id: 'acte-1', prixGnf: 120_000 });
  prisma.acteTarife.findMany.mockResolvedValue([{ id: 'acte-1', libelle: 'Consultation generale', prixGnf: 120_000, idStructure: 'struct-A' }]);
});

describe('raisonsConseilCabinet — un conseil, calcule pareil des deux cotes', () => {
  it('ne conseille rien quand tout est bon', () => {
    expect(raisonsConseilCabinet(BONNE)).toEqual([]);
  });

  it.each([
    [{ appareil: 'AUTRE' }, 'APPAREIL_INADAPTE'],
    [{ connexion: 'FAIBLE_OU_INCONNUE' }, 'CONNEXION_FAIBLE'],
    [{ testAppareil: 'CONNEXION_FAIBLE' }, 'CONNEXION_FAIBLE'],
    [{ endroitCalme: false }, 'PAS_D_ENDROIT_CALME'],
    [{ peutMontrer: 'NON' }, 'NE_PEUT_PAS_MONTRER'],
    [{ testAppareil: 'CAMERA_KO' }, 'TEST_CAMERA_KO'],
    [{ testAppareil: 'MICRO_KO' }, 'TEST_MICRO_KO'],
    [{ testAppareil: 'NON_FAIT' }, 'TEST_NON_FAIT'],
  ] as const)('%o donne %s', (changement, raison) => {
    expect(raisonsConseilCabinet({ ...BONNE, ...changement } as PreparationTeleconsultationDto)).toEqual([raison]);
  });

  it('« sans objet » pour montrer n est pas une mauvaise reponse', () => {
    expect(raisonsConseilCabinet({ ...BONNE, peutMontrer: 'SANS_OBJET' })).toEqual([]);
  });
});

describe('le schema de la demande', () => {
  const base = { motif: 'Toux depuis une semaine', idStructure: 'struct-A' };

  it('accepte une demande au cabinet comme avant', () => {
    expect(creerDemandeRendezVousSchema.safeParse(base).success).toBe(true);
    expect(creerDemandeRendezVousSchema.safeParse({ ...base, mode: 'CABINET' }).success).toBe(true);
  });

  it('accepte une demande en ligne complete', () => {
    const r = creerDemandeRendezVousSchema.safeParse({
      ...base, mode: 'EN_LIGNE', preparation: BONNE, idTexteConsentement: 'texte-tele-fr-1', aucunSigneUrgence: true,
      idActeEnLigne: 'acte-1',
    });
    expect(r.success).toBe(true);
  });

  it.each(['preparation', 'idTexteConsentement', 'aucunSigneUrgence', 'idActeEnLigne'])('refuse une demande en ligne sans %s', (champ) => {
    const complet: Record<string, unknown> = {
      ...base, mode: 'EN_LIGNE', preparation: BONNE, idTexteConsentement: 'texte-tele-fr-1', aucunSigneUrgence: true,
      idActeEnLigne: 'acte-1',
    };
    delete complet[champ];
    expect(creerDemandeRendezVousSchema.safeParse(complet).success).toBe(false);
  });

  // Un signe d'urgence ne se declare pas : la demande s'arrete sur l'appareil.
  it('refuse aucunSigneUrgence a false', () => {
    const r = creerDemandeRendezVousSchema.safeParse({
      ...base, mode: 'EN_LIGNE', preparation: BONNE, idTexteConsentement: 't', aucunSigneUrgence: false,
    });
    expect(r.success).toBe(false);
  });

  it('refuse des reponses en ligne sur une demande au cabinet', () => {
    expect(creerDemandeRendezVousSchema.safeParse({ ...base, preparation: BONNE }).success).toBe(false);
    expect(creerDemandeRendezVousSchema.safeParse({ ...base, idActeEnLigne: 'acte-1' }).success).toBe(false);
  });

  it('refuse une reponse hors liste et un champ inconnu', () => {
    const enLigne = { ...base, mode: 'EN_LIGNE', idTexteConsentement: 't', aucunSigneUrgence: true };
    expect(creerDemandeRendezVousSchema.safeParse({ ...enLigne, preparation: { ...BONNE, appareil: 'TABLETTE' } }).success).toBe(false);
    expect(creerDemandeRendezVousSchema.safeParse({ ...enLigne, preparation: { ...BONNE, symptomes: 'fievre' } }).success).toBe(false);
  });
});

describe('creerDemande — en ligne', () => {
  const dto = {
    motif: 'Toux depuis une semaine', idStructure: 'struct-A', mode: 'EN_LIGNE' as const,
    preparation: BONNE, idTexteConsentement: 'texte-tele-fr-1', aucunSigneUrgence: true as const,
    idActeEnLigne: 'acte-1',
  };

  it('enregistre le mode, les reponses, le conseil, la version acceptee et la consultation choisie au prix vu', async () => {
    await creerDemande('u-1', dto);
    const data = prisma.demandeRendezVous.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      mode: 'EN_LIGNE', idMedecin: null,
      preparation: { create: { ...BONNE, conseilCabinet: false, idTexteConsentement: 'texte-tele-fr-1' } },
      idActeEnLigne: 'acte-1', prixEnLigneGnf: 120_000,
    });
  });

  // Lot T7 : le patient choisit parmi les consultations cochees par la clinique.
  it('verifie la consultation choisie : proposee en ligne par cette clinique', async () => {
    await creerDemande('u-1', dto);
    expect(prisma.acteTarife.findFirst.mock.calls[0][0].where).toEqual({
      id: 'acte-1', idStructure: 'struct-A', actif: true, categorie: 'CONSULTATION', proposeEnLigne: true,
    });
  });

  it('refuse une consultation que la clinique ne propose pas en ligne', async () => {
    prisma.acteTarife.findFirst.mockResolvedValue(null);
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.demandeRendezVous.create).not.toHaveBeenCalled();
  });

  it('enregistre le conseil sans refuser la demande', async () => {
    await creerDemande('u-1', { ...dto, preparation: { ...BONNE, endroitCalme: false, testAppareil: 'NON_FAIT' } });
    expect(prisma.demandeRendezVous.create.mock.calls[0][0].data.preparation.create.conseilCabinet).toBe(true);
  });

  // L'accueil choisira le medecin (lot T2) : un medecin souhaite n'est pas retenu.
  it('ignore le medecin souhaite et previent l accueil', async () => {
    await creerDemande('u-1', { ...dto, idMedecin: 'med-1' });
    expect(prisma.utilisateur.findFirst).not.toHaveBeenCalled();
    expect(prisma.demandeRendezVous.create.mock.calls[0][0].data.idMedecin).toBeNull();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'agent-1', titre: 'Demande de consultation en ligne',
    }));
  });

  // Lot T2 : l'ouverture a deux niveaux, le pays et la clinique.
  it('refuse dans une clinique qui ne la propose pas', async () => {
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue({ proposee: false, idActe: null, dureeMinutes: 20 });
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ConflictError);
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue(null);
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.demandeRendezVous.create).not.toHaveBeenCalled();
  });

  it('refuse quand la clinique n a plus aucune consultation en ligne active', async () => {
    prisma.acteTarife.count.mockResolvedValue(0);
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ConflictError);
  });

  it('refuse tant que l administration ne l a pas ouverte', async () => {
    ouverte(false);
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.demandeRendezVous.create).not.toHaveBeenCalled();
  });

  it('refuse sans texte de conditions publie', async () => {
    prisma.texteConsentement.findFirst.mockResolvedValue(null);
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.demandeRendezVous.create).not.toHaveBeenCalled();
  });

  // Le texte a change pendant que le patient remplissait sa demande.
  it('refuse une version perimee des conditions', async () => {
    prisma.texteConsentement.findFirst.mockResolvedValue({ ...TEXTE, id: 'texte-tele-fr-2', version: 2 });
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ConflictError);
  });

  it('lit les conditions dans la langue du patient', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ langue: 'en' });
    prisma.texteConsentement.findFirst.mockResolvedValue({ ...TEXTE, id: 'texte-tele-en-1', langue: 'en' });
    await expect(creerDemande('u-1', dto)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.texteConsentement.findFirst.mock.calls[0][0].where).toMatchObject({ scope: 'TELECONSULTATION', langue: 'en' });
  });

  it('refuse sans declaration d absence de signe d urgence, meme sans le schema', async () => {
    const { aucunSigneUrgence: _retire, ...sans } = dto;
    await expect(creerDemande('u-1', sans)).rejects.toBeInstanceOf(ValidationError);
  });

  it('une demande au cabinet ne lit ni le reglage ni les conditions', async () => {
    await creerDemande('u-1', { motif: 'Toux depuis une semaine', idStructure: 'struct-A' });
    expect(getValeursParametres).not.toHaveBeenCalled();
    expect(prisma.texteConsentement.findFirst).not.toHaveBeenCalled();
    expect(prisma.demandeRendezVous.create.mock.calls[0][0].data).toMatchObject({ mode: 'CABINET' });
    expect(prisma.demandeRendezVous.create.mock.calls[0][0].data.preparation).toBeUndefined();
  });
});

describe('en attendant le lot T2, une demande en ligne ne s oriente ni ne s accepte', () => {
  const agent = { userId: 'agent-1', role: 'AGENT_ACCUEIL' } as JwtPayload;

  it('l accueil ne l oriente pas vers un medecin', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
    prisma.demandeRendezVous.findFirst.mockResolvedValue({
      id: 'dr-1', statut: 'EN_ATTENTE', mode: 'EN_LIGNE', medecin: null,
      patient: { utilisateur: { prenom: 'A', nom: 'B' } },
    });
    await expect(orienterDemande(agent, 'dr-1', 'med-1')).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.demandeRendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('un medecin ne l accepte pas en rendez-vous au cabinet', async () => {
    prisma.demandeRendezVous.findFirst.mockResolvedValue({
      id: 'dr-1', statut: 'EN_ATTENTE', mode: 'EN_LIGNE', motif: 'x',
      patient: { id: 'pat-1', utilisateur: { prenom: 'A', nom: 'B' } }, structure: { id: 'struct-A', nom: 'Clinique A' },
    });
    await expect(accepterDemande('med-1', 'dr-1', { prevuLe: '2026-12-20T10:00:00Z' })).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.demandeRendezVous.updateMany).not.toHaveBeenCalled();
  });
});

describe('infoTeleconsultation et le test de l appareil', () => {
  it('ouverte quand le reglage et un texte publie sont la', async () => {
    const info = await infoTeleconsultation('u-1');
    expect(info).toMatchObject({ ouverte: true, numeroUrgence: '117', texteConsentement: { id: 'texte-tele-fr-1', version: 1 } });
  });

  // Lot T2 : « En ligne » seulement pour les cliniques qui la proposent.
  it('liste les cliniques qui la proposent, et dit si le patient a un e-mail', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ langue: 'fr', email: null });
    expect(await infoTeleconsultation('u-1')).toMatchObject({
      etablissements: ['struct-A'], aUnEmail: false,
      // Lot T7 : chaque clinique avec ses consultations en ligne et leur prix.
      consultations: { 'struct-A': [{ id: 'acte-1', libelle: 'Consultation generale', prixGnf: 120_000 }] },
    });
    prisma.utilisateur.findUnique.mockResolvedValue({ langue: 'fr', email: 'a@exemple.gn' });
    expect((await infoTeleconsultation('u-1')).aUnEmail).toBe(true);
  });

  it('aucune clinique quand le pays ne l a pas ouverte', async () => {
    ouverte(false);
    expect((await infoTeleconsultation('u-1')).etablissements).toEqual([]);
    expect(prisma.acteTarife.findMany).not.toHaveBeenCalled();
  });

  it('fermee sans texte publie, meme si le reglage est ouvert', async () => {
    prisma.texteConsentement.findFirst.mockResolvedValue(null);
    expect(await infoTeleconsultation('u-1')).toMatchObject({ ouverte: false, texteConsentement: null });
  });

  it('fermee par le reglage', async () => {
    ouverte(false);
    expect((await infoTeleconsultation('u-1')).ouverte).toBe(false);
  });

  // 2026-12-12 : le numero d'urgence de la structure par defaut du patient,
  // proche de lui, avant celui de la plateforme.
  describe('le numero d urgence montre au patient', () => {
    const clinique = { nom: 'Clinique de Gaoual', telephoneUrgence: ' +224620000077 ', estActive: true, supprimeeLe: null };

    it('celui de sa structure par defaut, avec son nom', async () => {
      prisma.patientProfile.findUnique.mockResolvedValue({ structurePreferee: clinique });
      expect(await infoTeleconsultation('u-1')).toMatchObject({
        numeroUrgence: '+224620000077', structureUrgence: 'Clinique de Gaoual',
      });
      expect(prisma.patientProfile.findUnique.mock.calls[0][0].where).toEqual({ idUtilisateur: 'u-1' });
    });

    it('sa structure n a pas de numero : celui de la plateforme', async () => {
      prisma.patientProfile.findUnique.mockResolvedValue({ structurePreferee: { ...clinique, telephoneUrgence: null } });
      expect(await infoTeleconsultation('u-1')).toMatchObject({ numeroUrgence: '117', structureUrgence: null });
    });

    it('une structure fermee ou supprimee ne compte pas', async () => {
      prisma.patientProfile.findUnique.mockResolvedValue({ structurePreferee: { ...clinique, estActive: false } });
      expect((await infoTeleconsultation('u-1')).structureUrgence).toBeNull();
      prisma.patientProfile.findUnique.mockResolvedValue({ structurePreferee: { ...clinique, supprimeeLe: new Date() } });
      expect((await infoTeleconsultation('u-1')).structureUrgence).toBeNull();
    });

    it('sans structure par defaut ni numero de la plateforme : aucun numero', async () => {
      prisma.patientProfile.findUnique.mockResolvedValue({ structurePreferee: null });
      getValeursParametres.mockResolvedValue({
        ...PARAMETRES_PAR_DEFAUT,
        teleconsultation: { ...PARAMETRES_PAR_DEFAUT.teleconsultation, ouverte: true, numeroUrgence: '' },
      });
      expect(await infoTeleconsultation('u-1')).toMatchObject({ numeroUrgence: '', structureUrgence: null });
    });
  });

  it('le bloc du test fait 256 Ko, et seulement quand c est ouvert', async () => {
    expect((await blocTestDebit()).length).toBe(OCTETS_TEST_DEBIT);
    ouverte(false);
    await expect(blocTestDebit()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('preparationPourDemande recopie seulement les reponses attendues', async () => {
    const r = await preparationPourDemande('u-1', { ...BONNE, ...({ intrus: 'x' } as object) } as PreparationTeleconsultationDto, 'texte-tele-fr-1');
    expect(Object.keys(r).sort()).toEqual(
      ['appareil', 'connexion', 'conseilCabinet', 'endroitCalme', 'idTexteConsentement', 'peutMontrer', 'testAppareil'],
    );
  });
});

describe('les conditions ne sont pas un accord durable', () => {
  it('TELECONSULTATION n apparait pas dans « Mes consentements »', async () => {
    prisma.consentementPatient.findMany.mockResolvedValue([]);
    prisma.texteConsentement.findFirst.mockResolvedValue(null);
    const liste = await mesConsentements('pat-1', 'fr');
    expect(liste.map((c) => c.scope)).not.toContain('TELECONSULTATION');
    expect(PORTEES_DURABLES).not.toContain('TELECONSULTATION');
    expect(PORTEES_DURABLES).toHaveLength(4);
  });
});

describe('le journal d audit ne garde pas les reponses', () => {
  it('masque la preparation et la declaration d urgence', () => {
    const garde = sanitize({
      body: { motif: 'x', mode: 'EN_LIGNE', preparation: BONNE, aucunSigneUrgence: true, idTexteConsentement: 't' },
    }) as { body: Record<string, unknown> };
    expect(garde.body['preparation']).toBe('[REDACTED]');
    expect(garde.body['aucunSigneUrgence']).toBe('[REDACTED]');
    // Le motif est chiffre en base : deja masque (S3).
    expect(garde.body['motif']).toBe('[REDACTED]');
    expect(garde.body['mode']).toBe('EN_LIGNE');
  });

  // La liste de la migration de nettoyage S3 reste celle d'avant : ces cles
  // n'ont jamais ete ecrites en clair.
  it('ces cles sont a part de la liste nettoyee par la migration S3', () => {
    for (const k of CLES_MASQUEES_RECENTES) expect(SENSITIVE_KEYS.has(k)).toBe(false);
  });
});

describe('le reglage de l administration', () => {
  it('est fermee par defaut, sans numero invente', () => {
    expect(PARAMETRES_PAR_DEFAUT.teleconsultation).toEqual({ ouverte: false, numeroUrgence: '' });
  });

  it('accepte un numero court et refuse des lettres', () => {
    expect(updateParametresSystemeSchema.safeParse({ teleconsultation: { ouverte: true, numeroUrgence: '117' } }).success).toBe(true);
    expect(updateParametresSystemeSchema.safeParse({ teleconsultation: { numeroUrgence: 'appelez' } }).success).toBe(false);
    expect(updateParametresSystemeSchema.safeParse({ teleconsultation: { autre: 1 } }).success).toBe(false);
  });
});
