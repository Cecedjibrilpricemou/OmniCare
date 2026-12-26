// Parcours T3 : une visite au centre, de l'accueil a la sortie d'hospitalisation.
//
//   1. l'accueil ouvre la visite d'Awa, la confie au medecin et facture le
//      ticket de consultation ;
//   2. l'accueil encaisse le ticket, en especes ;
//   3. le medecin ouvre la consultation, prescrit, valide et signe ;
//   4. le medecin decide l'hospitalisation ;
//   5. l'accueil installe Awa dans un lit (la premiere nuit entre sur la facture) ;
//   6. le medecin decide la sortie ;
//   7. l'accueil encaisse la nuit, puis valide la sortie.
//
// Chaque etape depend de la precedente (mode serial). Le fichier passe apres
// parcours-livraison (ordre alphabetique) : l'ordonnance signee ici appelle
// aussi la pharmacie de la commune, sans gener la commande de T2, deja close.
import { expect, test, type Page } from '@playwright/test';
import { E2E, choisirDansListe, choisirOption, cliquer, login } from './helpers';

test.describe.configure({ mode: 'serial' });

const AWA = `${E2E.patient.prenom} ${E2E.patient.nom}`;
const MOTIF = 'Douleurs abdominales, visite clinique e2e';
/** La visite ouverte a l'etape 1. */
let idVisite = '';

/** Ouvre la caisse si elle est fermee, puis encaisse en especes ce qui reste sur la facture d'Awa. */
async function encaisserFactureDAwa(page: Page, montant: RegExp) {
  await page.goto('/hopital/caisse');
  const ouvrir = page.locator('[data-action="ouvrir-caisse"]');
  const ouverte = page.locator('[data-action="fermer-caisse"]');
  await expect(ouvrir.or(ouverte).first()).toBeVisible();
  if (await ouvrir.isVisible()) {
    await page.locator('[data-role="fond"]').fill('0');
    await ouvrir.click();
    await expect(ouverte).toBeVisible();
  }
  const facture = page.locator('.bb-caisse-cl__facture', { hasText: AWA }).first();
  await expect(facture).toContainText(montant);
  await facture.click();
  await expect(page.locator('[data-role="reste"]')).toContainText(montant);
  await expect(page.locator('input[data-mode="ESPECES"]')).toBeChecked();
  await page.locator('[data-action="encaisser"]').click();
  await expect(page.locator('[data-role="soldee"]')).toBeVisible();
}

test('1. Accueil — ouvre la visite, la confie au medecin, facture la consultation', async ({ page }) => {
  await login(page, E2E.accueil.email);
  await page.goto('/hopital/admission');

  await page.locator('#adm-recherche').fill(E2E.patient.prenom);
  const resultat = page.locator('.bb-hop-item', { hasText: AWA }).first();
  await resultat.getByRole('button', { name: /ouvrir un épisode/i }).click();

  await page.locator('#adm-motif').fill(MOTIF);
  await choisirDansListe(page, 'adm-resp', E2E.medecin.prenom);
  // Le ticket de consultation du centre (seed : 50 000 GNF).
  await page.locator('[data-role="acte-consultation"]').selectOption({ index: 1 });
  await page.getByRole('button', { name: /ouvrir l.épisode/i }).click();

  await expect(page).toHaveURL(/\/hopital\/episodes\/[\w-]+$/);
  idVisite = page.url().split('/').pop()!;
  await expect(page.getByText(MOTIF).first()).toBeVisible();
});

test('2. Accueil — encaisse le ticket de consultation', async ({ page }) => {
  await login(page, E2E.accueil.email);
  await encaisserFactureDAwa(page, /50\s?000/);
});

test('3. Medecin — consulte, prescrit, valide et signe', async ({ page }) => {
  await login(page, E2E.medecin.email);
  await page.goto('/medecin/orientations');
  const carte = page.locator('.bb-orient__card', { hasText: MOTIF }).first();
  await expect(carte).toContainText(AWA);
  await carte.getByRole('link', { name: /ouvrir le dossier/i }).click();
  await expect(page).toHaveURL(new RegExp(`/medecin/dossier/${idVisite}$`));

  await page.getByRole('button', { name: /ouvrir la consultation/i }).click();
  await expect(page).toHaveURL(/\/medecin\/consultations\/[\w-]+$/);

  await page.getByRole('button', { name: /ordonnances/i }).click();
  await choisirOption(page, 'ordo-medicament', E2E.medicamentDci);
  await page.locator('#ordo-posologie').fill('1 comprimé');
  await page.locator('#ordo-frequence').fill('3 fois par jour');
  await page.locator('#ordo-duree').fill('3');
  await cliquer(page, page.locator('.bb-detail__submit-btn:visible'));
  await expect(page.getByText(/ordonnance ajoutée/i)).toBeVisible();

  await cliquer(page, page.getByRole('button', { name: /valider et signer/i }));
  await page.locator('.bb-logout-modal__btn:not(.bb-logout-modal__btn--cancel)').click();
  await expect(page.getByText(/validée et signée/i)).toBeVisible();
});

test('4. Medecin — decide l hospitalisation', async ({ page }) => {
  await login(page, E2E.medecin.email);
  await page.goto(`/medecin/dossier/${idVisite}`);

  await page.locator('[data-action="hospitaliser"]').click();
  await page.locator('[data-role="consigne"]').fill('Surveillance de la douleur');
  await page.locator('[data-action="confirmer"]').click();
  await expect(page.locator('app-hospitalisation-visite [data-role="etat"]')).toContainText(/en attente d.un lit/i);
});

test('5. Accueil — installe Awa dans un lit', async ({ page }) => {
  await login(page, E2E.accueil.email);
  await page.goto('/hopital/hospitalisations');

  const sejour = page.locator('.bb-hos__sejour', { hasText: AWA }).first();
  await sejour.locator('[data-action="installer"]').click();
  const choix = page.locator('[data-role="choix-lit"]');
  await choix.locator('select[data-role="lit"]').selectOption({ index: 1 });
  await choix.locator('[data-action="valider-lit"]').click();
  await expect(page.getByText(/patient installé/i).first()).toBeVisible();
});

test('6. Medecin — decide la sortie', async ({ page }) => {
  await login(page, E2E.medecin.email);
  await page.goto(`/medecin/dossier/${idVisite}`);

  const hospi = page.locator('app-hospitalisation-visite');
  await hospi.locator('[data-action="ouvrir-sortie"]').click();
  await hospi.locator('[data-action="sortie"]').click();
  await expect(hospi.locator('[data-role="etat"]')).toContainText(/sortie décidée/i);
});

test('7. Accueil — encaisse la nuit, puis valide la sortie', async ({ page }) => {
  await login(page, E2E.accueil.email);
  // La premiere nuit (seed : 30 000 GNF) est entree a l'installation.
  await encaisserFactureDAwa(page, /30\s?000/);

  await page.goto('/hopital/hospitalisations');
  const aValider = page.locator('.bb-hos__sejour', { hasText: AWA }).filter({ has: page.locator('[data-action="ouvrir-validation"]') }).first();
  await expect(aValider.locator('[data-role="solde"]')).toBeVisible();
  // Par son numero : le bouton qui servait de filtre disparait a l'ouverture.
  const numero = await aValider.getAttribute('data-sejour');
  const sortie = page.locator(`.bb-hos__sejour[data-sejour="${numero}"]`);
  await sortie.locator('[data-action="ouvrir-validation"]').click();
  await sortie.locator('[data-action="valider-sortie"]').click();
  await expect(page.getByText(/sortie validée/i).first()).toBeVisible();
});
