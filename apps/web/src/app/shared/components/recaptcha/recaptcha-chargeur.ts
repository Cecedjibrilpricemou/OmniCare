// Chargement du script Google reCAPTCHA, une seule fois pour tout le site, et
// seulement quand une case doit s'afficher : les autres pages ne le
// telechargent pas (faible debit).

export interface Grecaptcha {
  render(
    zone: HTMLElement,
    options: {
      sitekey: string;
      callback: (jeton: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
    },
  ): number;
  reset(idWidget?: number): void;
}

const RAPPEL = '__omnicareRecaptchaPret';
let chargement: Promise<Grecaptcha> | null = null;

export function chargerRecaptcha(langue: string): Promise<Grecaptcha> {
  if (chargement) return chargement;
  chargement = new Promise<Grecaptcha>((resolve, reject) => {
    const w = window as unknown as Record<string, unknown> & { grecaptcha?: Grecaptcha };
    w[RAPPEL] = () => (w.grecaptcha ? resolve(w.grecaptcha) : reject(new Error('reCAPTCHA absent')));
    const script = document.createElement('script');
    const hl = encodeURIComponent(langue || 'fr');
    script.src = `https://www.google.com/recaptcha/api.js?onload=${RAPPEL}&render=explicit&hl=${hl}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      chargement = null; // une autre page pourra reessayer
      reject(new Error('reCAPTCHA injoignable'));
    };
    document.head.appendChild(script);
  });
  return chargement;
}

/** Pour les tests : repartir comme si le script n'avait jamais ete demande. */
export function oublierChargementRecaptcha(): void {
  chargement = null;
}
