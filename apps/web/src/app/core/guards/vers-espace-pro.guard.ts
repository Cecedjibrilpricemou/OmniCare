// core/guards/vers-espace-pro.guard.ts — les anciennes adresses des professionnels.
//
// Apres la bascule, un professionnel qui ouvre `omnicare.pariso.tech/medecin`
// (un favori, un lien recu par courriel) arrive sur la meme page de l'espace
// professionnel (decision du 2026-11-22, a garder six mois environ).
//
// Les anciennes adresses de l'administration ne renvoient nulle part : le site
// public ne devoile pas l'adresse du back-office.
import { inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import type { CanActivateFn } from '@angular/router';
import { adresseDeLEspace } from '../espace/adresses-espaces';

export const versEspaceProGuard: CanActivateFn = (_route, state) => {
  const lieu = inject(DOCUMENT).location;
  lieu.assign(adresseDeLEspace('pro', lieu) + state.url);
  return false;
};
