// shared/components/code-application/codes-secours.component.ts
//
// Securite S1d : les codes de secours, montres une seule fois. La personne
// les copie ou les telecharge, puis les range en lieu sur ; le serveur n'en
// garde que l'empreinte et ne pourra plus les montrer.
import { Component, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';

@Component({
  selector: 'app-codes-secours',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './codes-secours.component.html',
  styleUrl: './code-application.scss',
})
export class CodesSecoursComponent {
  private i18n = inject(I18nService);

  codes = input.required<string[]>();
  copie = signal(false);

  copier() {
    void navigator.clipboard?.writeText(this.codes().join('\n')).then(() => {
      this.copie.set(true);
      setTimeout(() => this.copie.set(false), 2500);
    });
  }

  telecharger() {
    const texte = [
      this.i18n.t('CODE_APP.FICHIER_TITRE'),
      this.i18n.t('CODE_APP.FICHIER_AIDE'),
      '',
      ...this.codes(),
      '',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([texte], { type: 'text/plain;charset=utf-8' }));
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = 'codes-de-secours.txt';
    lien.click();
    URL.revokeObjectURL(url);
  }
}
