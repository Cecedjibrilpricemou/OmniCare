# Référencement Google du site public

Mis en place le 2026-12-28. Ce document dit ce que fait le code, et ce qui reste à faire à la main dans Google.

## Ce que fait le code

| Quoi | Où |
|---|---|
| Titre, description et aperçu de partage de chaque page publique | `SEO.PAGES` dans `fr.json` / `en.json`, appliqués par `ReferencementService` |
| La liste des pages publiques (une seule pour l'API et le site) | `PAGES_PUBLIQUES_REFERENCEES` dans `packages/shared-types` |
| Une page HTML lisible sans JavaScript par page publique | `scripts/pages-referencement.ts`, lancé par le `Dockerfile` après `ng build` |
| Le plan du site `/sitemap.xml` : les pages publiques et chaque pharmacie ouverte | `GET /api/v1/plan-du-site`, relayé par nginx |
| `robots.txt` : tout le site public sauf l'espace patient, les QR codes, l'écriture à une structure et l'API | `apps/web/referencement/robots-public.txt` |
| L'espace professionnel et le back-office hors de Google | `noindex, nofollow` dans leur `index.html`, `robots-prive.txt` |
| « Une plateforme Pariso Tech » en pied de page, vers pariso.tech | `LIEN_EDITEUR` |

Le nom n'est pas écrit dans le code. Au déploiement, deux variables le fournissent :

- `SITE_NOM` : le nom montré à Google avant le chargement de l'application. Par défaut `OmniCare`. Ensuite, c'est le nom de Paramètres → Identité.
- `FRONTEND_URL` : l'adresse du site public, déjà obligatoire pour l'API. Elle sert aussi d'adresse de référence des pages et du plan du site. **Elle doit être de la forme `https://omnicare.pariso.tech`, sans chemin**, sinon la construction s'arrête.

## À vérifier après le déploiement

- https://omnicare.pariso.tech/robots.txt affiche les règles et la ligne `Sitemap:`.
- https://omnicare.pariso.tech/sitemap.xml liste les pages et les pharmacies.
- Le code source de https://omnicare.pariso.tech/faq (clic droit → « Afficher le code source ») contient « Questions fréquentes ».
- https://pro.omnicare.pariso.tech/sitemap.xml répond « introuvable ».

## À faire dans Google (à la main)

1. **Google Search Console** (search.google.com/search-console) :
   - Si la propriété `pariso.tech` est de type « Domaine », elle couvre déjà `omnicare.pariso.tech`. Sinon, ajouter une propriété « Préfixe d'URL » `https://omnicare.pariso.tech/`.
   - Menu « Sitemaps » : envoyer `https://omnicare.pariso.tech/sitemap.xml`, et `https://pariso.tech/sitemap.xml` s'il n'y est pas encore.
   - « Inspection de l'URL » : coller l'adresse de l'accueil, puis « Demander l'indexation ». Pareil pour `/recherche` et `/cliniques-laboratoires`.
2. **Google Business Profile** (business.google.com) : créer la fiche « Pariso Tech » à Conakry, avec le site pariso.tech. C'est ce qui pèse le plus quand on cherche le nom d'une entreprise.
3. **Des liens vers les sites** : page Facebook et LinkedIn de Pariso Tech, articles de presse, partenaires. Chaque lien depuis un autre site aide Google à faire confiance.

Il faut compter quelques jours à quelques semaines. « omnicare » seul est déjà la marque d'une société américaine : visez « OmniCare Guinée », « OmniCare Conakry », « pharmacie de garde Conakry ».
