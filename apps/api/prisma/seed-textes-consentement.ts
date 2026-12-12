// Les textes de consentement, version 1, en francais (EF-02-01).
//
//     npx tsx prisma/seed-textes-consentement.ts
//
// **Sans texte publie, rien n'est consentable** : le service refuse
// d'enregistrer un accord pour une portee qui n'en a pas, parce qu'on ne
// consent pas a un texte qui n'existe pas.
//
// ## Comment ces textes sont ecrits
//
// Ils s'adressent a quelqu'un dans une file d'attente, qui n'a pas le temps
// et qui n'est pas juriste. Chacun dit **trois choses** : ce qui est partage,
// avec qui, et ce qui se passe si l'on refuse. Cette derniere phrase est la
// plus importante : un consentement n'est libre que si refuser reste possible
// sans consequence sur les soins.
//
// Ils ne sont pas valides par un juriste. C'est une base de travail, et la
// version 2 viendra de cette relecture — c'est precisement a cela que sert le
// versionnage.
//
// ## Les traductions
//
// Seul le francais existe, et l'anglais pour la teleconsultation (lot T1).
// En Guinee, beaucoup de patients lisent le pular ou le malinke : un texte en francais qui leur est montre n'est pas un
// consentement eclaire. La plateforme l'enregistre honnetement — la trace dit
// dans quelle langue le texte a ete presente — et l'ecran du patient le lui
// signale. Le manque se voit, au lieu de se cacher.
import { prisma } from '../src/config/prisma';
import { ConsentScope } from '../src/config/generated/client/client';

/** `langue` : le francais par defaut. */
type Texte = { scope: ConsentScope; titre: string; corps: string; langue?: string };

const TEXTES: Texte[] = [
  {
    scope: ConsentScope.DOSSIER_MEDICAL,
    titre: 'Partage de votre dossier avec les soignants',
    corps: [
      "En acceptant, vous autorisez les professionnels de sante qui vous prennent",
      "en charge a consulter votre dossier : vos consultations, vos resultats",
      "d'analyses, vos ordonnances, vos allergies et vos maladies chroniques.",
      '',
      "Cela leur evite de vous redemander ce que vous avez deja dit, et surtout",
      "cela evite qu'on vous prescrive un medicament auquel vous etes allergique.",
      '',
      "Seuls les soignants qui participent a vos soins y accedent. Chaque",
      "consultation de votre dossier est enregistree, et vous pouvez voir a tout",
      "moment qui l'a ouvert, quand, et pourquoi.",
      '',
      "Si vous refusez, vous serez soigne normalement : un soignant vous",
      "demandera simplement vos antecedents de vive voix. Vous pouvez changer",
      "d'avis a tout moment, et le retrait prend effet immediatement.",
    ].join('\n'),
  },
  {
    scope: ConsentScope.RAPPELS_SMS,
    titre: 'Rappels par SMS',
    corps: [
      "En acceptant, vous recevrez des SMS pour vous rappeler vos rendez-vous,",
      "vos vaccinations a faire, et vous prevenir quand des resultats d'analyses",
      "sont disponibles.",
      '',
      "Ces messages ne contiennent jamais de diagnostic ni de resultat : un SMS",
      "peut etre lu par quelqu'un d'autre que vous. Ils disent seulement qu'il",
      "se passe quelque chose et vous invitent a vous connecter.",
      '',
      "Si vous refusez, vous ne recevrez aucun SMS. Vous devrez penser vous-meme",
      "a vos rendez-vous, et consulter l'application pour vos resultats. Vous",
      "pouvez changer d'avis a tout moment.",
    ].join('\n'),
  },
  {
    scope: ConsentScope.FHIR_EXPORT,
    titre: 'Transmission de votre dossier a un autre systeme de sante',
    corps: [
      "En acceptant, votre dossier pourra etre transmis, dans un format",
      "standard, a un autre systeme de sante : un hopital qui ne travaille pas",
      "avec cette plateforme, un laboratoire exterieur, ou un medecin a",
      "l'etranger — toujours a votre demande ou a celle d'un soignant qui vous",
      "prend en charge.",
      '',
      "C'est utile le jour ou vous changez de ville, de pays, ou d'etablissement",
      "pour une operation.",
      '',
      "Une fois transmis, le dossier vit dans l'autre systeme : nous ne pouvons",
      "plus le reprendre, et les regles de cet autre systeme s'y appliquent.",
      "C'est pourquoi cette autorisation est demandee separement.",
      '',
      "Si vous refusez, rien ne sort de la plateforme. Vous pouvez changer",
      "d'avis a tout moment, mais un dossier deja transmis le reste.",
    ].join('\n'),
  },
  {
    scope: ConsentScope.RECHERCHE_ANONYMISEE,
    titre: 'Utilisation de vos donnees pour la recherche en sante',
    corps: [
      "En acceptant, vos donnees medicales pourront servir a des travaux de",
      "recherche et de sante publique : comprendre comment une maladie se",
      "repand, mesurer si un traitement marche, savoir ou manquent les",
      "medicaments.",
      '',
      "Votre nom, votre telephone et votre adresse ne sont jamais transmis. Les",
      "chercheurs recoivent des donnees sans identite — votre age, votre",
      "prefecture, vos diagnostics et vos traitements.",
      '',
      "Vous n'en tirez aucun benefice direct, et refuser ne change rien a vos",
      "soins ni a vos droits. C'est un geste pour les autres, pas pour vous.",
      '',
      "Vous pouvez changer d'avis a tout moment. Les travaux deja publies ne",
      "peuvent pas etre defaits, mais vos donnees cesseront d'etre utilisees",
      "pour les suivants.",
    ].join('\n'),
  },
  // Lot T1 (2026-12-11) : les conditions de la consultation en ligne. Elles
  // ne s'acceptent pas une fois pour toutes : le patient les lit et les
  // accepte a chaque demande en ligne, et la demande garde la version vue.
  // Version 1, a relire comme les autres ; en francais et en anglais, comme
  // l'ecran de la demande. La phrase sur le paiement est ajoutee le
  // 2026-12-12 (lot T6), validee par le responsable. Ce texte est publie en
  // production par la migration 20261230100000 : les deux doivent rester
  // identiques (tests/texte-consentement-teleconsultation.test.ts).
  {
    scope: ConsentScope.TELECONSULTATION,
    titre: 'Conditions de la consultation en ligne',
    corps: [
      "Vous demandez une consultation en ligne : vous verrez le médecin par",
      "vidéo, depuis votre téléphone ou votre ordinateur.",
      '',
      "La consultation se paie en ligne avant la séance. Les règles",
      "d’annulation et de remboursement de la clinique vous sont montrées",
      "avant le paiement.",
      '',
      "Rien n’est enregistré. Ni l’image ni le son de la consultation ne sont",
      "gardés, ni par la plateforme, ni par le médecin. Le médecin écrit ses",
      "notes dans votre dossier, comme au cabinet.",
      '',
      "Si le médecin vous prescrit des médicaments, l’ordonnance est numérique :",
      "elle arrive dans votre compte, et vous pouvez l’envoyer à une pharmacie",
      "de la plateforme. Certains médicaments ne se prescrivent pas à distance.",
      '',
      "Une consultation en ligne a des limites : le médecin ne peut pas vous",
      "toucher ni vous examiner comme au cabinet. S’il le juge nécessaire, il",
      "vous demandera de venir. En cas d’urgence, n’attendez pas la",
      "consultation : rendez-vous aux urgences.",
      '',
      "Pour que la consultation se passe bien, installez-vous seul, dans un",
      "endroit calme, avec une bonne connexion.",
      '',
      "Si vous refusez ces conditions, vous pouvez toujours demander un",
      "rendez-vous au cabinet.",
    ].join('\n'),
  },
  {
    scope: ConsentScope.TELECONSULTATION,
    langue: 'en',
    titre: 'Terms of the online consultation',
    corps: [
      "You are asking for an online consultation: you will see the doctor by",
      "video, from your phone or your computer.",
      '',
      "The consultation is paid online before the session. The cancellation",
      "and refund rules of the clinic are shown to you before you pay.",
      '',
      "Nothing is recorded. Neither the picture nor the sound of the",
      "consultation is kept, by the platform or by the doctor. The doctor",
      "writes notes in your record, as in the practice.",
      '',
      "If the doctor prescribes medicines, the prescription is digital: it",
      "arrives in your account, and you can send it to a pharmacy on the",
      "platform. Some medicines cannot be prescribed remotely.",
      '',
      "An online consultation has limits: the doctor cannot touch or examine",
      "you as in the practice. If needed, the doctor will ask you to come in.",
      "In an emergency, do not wait for the consultation: go to the emergency",
      "department.",
      '',
      "For the consultation to go well, sit alone, in a quiet place, with a",
      "good connection.",
      '',
      "If you refuse these terms, you can still ask for an appointment at the",
      "practice.",
    ].join('\n'),
  },
];

async function main() {
  const auteur = await prisma.utilisateur.findFirst({
    where: { role: { in: ['SUPER_ADMIN', 'ADMIN_NATIONAL'] }, estActif: true },
    select: { id: true, prenom: true, nom: true },
  });
  if (!auteur) throw new Error('Aucun compte national actif pour publier les textes.');
  console.log(`publie par ${auteur.prenom} ${auteur.nom}\n`);

  for (const t of TEXTES) {
    const langue = t.langue ?? 'fr';
    const deja = await prisma.texteConsentement.findFirst({
      where: { scope: t.scope, langue },
      orderBy: { version: 'desc' },
      select: { version: true, corps: true, publieLe: true },
    });

    // **On ne republie pas a l'identique.** Une version de plus sans
    // changement ferait croire a tous les patients que le texte a evolue, et
    // leur demanderait de renouveler un accord pour rien.
    if (deja && deja.corps.trim() === t.corps.trim()) {
      console.log(`${t.scope.padEnd(22)} ${langue} inchange (version ${deja.version})`);
      continue;
    }

    const cree = await prisma.texteConsentement.create({
      data: {
        scope: t.scope,
        langue,
        version: (deja?.version ?? 0) + 1,
        titre: t.titre,
        corps: t.corps,
        publieLe: new Date(),
        idPubliePar: auteur.id,
      },
      select: { version: true, corps: true },
    });
    console.log(`${t.scope.padEnd(22)} ${langue} version ${cree.version} publiee `
      + `(${cree.corps.length} caracteres)`);
  }

  const n = await prisma.texteConsentement.count({ where: { publieLe: { not: null } } });
  console.log(`\n${n} texte(s) publie(s) au total.`);
  console.log('Langues disponibles : fr (et en pour la teleconsultation). Le pular et le malinke manquent,');
  console.log("et l'ecran du patient le dit plutot que de le taire.");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
