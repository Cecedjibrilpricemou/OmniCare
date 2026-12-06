// Securite S1d (2026-12-06) : le dernier recours, quand le seul super admin a
// perdu a la fois son telephone et ses codes de secours.
//
// A lancer **sur le serveur**, dans le terminal du conteneur de l'API
// (Dokploy), jamais depuis le site :
//
//     node dist/commandes/reinitialiser-code-application.js <adresse e-mail> "<motif>"
//
// En developpement, depuis apps/api :
//
//     npx tsx src/commandes/reinitialiser-code-application.ts <adresse e-mail> "<motif>"
//
// Effet : le code d'application et les codes de secours du compte sont
// retires, toutes ses sessions fermees, une ligne est ecrite au journal
// d'audit et le titulaire est prevenu. A sa connexion suivante, il recoit un
// code par courriel puis refait la mise en place.
//
// Pour tout autre compte, un super admin le fait depuis la page « Comptes » :
// cette commande n'est pas la voie ordinaire.
import { prisma } from '../config/prisma';
import { reinitialiserCodeApplication } from '../services/code-application.service';

export async function executer(args: string[]): Promise<number> {
  const [email, ...reste] = args;
  const motif = reste.join(' ').trim();
  if (!email || motif.length < 10) {
    console.error('Usage : node dist/commandes/reinitialiser-code-application.js <adresse e-mail> "<motif de 10 caracteres au moins>"');
    return 2;
  }
  const compte = await prisma.utilisateur.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true, prenom: true, nom: true, role: true },
  });
  if (!compte) {
    console.error(`Aucun compte avec l'adresse ${email}.`);
    return 1;
  }
  await reinitialiserCodeApplication(compte.id, null, motif);
  console.log(`Code d'application reinitialise pour ${compte.prenom} ${compte.nom} (${compte.role}).`);
  console.log('Toutes ses sessions sont fermees. A sa prochaine connexion, il recevra un code par e-mail puis refera la mise en place.');
  return 0;
}

if (require.main === module) {
  executer(process.argv.slice(2))
    .then((code) => { process.exitCode = code; })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    // Laisse partir le courriel d'alerte avant de couper la base.
    .finally(() => setTimeout(() => { void prisma.$disconnect(); }, 3000));
}
