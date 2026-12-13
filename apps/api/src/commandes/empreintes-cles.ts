// Securite S6c (2026-12-13) : l'empreinte des cles que l'API utilise
// vraiment, pour les comparer a leurs copies hors du serveur sans jamais les
// afficher.
//
// A lancer **sur le serveur**, dans le terminal du conteneur de l'API
// (Dokploy) :
//
//     node dist/commandes/empreintes-cles.js
//
// L'empreinte : les 12 premiers caracteres du SHA-256 de la valeur exacte,
// en minuscules. La meme formule que scripts/empreinte-cle.ps1 (sur le PC)
// et docker/sauvegarde/empreinte-cle.sh (service de sauvegarde) : deux
// empreintes egales, c'est la meme cle. Douze caracteres ne disent rien de
// la cle elle-meme. Mode d'emploi : docs/FICHE-DES-CLES.md.
import { createHash } from 'crypto';

/** Les cles de l'API qui ne se recreent pas. BACKUP_ENCRYPTION_KEY vit dans le service de sauvegarde. */
export const CLES_API = ['DB_ENCRYPTION_KEY', 'MESSAGERIE_FICHIERS_KEY'] as const;

export function empreinte(valeur: string): string {
  return createHash('sha256').update(valeur, 'utf8').digest('hex').slice(0, 12);
}

/** Une ligne par cle : son nom, sa longueur et son empreinte, jamais sa valeur. */
export function lignesEmpreintes(environnement: NodeJS.ProcessEnv): string[] {
  return CLES_API.map((nom) => {
    const valeur = environnement[nom];
    if (!valeur) return `${nom.padEnd(24)} absente`;
    return `${nom.padEnd(24)} ${String(valeur.length).padStart(3)} caracteres   empreinte ${empreinte(valeur)}`;
  });
}

if (require.main === module) {
  for (const ligne of lignesEmpreintes(process.env)) console.log(ligne);
}
