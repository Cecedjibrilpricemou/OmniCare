// Les paiements en mode demo (2026-12-30) : leur reference commence par
// `DEMO-`. Les recus s'en servent pour dire qu'aucun argent n'a bouge.
export const PREFIXE_REFERENCE_DEMO = 'DEMO-';

export function estReferenceDemo(reference: string | null | undefined): boolean {
  return !!reference && reference.startsWith(PREFIXE_REFERENCE_DEMO);
}
