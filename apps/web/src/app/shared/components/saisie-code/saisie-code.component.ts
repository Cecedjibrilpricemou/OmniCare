// shared/components/saisie-code/saisie-code.component.ts
// Six cases pour un code a 6 chiffres : la meme saisie que l'etape OTP de la
// connexion (une case par chiffre, collage du code entier, retour arriere qui
// recule, fleches). Elle sert au mot de passe oublie (2026-11-23).
//
// Le composant ne verifie rien : il emet `complet` quand les six chiffres sont
// la ; la page appelle l'API, puis `vider()` si le code est refuse.
import { Component, ElementRef, input, output, viewChildren } from '@angular/core';
import { TranslatePipe } from '../../pipes/translate.pipe';

const LONGUEUR = 6;

@Component({
  selector: 'app-saisie-code',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    <div class="saisie-code" role="group" [attr.aria-labelledby]="libelle()" [class.saisie-code--inactive]="desactive()">
      @for (chiffre of chiffres; track $index) {
        <input
          #case
          type="text"
          inputmode="numeric"
          maxlength="1"
          [attr.autocomplete]="$index === 0 ? 'one-time-code' : 'off'"
          class="saisie-code__case"
          [class.saisie-code__case--remplie]="chiffre"
          [value]="chiffre"
          [disabled]="desactive()"
          (input)="saisir($index, $event)"
          (keydown)="touche($index, $event)"
          (paste)="coller($event)"
          [attr.aria-label]="'AUTH.LOGIN.OTP_DIGIT_ARIA' | translate: { n: $index + 1, total: chiffres.length }"
        />
      }
    </div>
  `,
  styleUrl: './saisie-code.component.scss',
})
export class SaisieCodeComponent {
  /** L'id de l'etiquette du groupe (accessibilite). */
  readonly libelle = input<string | null>(null);
  readonly desactive = input(false);
  /** Les six chiffres sont saisis. */
  readonly complet = output<string>();
  /** A chaque changement : le code partiel. */
  readonly change = output<string>();

  chiffres: string[] = Array(LONGUEUR).fill('');
  private readonly cases = viewChildren<ElementRef<HTMLInputElement>>('case');

  get code(): string { return this.chiffres.join(''); }

  /** Efface tout et remet le curseur dans la premiere case. */
  vider(): void {
    this.chiffres = Array(LONGUEUR).fill('');
    this.cases().forEach((c) => (c.nativeElement.value = ''));
    this.change.emit('');
    this.focaliser(0);
  }

  focaliser(index: number): void {
    // Apres le rendu : la case peut sortir de l'etat desactive.
    setTimeout(() => this.cases()[index]?.nativeElement.focus());
  }

  saisir(index: number, evenement: Event): void {
    const champ = evenement.target as HTMLInputElement;
    const valeur = champ.value.replace(/\D/g, '');
    // Un code entier tape ou colle dans une case (clavier de telephone,
    // suggestion du systeme) : on le repartit.
    if (valeur.length > 1) {
      this.repartir(valeur, index);
      return;
    }
    champ.value = valeur;
    this.chiffres[index] = valeur;
    this.signaler();
    if (valeur && index < LONGUEUR - 1) this.cases()[index + 1].nativeElement.focus();
  }

  touche(index: number, evenement: KeyboardEvent): void {
    const cases = this.cases();
    if (evenement.key === 'Backspace' && !this.chiffres[index] && index > 0) {
      evenement.preventDefault();
      this.chiffres[index - 1] = '';
      cases[index - 1].nativeElement.value = '';
      cases[index - 1].nativeElement.focus();
      this.signaler();
    } else if (evenement.key === 'ArrowLeft' && index > 0) {
      cases[index - 1].nativeElement.focus();
    } else if (evenement.key === 'ArrowRight' && index < LONGUEUR - 1) {
      cases[index + 1].nativeElement.focus();
    }
  }

  coller(evenement: ClipboardEvent): void {
    evenement.preventDefault();
    const chiffres = (evenement.clipboardData?.getData('text') ?? '').replace(/\D/g, '');
    if (chiffres) this.repartir(chiffres, 0);
  }

  private repartir(chiffres: string, depuis: number): void {
    const cases = this.cases();
    for (let i = 0; i < chiffres.length && depuis + i < LONGUEUR; i++) {
      this.chiffres[depuis + i] = chiffres[i];
      cases[depuis + i].nativeElement.value = chiffres[i];
    }
    this.signaler();
    cases[Math.min(depuis + chiffres.length, LONGUEUR - 1)].nativeElement.focus();
  }

  private signaler(): void {
    const code = this.code;
    this.change.emit(code);
    if (code.length === LONGUEUR) this.complet.emit(code);
  }
}
