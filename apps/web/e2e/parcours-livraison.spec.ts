// Parcours T2 : une ordonnance signee jusqu'aux produits livres a domicile.
//
//   1. l'ASC prescrit et cloture ; le medecin valide et signe : l'appel part
//      vers les pharmacies de la commune d'Awa ;
//   2. la pharmacie dit « j'ai tout » et chiffre le panier ;
//   3. Awa choisit la livraison, une heure, et paie par Orange Money (faux
//      Chap Chap : e2e/faux-chapchap.mjs confirme et rappelle l'API) ;
//   4. la pharmacie prepare ; c'est pret, la course s'ouvre ;
//   5. le motard de la commune se dit disponible et propose son prix ;
//   6. Awa choisit ce motard ;
//   7. la pharmacie le remet au motard, par le code ecrit sous son QR (pas de
//      camera en CI) ;
//   8. Awa confirme la reception : la commande est cloturee.
//
// Chaque etape depend de la precedente (mode serial).
import { expect, test, type Page } from '@playwright/test';
import { E2E, choisirOption, cliquer, creerConsultationParTriage, login } from './helpers';

test.describe.configure({ mode: 'serial' });

const AWA = `${E2E.patient.prenom} ${E2E.patient.nom}`;
/** Le code du motard, lu sur son ecran a l'etape 5. */
let codeMotard = '';

/** La carte de la commande d'Awa parmi celles de l'officine. */
const carteOfficine = (page: Page) => page.locator('.bb-cmd__carte--mienne', { hasText: AWA }).first();

/** Recharge la liste jusqu'a voir l'element : le rappel de paiement arrive en differe. */
async function attendreApresActualisation(page: Page, bouton: RegExp, cible: () => ReturnType<Page['locator']>) {
  await expect(async () => {
    await page.getByRole('button', { name: bouton }).first().click();
    await expect(cible()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

test('1. ASC prescrit, le medecin signe : l appel part vers la pharmacie', async ({ page, browser }) => {
  await login(page, E2E.asc.email);
  await creerConsultationParTriage(page);
  await page.getByRole('button', { name: /ordonnances/i }).click();
  await choisirOption(page, 'ordo-medicament', E2E.medicamentDci);
  await page.locator('#ordo-posologie').fill('1 comprimé');
  await page.locator('#ordo-frequence').fill('3 fois par jour');
  await page.locator('#ordo-duree').fill('5');
  await cliquer(page, page.locator('.bb-detail__submit-btn:visible'));
  await expect(page.getByText(/ordonnance ajoutée/i)).toBeVisible();
  await cliquer(page, page.getByRole('button', { name: /clôturer la consultation/i }));
  await page.locator('.bb-logout-modal__btn:not(.bb-logout-modal__btn--cancel)').click();
  await expect(page.getByText(/clôturée avec succès/i)).toBeVisible();

  const contexte = await browser.newContext({ locale: 'fr-FR' });
  const medecin = await contexte.newPage();
  await login(medecin, E2E.medecin.email);
  await medecin.goto('/medecin/consultations');
  // La liste est triee par date decroissante : la premiere est la notre.
  await medecin.locator('.bb-med-cons__item', { hasText: AWA }).first().click();
  const ordonnance = medecin.locator('.bb-med-cons__ordo', { hasText: E2E.medicament }).first();
  await ordonnance.locator('input[type="checkbox"]').check();
  await medecin.getByRole('button', { name: /valider la consultation/i }).click();
  await expect(medecin.getByText(/consultation validée/i)).toBeVisible();
  await contexte.close();
});

test('2. Pharmacie — j ai tout, puis chiffre le panier', async ({ page }) => {
  await login(page, E2E.pharmacien.email);
  await page.goto('/pharmacien/commandes');

  const appel = page.locator('.bb-cmd__carte--appel', { hasText: AWA }).first();
  await expect(appel).toBeVisible();
  await expect(appel).toContainText(E2E.medicament);
  await appel.getByRole('button', { name: /j.ai tout/i }).click();

  const carte = carteOfficine(page);
  await carte.getByRole('button', { name: /chiffrer le panier/i }).click();
  // 1 000 GNF de prix catalogue + 2 500 de marge de l'officine (seed).
  await expect(carte.locator('.bb-cmd__total')).toContainText(/3\s?500/);
});

test('3. Awa choisit la livraison et paie par Orange Money', async ({ page }) => {
  await login(page, E2E.patient.telephone);
  await page.goto('/patient/commandes');
  const carte = page.locator('.bb-cmd__carte--mienne').first();
  await expect(carte).toContainText(E2E.medicament);

  // Le jour et l'heure de passage : la premiere heure proposee.
  await carte.locator('[data-mode="LIVRAISON"]').click();
  const choix = carte.locator('[data-role="choix-heure"]');
  const heures = choix.locator('select[data-role="heure"] option:not([disabled])');
  if ((await heures.count()) === 0) {
    // Trop tard pour aujourd'hui : le lendemain.
    await choix.locator('select[data-role="jour"]').selectOption({ index: 1 });
  }
  await choix.locator('select[data-role="heure"]').selectOption({ index: 1 });
  await choix.locator('[data-action="confirmer-heure"]').click();
  await expect(carte.locator('[data-role="heure-prevue"]')).toBeVisible();

  await carte.getByRole('button', { name: /^\s*payer\s*$/i }).click();
  const modale = page.getByRole('dialog');
  await expect(modale.locator('#cmd-mode')).toHaveValue('ORANGE_MONEY');
  await expect(modale.locator('#cmd-numero')).toHaveValue(E2E.patient.telephone);
  const paiement = page.waitForResponse((r) => /\/commandes\/[\w-]+\/payer$/.test(r.url()) && r.request().method() === 'POST');
  await modale.getByRole('button', { name: /continuer/i }).click();
  expect((await paiement).status()).toBe(200);
});

test('4. Pharmacie — le paiement arrive, elle prepare : la course s ouvre', async ({ page }) => {
  await login(page, E2E.pharmacien.email);
  await page.goto('/pharmacien/commandes');

  // Le rappel du faux Chap Chap fait passer la commande a « payee ».
  await attendreApresActualisation(page, /actualiser/i, () =>
    carteOfficine(page).getByRole('button', { name: /commencer la préparation/i }));
  await carteOfficine(page).getByRole('button', { name: /commencer la préparation/i }).click();
  await carteOfficine(page).getByRole('button', { name: /c.est prêt/i }).click();
  await expect(carteOfficine(page).getByRole('button', { name: /remettre au livreur/i })).toBeVisible();
});

test('5. Motard — se dit disponible et propose son prix', async ({ page }) => {
  await login(page, E2E.livreur.email);
  await page.goto('/livreur/courses');

  await page.getByRole('button', { name: /je suis disponible/i }).click();
  const course = page.locator('.bb-course__card', { hasText: E2E.pharmacie }).first();
  await expect(course).toBeVisible();
  const champs = course.locator('input[type="number"]');
  await champs.nth(0).fill('15000');
  await champs.nth(1).fill('30');
  await course.getByRole('button', { name: /envoyer mon offre/i }).click();
  await expect(course.locator('.bb-course__success')).toBeVisible();

  // Son code, ecrit sous son QR : la pharmacie le tapera a l'etape 7.
  await page.goto('/livreur/mes-courses');
  const code = page.locator('.bb-livreur__qr-card code');
  await expect(code).toBeVisible();
  codeMotard = (await code.innerText()).trim();
  expect(codeMotard.length).toBeGreaterThan(8);
});

test('6. Awa choisit le motard', async ({ page }) => {
  await login(page, E2E.patient.telephone);
  await page.goto('/patient/commandes');
  const offre = page.locator('.bb-cmd__offre', { hasText: /15\s?000/ }).first();
  await expect(offre).toBeVisible();
  await offre.getByRole('button', { name: /choisir ce livreur/i }).click();
  await expect(page.getByText(/votre livreur est choisi/i).first()).toBeVisible();
});

test('7. Pharmacie — remet le colis au motard, par son code', async ({ page }) => {
  expect(codeMotard, 'le code du motard vient de l etape 5').not.toBe('');
  await login(page, E2E.pharmacien.email);
  await page.goto('/pharmacien/commandes');

  const carte = carteOfficine(page);
  await expect(carte.locator('.bb-cmd__livreur')).toContainText(`${E2E.livreur.prenom} ${E2E.livreur.nom}`);

  // Sans camera, le scanner se ferme sur « saisir le code a la main ».
  await carte.getByRole('button', { name: /remettre au livreur/i }).click();
  await page.getByRole('dialog', { name: /scanner un qr code/i }).getByRole('button', { name: /saisir le code/i }).click();
  const saisie = carte.locator('[data-role="code-livreur"]');
  await saisie.locator('input').fill(codeMotard);
  await saisie.getByRole('button', { name: /valider la remise/i }).click();
  await expect(page.getByText(/remise enregistrée/i).first()).toBeVisible();
  await expect(carteOfficine(page)).toContainText(/remise au livreur/i);
});

test('8. Awa confirme la reception : la commande est cloturee', async ({ page }) => {
  await login(page, E2E.patient.telephone);
  await page.goto('/patient/commandes');
  await page.getByRole('button', { name: /j.ai reçu mes produits/i }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /confirmer la réception/i }).click();
  await expect(page.getByRole('button', { name: /j.ai reçu mes produits/i })).toHaveCount(0);
});
