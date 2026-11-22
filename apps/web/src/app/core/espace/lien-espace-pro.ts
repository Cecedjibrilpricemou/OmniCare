// core/espace/lien-espace-pro.ts — le chemin des professionnels, depuis le site public.
//
// Au front-office, un medecin ou un pharmacien doit trouver sa page de
// connexion sans connaitre son adresse : la page « Professionnels » et le pied
// de page y menent. Dans la V1, ou tout le monde se connecte au meme endroit,
// rien ne change : `null`, et les liens restent ceux d'avant.
import { inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { ESPACE_APPLICATION } from './espace-application';
import { adresseDeLEspace } from './adresses-espaces';

/** La page de connexion de l'espace pro, ou `null` hors du front-office. A appeler dans un contexte d'injection. */
export function lienConnexionPro(): string | null {
  if (inject(ESPACE_APPLICATION) !== 'front') return null;
  return `${adresseDeLEspace('pro', inject(DOCUMENT).location)}/auth/login`;
}
