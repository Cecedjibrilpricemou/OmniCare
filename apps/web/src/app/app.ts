// app.ts — BaoBaoHealth v2
// Injecte ThemeService au démarrage pour appliquer le thème stocké
import { Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ThemeService } from './shared/services/theme.service';
import { PaletteStructureService } from './shared/services/palette-structure.service';
import { SocketService } from './core/services/socket.service';
import { BoutonRetourService } from './core/services/bouton-retour.service';
import { AuthService } from './core/services/auth.service';
import { AssistantComponent } from './shared/components/assistant/assistant.component';
import { AppelComponent } from './shared/components/appel/appel.component';
import { ROLES_MESSAGERIE } from './shared/services/messagerie.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, AssistantComponent, AppelComponent],
  // L'assistant IA, pour tout compte connecte. Il disparait a la
  // deconnexion, et sa conversation avec lui : sur un poste partage, la
  // personne suivante ne la retrouve pas.
  // Lot M7 : la fenetre d'appel, pour le personnel qui a la messagerie : un
  // appel sonne sur n'importe quelle page, et continue d'une page a l'autre.
  // Lot T4 : et pour le patient, que son medecin appelle en seance en ligne.
  template: '<router-outlet />@if (auth.isAuthenticated()) { <app-assistant /> @if (appels()) { <app-appel /> } }',
  styles: []
})
export class AppComponent {
  // Injection suffit : ThemeService et SocketService appliquent leurs effets
  // via effect() dans leur propre constructeur.
  readonly theme = inject(ThemeService);
  // Les couleurs de la structure du compte connecte, des le demarrage.
  readonly palette = inject(PaletteStructureService);
  readonly socket = inject(SocketService);
  readonly boutonRetour = inject(BoutonRetourService);
  readonly auth = inject(AuthService);
  // Lot T4 : le patient aussi, pour l'appel de sa seance en ligne. Seul son
  // medecin peut l'appeler ; la messagerie lui reste fermee.
  readonly appels = computed(() => {
    const role = this.auth.currentUser()?.role ?? '';
    return role === 'PATIENT' || (ROLES_MESSAGERIE as readonly string[]).includes(role);
  });

  constructor() {
    this.boutonRetour.demarrer();
  }
}
