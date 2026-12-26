// Parcours T1 : une personne decouvre la plateforme et obtient un rendez-vous.
//
//   1. elle cree son compte patient, puis se connecte ;
//   2. elle demande un rendez-vous au cabinet du centre de sante ;
//   3. l'accueil du centre oriente la demande vers le medecin ;
//   4. le medecin l'accepte en fixant l'heure ;
//   5. la patiente voit sa demande acceptee.
//
// Le compte est neuf a chaque execution (numero tire de l'heure) : le test se
// rejoue sur une base deja peuplee sans heurter l'unicite du telephone.
import { expect, test } from '@playwright/test';
import { E2E, choisirDansListe, choisirOption, desactiverTransitions, login } from './helpers';

test.describe.configure({ mode: 'serial' });

const suffixe = String(Date.now()).slice(-7);
const nouvelle = {
  prenom: 'Mariama',
  nom: `Kaba${suffixe}`,
  telephone: `62${suffixe}`,
  dateNaissance: '1994-05-12',
  prefecture: 'Kindia',
};
const motif = `Toux et fievre depuis trois jours (${suffixe})`;

test('1. Nouvelle patiente — cree son compte et se connecte', async ({ page }) => {
  await page.goto('/auth/register');
  await desactiverTransitions(page);

  await page.locator('#nom').fill(nouvelle.nom);
  await page.locator('#prenom').fill(nouvelle.prenom);
  await page.locator('#dateNaissance').fill(nouvelle.dateNaissance);
  await choisirOption(page, 'sexe', 'Féminin');
  await page.locator('#prefecture').fill(nouvelle.prefecture);
  await page.locator('#telephone').fill(nouvelle.telephone);
  await page.locator('#motDePasse').fill(E2E.motDePasse);
  await page.locator('#confirmMotDePasse').fill(E2E.motDePasse);
  await page.getByRole('button', { name: /créer mon compte/i }).click();

  await expect(page.getByText(/compte créé avec succès/i)).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/login/, { timeout: 10_000 });

  await login(page, nouvelle.telephone);
  await expect(page).toHaveURL(/\/patient\/dashboard/);
});

test('2. Patiente — demande un rendez-vous au cabinet du centre', async ({ page }) => {
  await login(page, nouvelle.telephone);
  await page.goto('/patient/rendez-vous');

  await page.getByRole('button', { name: /demander un rendez-vous/i }).click();
  await choisirDansListe(page, 'rdv-structure', E2E.centre);
  await page.locator('#rdv-motif').fill(motif);
  await page.getByRole('button', { name: /envoyer la demande/i }).click();

  // La demande en cours s'affiche en tete, en attente.
  const enCours = page.locator('.bb-rdvp__carte--attente');
  await expect(enCours.locator('[data-statut="EN_ATTENTE"]')).toBeVisible();
});

test("3. Accueil — oriente la demande vers le medecin", async ({ page }) => {
  await login(page, E2E.accueil.email);
  await page.goto('/hopital/demandes');

  const carte = page.locator('.bb-hdem__card', { hasText: motif });
  await expect(carte).toBeVisible();
  const idListe = await carte.locator('input[id^="hdem-medecin-"]').getAttribute('id');
  await choisirDansListe(page, idListe!, E2E.medecin.prenom);
  await carte.getByRole('button', { name: /orienter/i }).click();

  // Orientee, elle quitte la file de l'accueil.
  await expect(carte).toBeHidden();
});

test("4. Medecin — accepte la demande en fixant l'heure", async ({ page }) => {
  await login(page, E2E.medecin.email);
  await page.goto('/medecin/demandes');

  const carte = page.locator('.bb-dem__card', { hasText: motif });
  await expect(carte).toBeVisible();
  await expect(carte).toContainText(`${nouvelle.prenom} ${nouvelle.nom}`);

  await carte.getByRole('button', { name: /^accepter$/i }).click();
  const demain = new Date(Date.now() + 24 * 3_600_000);
  const quand = `${demain.toISOString().slice(0, 10)}T10:00`;
  await carte.locator('input[type="datetime-local"]').fill(quand);
  await carte.getByRole('button', { name: /confirmer/i }).click();

  await expect(carte).toBeHidden();
});

test('5. Patiente — voit sa demande acceptee', async ({ page }) => {
  await login(page, nouvelle.telephone);
  await page.goto('/patient/rendez-vous');

  const carte = page.locator('.bb-rdvp__carte', { hasText: motif });
  await expect(carte.locator('[data-statut="ACCEPTEE"]')).toBeVisible();
});
