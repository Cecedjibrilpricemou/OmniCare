// Parcours T4 : une analyse, de la prescription au resultat lu par la patiente.
//
//   1. l'accueil du centre ouvre la visite de Binta et la confie au medecin ;
//   2. le medecin prescrit une glycemie au laboratoire e2e ;
//   3. le laborantin prend la demande et en accuse reception (la facture du
//      laboratoire nait la) ;
//   4. le laborantin encaisse l'analyse : le laboratoire fait payer avant le
//      prelevement ;
//   5. le laborantin preleve, saisit le resultat et le valide ;
//   6. le medecin libere le resultat a la patiente ;
//   7. Binta voit sa glycemie dans son espace.
//
// Binta est une patiente a part (seed) : sa visite ne gene pas celles d'Awa
// dans les autres parcours. Chaque etape depend de la precedente.
import { expect, test, type Page } from '@playwright/test';
import { E2E, choisirDansListe, login } from './helpers';

test.describe.configure({ mode: 'serial' });

const BINTA = `${E2E.patientLabo.prenom} ${E2E.patientLabo.nom}`;
const MOTIF = 'Soif et fatigue, bilan glycemique e2e';
/** La visite ouverte a l'etape 1, puis la demande d'analyses de l'etape 2. */
let idVisite = '';
let idDemande = '';

async function ouvrirLaDemande(page: Page) {
  await login(page, E2E.laborantin.email);
  await page.goto(`/laboratoire/demandes/${idDemande}`);
  await expect(page.getByText(BINTA).first()).toBeVisible();
}

test('1. Accueil — ouvre la visite de Binta et la confie au medecin', async ({ page }) => {
  await login(page, E2E.accueil.email);
  await page.goto('/hopital/admission');

  await page.locator('#adm-recherche').fill(E2E.patientLabo.prenom);
  const resultat = page.locator('.bb-hop-item', { hasText: BINTA }).first();
  await resultat.getByRole('button', { name: /ouvrir un épisode/i }).click();

  await page.locator('#adm-motif').fill(MOTIF);
  await choisirDansListe(page, 'adm-resp', E2E.medecin.prenom);
  await page.getByRole('button', { name: /ouvrir l.épisode/i }).click();

  await expect(page).toHaveURL(/\/hopital\/episodes\/[\w-]+$/);
  idVisite = page.url().split('/').pop()!;
});

test('2. Medecin — prescrit une glycemie au laboratoire e2e', async ({ page }) => {
  await login(page, E2E.medecin.email);
  await page.goto('/medecin/orientations');
  const carte = page.locator('.bb-orient__card', { hasText: MOTIF }).first();
  await expect(carte).toContainText(BINTA);
  await carte.getByRole('link', { name: /ouvrir le dossier/i }).click();
  await expect(page).toHaveURL(new RegExp(`/medecin/dossier/${idVisite}$`));

  await page.getByRole('button', { name: /prescrire des analyses/i }).click();
  await page.locator('#da-indication').fill('Suspicion de diabete');
  await page.locator('#da-filtre').fill(E2E.examenLabo.libelle);
  await page.locator('.bb-hop-examens__row', { hasText: E2E.examenLabo.libelle }).first().locator('input').check();
  // Le laboratoire declare cet examen a son plateau : la couverture est complete.
  const labo = page.locator('.bb-labo-choix__row', { hasText: E2E.laboratoire }).first();
  await labo.locator('input[type="radio"]').check();
  await page.getByRole('button', { name: /envoyer au laboratoire/i }).click();

  // La demande apparait dans les analyses de la visite, chez ce laboratoire.
  await expect(page.getByText(new RegExp(`laboratoire\\s*:\\s*${E2E.laboratoire}`, 'i')).first()).toBeVisible();
});

test('3. Laborantin — prend la demande et en accuse reception', async ({ page }) => {
  await login(page, E2E.laborantin.email);
  await page.goto('/laboratoire/demandes');
  await page.locator('a.bb-hop-item', { hasText: BINTA }).first().click();
  await expect(page).toHaveURL(/\/laboratoire\/demandes\/[\w-]+$/);
  idDemande = page.url().split('/').pop()!;

  await page.locator('[data-action="prendre"]').click();
  await expect(page.locator('[data-role="laborantin-nom"]')).toContainText(E2E.laborantinNom);

  await page.getByRole('button', { name: /accuser réception/i }).click();
  await expect(page.getByText(/réception enregistrée/i)).toBeVisible();
});

test('4. Laborantin — encaisse l analyse, avant le prelevement', async ({ page }) => {
  await login(page, E2E.laborantin.email);
  await page.goto('/laboratoire/caisse');
  const ouvrir = page.locator('[data-action="ouvrir-caisse"]');
  const ouverte = page.locator('[data-action="fermer-caisse"]');
  await expect(ouvrir.or(ouverte).first()).toBeVisible();
  if (await ouvrir.isVisible()) {
    await page.locator('[data-role="fond"]').fill('0');
    await ouvrir.click();
    await expect(ouverte).toBeVisible();
  }
  const facture = page.locator('.bb-caisse-cl__facture', { hasText: BINTA }).first();
  await expect(facture).toContainText(/20\s?000/);
  await facture.click();
  await expect(page.locator('[data-role="reste"]')).toContainText(/20\s?000/);
  await expect(page.locator('input[data-mode="ESPECES"]')).toBeChecked();
  await page.locator('[data-action="encaisser"]').click();
  await expect(page.locator('[data-role="soldee"]')).toBeVisible();
});

test('5. Laborantin — preleve, saisit le resultat et le valide', async ({ page }) => {
  await ouvrirLaDemande(page);

  await page.getByRole('button', { name: /enregistrer le prélèvement/i }).first().click();
  await page.getByRole('button', { name: /confirmer le prélèvement/i }).click();

  const champ = page.getByLabel(E2E.examenLabo.libelle, { exact: true });
  await expect(champ).toBeVisible();
  await champ.fill('5,2');
  await page.getByRole('button', { name: /enregistrer les résultats/i }).click();

  await page.getByRole('button', { name: /valider les résultats/i }).click();
  await page.getByRole('button', { name: /valider et diffuser/i }).click();
  // La confirmation : une valeur dans les normes, aucun resultat critique.
  await page.locator('mat-dialog-container').getByRole('button', { name: /valider les résultats/i }).click();
  await expect(page.getByText(/résultats validés/i).first()).toBeVisible();
});

test('6. Medecin — libere le resultat a la patiente', async ({ page }) => {
  await login(page, E2E.medecin.email);
  await page.goto('/medecin/resultats');
  const carte = page.locator('article', { hasText: BINTA }).first();
  await expect(carte).toBeVisible();
  await carte.getByRole('button', { name: /libérer au patient/i }).click();
  await carte.locator('textarea').fill('Glycemie normale, pas de diabete.');
  await carte.getByRole('button', { name: /confirmer la libération/i }).click();
  await expect(page.locator('article', { hasText: BINTA })).toHaveCount(0);
});

test('7. Patiente — voit sa glycemie dans son espace', async ({ page }) => {
  await login(page, E2E.patientLabo.telephone);
  await page.goto('/patient/resultats');
  // L'onglet de l'examen, puis la derniere valeur, a la francaise.
  await expect(page.getByRole('tab', { name: new RegExp(E2E.examenLabo.libelle, 'i') })).toBeVisible();
  await expect(page.locator('.courbe__hero-val')).toContainText('5,2');
});
