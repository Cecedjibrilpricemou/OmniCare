// core/guards/espace.guard.ts — un compte ne travaille que dans son espace.
//
// A placer apres `authGuard`, avant `roleGuard`. Sans lui, un compte d'un
// autre espace serait renvoye par `roleGuard` vers sa page d'arrivee, qui
// n'existe pas dans cette application : la route joker le ramenerait ici, et
// ainsi de suite. On le deconnecte plutot, avec un message qui dit pourquoi.
//
// Ce n'est qu'un confort d'ecran : c'est l'API qui refuse un compte hors de
// son espace (V2, etape 6).
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { AuthService } from '../services/auth.service';
import { I18nService } from '../../shared/services/i18n.service';
import { ESPACE_APPLICATION, roleDansLEspace } from '../espace/espace-application';

export const espaceGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (roleDansLEspace(inject(ESPACE_APPLICATION), auth.userRole())) return true;
  const i18n = inject(I18nService);
  // Le message survit a la navigation : la deconnexion ramene a la page de
  // connexion d'elle-meme.
  inject(ToastrService).error(i18n.t('AUTH.LOGIN.ERR_HORS_ESPACE'), i18n.t('COMMON.ERROR_TITLE'), { timeOut: 8000 });
  auth.logout();
  return inject(Router).createUrlTree(['/auth/login']);
};
