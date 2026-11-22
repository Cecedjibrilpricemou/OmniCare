// core/espace/adresses-espaces.ts — l'adresse de chaque espace, deduite de la page.
//
// Les trois espaces de la V2 vivent sur des adresses soeurs
// (docs/V2-TROIS-ESPACES.md, section 2) :
//
//   production  omnicare.pariso.tech        pro.omnicare.pariso.tech       admin.omnicare.pariso.tech
//   test        test.omnicare.pariso.tech   pro-test.omnicare.pariso.tech  admin-test.omnicare.pariso.tech
//   poste local localhost:4500              localhost:4400                 localhost:4300
//
// L'adresse d'un espace se deduit donc de celle de la page, comme l'adresse
// de l'API en developpement (environment.ts) : rien n'est ecrit en dur, et un
// changement de domaine ne demande aucune modification ici.
import type { EspacePlateforme } from '@baobaoheath/shared-types';

/** Le port de chaque espace sur un poste de developpement (`ng serve`). */
export const PORT_DE_DEVELOPPEMENT: Readonly<Record<EspacePlateforme, string>> = { front: '4500', pro: '4400', admin: '4300' };

const PREFIXE: Readonly<Record<EspacePlateforme, string>> = { front: '', pro: 'pro', admin: 'admin' };

interface Lieu { protocol: string; hostname: string; port: string }

/** L'adresse (sans chemin) de l'espace demande, vue depuis la page courante. */
export function adresseDeLEspace(espace: EspacePlateforme, ici: Lieu): string {
  const ports = Object.values(PORT_DE_DEVELOPPEMENT);
  if (ports.includes(ici.port)) {
    return `${ici.protocol}//${ici.hostname}:${PORT_DE_DEVELOPPEMENT[espace]}`;
  }
  const [premier, ...reste] = ici.hostname.split('.');
  const variantes: Record<string, { test: boolean }> = {
    pro: { test: false }, admin: { test: false }, test: { test: true }, 'pro-test': { test: true }, 'admin-test': { test: true },
  };
  const variante = premier !== undefined ? variantes[premier] : undefined;
  const base = variante ? reste.join('.') : ici.hostname;
  const test = variante?.test ?? false;
  const prefixe = PREFIXE[espace];
  const hote = prefixe ? `${prefixe}${test ? '-test' : ''}.${base}` : `${test ? 'test.' : ''}${base}`;
  return `${ici.protocol}//${hote}${ici.port ? `:${ici.port}` : ''}`;
}
