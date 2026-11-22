// core/espace/espace-application.ts — l'espace que sert cette application.
//
// V2 (docs/V2-TROIS-ESPACES.md) : le front-office, l'espace professionnel et
// le back-office sont trois applications construites sur le meme code. Chacune
// fournit son espace ; la V1, qui sert tout le monde jusqu'a la bascule, n'en
// fournit aucun et garde son comportement d'avant.
import { InjectionToken } from '@angular/core';
import { ESPACE_DU_ROLE, type EspacePlateforme, type Role } from '@baobaoheath/shared-types';

/** `v1` : l'application unique d'avant la V2, ouverte a tous les roles. */
export type EspaceApplication = EspacePlateforme | 'v1';

export const ESPACE_APPLICATION = new InjectionToken<EspaceApplication>('ESPACE_APPLICATION', {
  providedIn: 'root',
  factory: () => 'v1',
});

/** Un compte de ce role peut-il travailler dans cette application ? */
export function roleDansLEspace(espace: EspaceApplication, role: string | null | undefined): boolean {
  if (!role) return false;
  if (espace === 'v1') return true;
  return ESPACE_DU_ROLE[role as Role] === espace;
}

/** L'inscription d'un patient n'existe que la ou les patients se connectent. */
export function inscriptionOuverte(espace: EspaceApplication): boolean {
  return espace === 'v1' || espace === 'front';
}
