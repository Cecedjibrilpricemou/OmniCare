// S5 : les conteneurs de production tournent avec le moins de droits possible.
//
// - `no-new-privileges` sur chaque service : un programme du conteneur ne
//   gagne jamais plus de droits que celui qui l'a lance.
// - `cap_drop: ALL` : l'API, les sites et les migrations n'ont aucun droit
//   systeme ; postgres et redis gardent seulement ceux de leur demarrage.
// - aucun service privilegie, aucun acces au moteur Docker, aucun reseau de
//   l'hote : un seul de ces trois donnerait le serveur entier.
//
// Un nouveau service doit choisir sa place ici : le test echoue tant qu'il
// n'y est pas.
import { readFileSync } from 'fs';
import { join } from 'path';

const RACINE = join(__dirname, '..', '..', '..');
const compose = readFileSync(join(RACINE, 'docker', 'docker-compose.prod.yml'), 'utf8').replace(/\r\n/g, '\n');

const SANS_AUCUN_DROIT = ['migrate', 'api', 'web', 'web-pro', 'web-admin'];
const DROITS_DU_DEMARRAGE: Record<string, string[]> = {
  postgres: ['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETGID', 'SETUID'],
  redis: ['CHOWN', 'DAC_OVERRIDE', 'SETGID', 'SETUID'],
};
// Lisent et reecrivent les fichiers du compte de l'API : droits gardes.
const DROITS_GARDES = ['sauvegarde', 'restauration'];

function services(): Map<string, string> {
  const corps = compose.match(/\nservices:\n([\s\S]*?)\nvolumes:\n/)?.[1] ?? '';
  const blocs = new Map<string, string>();
  for (const morceau of corps.split(/\n(?=  [a-z][\w-]*:\n)/)) {
    const nom = /^  ([a-z][\w-]*):\n/.exec(morceau.replace(/^(\s*#.*\n)+/, ''))?.[1];
    if (nom) blocs.set(nom, morceau);
  }
  return blocs;
}

function liste(bloc: string, cle: string): string[] {
  const m = new RegExp(`\\n    ${cle}:\\n((?:      - .*\\n?)+)`).exec(bloc);
  return m ? m[1]!.trim().split('\n').map((l) => l.replace(/^\s*- /, '').trim()) : [];
}

describe('S5 : droits des conteneurs de production', () => {
  const blocs = services();

  it('chaque service a sa place dans ce test', () => {
    expect([...blocs.keys()].sort()).toEqual(
      [...SANS_AUCUN_DROIT, ...Object.keys(DROITS_DU_DEMARRAGE), ...DROITS_GARDES].sort(),
    );
  });

  it('aucun service ne gagne de droits en cours de route', () => {
    for (const [nom, bloc] of blocs) {
      expect({ nom, opts: liste(bloc, 'security_opt') }).toEqual({ nom, opts: ['no-new-privileges:true'] });
    }
  });

  it('l API, les sites et les migrations n ont aucun droit systeme', () => {
    for (const nom of SANS_AUCUN_DROIT) {
      const bloc = blocs.get(nom)!;
      expect({ nom, retires: liste(bloc, 'cap_drop'), ajoutes: liste(bloc, 'cap_add') }).toEqual({ nom, retires: ['ALL'], ajoutes: [] });
    }
  });

  it('postgres et redis gardent seulement les droits de leur demarrage', () => {
    for (const [nom, droits] of Object.entries(DROITS_DU_DEMARRAGE)) {
      const bloc = blocs.get(nom)!;
      expect({ nom, retires: liste(bloc, 'cap_drop'), ajoutes: liste(bloc, 'cap_add') }).toEqual({ nom, retires: ['ALL'], ajoutes: droits });
    }
  });

  it('aucun service privilegie, ni acces au moteur Docker, ni reseau ou processus de l hote', () => {
    expect(compose).not.toMatch(/privileged:\s*true/);
    expect(compose).not.toMatch(/docker\.sock/);
    expect(compose).not.toMatch(/network_mode:\s*['"]?host/);
    expect(compose).not.toMatch(/pid:\s*['"]?host/);
    expect(compose).not.toMatch(/SYS_ADMIN|NET_ADMIN|SYS_PTRACE/);
  });

  it('le relais des appels (service a part) garde seulement le droit que porte son programme', () => {
    const turn = readFileSync(join(RACINE, 'docker', 'turn', 'docker-compose.yml'), 'utf8').replace(/\r\n/g, '\n');
    expect(liste(turn, 'security_opt')).toEqual(['no-new-privileges:true']);
    expect(liste(turn, 'cap_drop')).toEqual(['ALL']);
    expect(liste(turn, 'cap_add')).toEqual(['NET_BIND_SERVICE']);
    expect(turn).not.toMatch(/network_mode|privileged|docker\.sock/);
  });

  it('l API et les sites tournent sans root dans leur image', () => {
    const derniereEtape = (f: string) => readFileSync(join(RACINE, f), 'utf8').replace(/\r\n/g, '\n').split(/\nFROM /).pop()!;
    expect(derniereEtape('apps/api/Dockerfile')).toMatch(/\nUSER node\n/);
    expect(derniereEtape('apps/web/Dockerfile')).toMatch(/\nUSER nginx\n/);
  });
});
