// shared/components/suggestions-recherche — les propositions pendant la frappe (2026-12-26).
//
// La liste deroulante d'un champ de recherche public : des la deuxieme
// lettre, les produits et structures qui correspondent. Apres une faute de
// frappe, elle dit que le nom n'existe pas et propose les plus proches.
//
// Le champ reste celui de la page, avec son style : ce composant n'affiche que
// la liste. La page relie son champ ainsi (motif « combobox » de l'ARIA) :
//
//   <input role="combobox" aria-autocomplete="list"
//          [attr.aria-expanded]="sugg.ouvert()" [attr.aria-controls]="'id-liste'"
//          [attr.aria-activedescendant]="sugg.actifId()"
//          (focus)="sugg.surFocus()" (blur)="sugg.surBlur()" (keydown)="sugg.clavier($event)" />
//   <app-suggestions-recherche #sugg idListe="id-liste" [texte]="q()" (choisi)="..." />
//
// Le parent du champ et de la liste doit etre en `position: relative`.
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import type { PorteeSuggestions, SuggestionRechercheView, SuggestionsRechercheView } from '@baobaoheath/shared-types';
import { RechercheService } from '../../../core/services/recherche.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';
import { PlateformeService } from '../../services/plateforme.service';

/** Le temps de laisser finir un mot : une demande par pause, pas par lettre. */
export const ATTENTE_FRAPPE_MS = 250;

const ICONES_STRUCTURE: Record<string, string> = {
  POSTE: 'pi-home',
  CENTRE: 'pi-building',
  HOPITAL_PREF: 'pi-building-columns',
  HOPITAL_REG: 'pi-building-columns',
  CHU: 'pi-building-columns',
  CLINIQUE: 'pi-heart',
  PHARMACIE: 'pi-shopping-bag',
  LABORATOIRE: 'pi-filter',
};

@Component({
  selector: 'app-suggestions-recherche',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './suggestions-recherche.component.html',
  styleUrl: './suggestions-recherche.component.scss',
})
export class SuggestionsRechercheComponent {
  private readonly service = inject(RechercheService);
  private readonly i18n = inject(I18nService);
  readonly plateforme = inject(PlateformeService);

  /** Ce qui est tape dans le champ. */
  readonly texte = input('');
  readonly portee = input<PorteeSuggestions>('tout');
  /** L'identifiant de la liste, que le champ cite dans `aria-controls`. */
  readonly idListe = input.required<string>();
  readonly choisi = output<SuggestionRechercheView>();

  readonly resultat = signal<SuggestionsRechercheView | null>(null);
  readonly actif = signal(-1);
  private readonly focus = signal(false);
  /** Fermee par Echap ou par un choix, jusqu'a la prochaine lettre tapee. */
  private readonly ecartee = signal(false);
  private dernierChoix: string | null = null;

  readonly saisie = computed(() => this.texte().trim());
  readonly ouvert = computed(
    () => this.focus() && !this.ecartee() && this.saisie().length >= 2 && this.resultat() !== null
      && (this.resultat()!.suggestions.length > 0 || !this.resultat()!.trouve),
  );
  readonly actifId = computed(() => (this.ouvert() && this.actif() >= 0 ? `${this.idListe()}-${this.actif()}` : null));

  constructor() {
    toObservable(this.saisie)
      .pipe(
        debounceTime(ATTENTE_FRAPPE_MS),
        distinctUntilChanged(),
        switchMap((q) =>
          q.length < 2
            ? of(null)
            // Une panne de la recherche ne doit pas gener la saisie : sans
            // reponse, la liste ne s'ouvre simplement pas.
            : this.service.suggestions(q, this.portee()).pipe(map((r) => r.data ?? null), catchError(() => of(null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((r) => {
        this.resultat.set(r);
        this.actif.set(-1);
      });

    // Une nouvelle lettre rouvre la liste, sauf quand le texte est celui
    // qu'on vient de choisir : le champ le recoit, la liste reste fermee.
    effect(() => {
      const q = this.texte();
      untracked(() => {
        if (q !== this.dernierChoix) this.ecartee.set(false);
      });
    });
  }

  surFocus(): void {
    this.focus.set(true);
  }

  /** Un clic sur une proposition n'ote pas le focus (voir mousedown) : on peut fermer tout de suite. */
  surBlur(): void {
    this.focus.set(false);
    this.actif.set(-1);
  }

  /**
   * Fleches pour parcourir, Entree pour choisir, Echap pour fermer. Entree
   * sans proposition en surbrillance laisse le formulaire faire sa recherche.
   */
  clavier(e: KeyboardEvent): void {
    if (!this.ouvert()) {
      if (e.key === 'ArrowDown' && this.saisie().length >= 2) this.ecartee.set(false);
      return;
    }
    const n = this.resultat()?.suggestions.length ?? 0;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (n) this.actif.set((this.actif() + 1) % n);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (n) this.actif.set(this.actif() <= 0 ? n - 1 : this.actif() - 1);
        break;
      case 'Enter': {
        const s = this.actif() >= 0 ? this.resultat()?.suggestions[this.actif()] : undefined;
        if (s) {
          e.preventDefault();
          this.choisir(s);
        }
        break;
      }
      case 'Escape':
        e.preventDefault();
        this.ecartee.set(true);
        break;
    }
  }

  choisir(s: SuggestionRechercheView): void {
    this.dernierChoix = s.libelle;
    this.ecartee.set(true);
    this.actif.set(-1);
    this.choisi.emit(s);
  }

  icone(s: SuggestionRechercheView): string {
    return s.type === 'PRODUIT' ? 'pi-box' : (ICONES_STRUCTURE[s.typeStructure ?? ''] ?? 'pi-building');
  }

  /** « Clinique · Conakry », « Produit · Paracetamol ». */
  detail(s: SuggestionRechercheView): string {
    const sorte = s.type === 'PRODUIT'
      ? this.i18n.t('PUBLIC.SUGG.PRODUIT')
      : this.i18n.t(`LANDING.STRUCT_TYPE_${s.typeStructure ?? ''}`);
    return [sorte, s.detail].filter(Boolean).join(' \u00b7 ');
  }
}
