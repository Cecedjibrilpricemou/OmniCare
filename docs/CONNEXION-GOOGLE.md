# Connexion Google des patients

Depuis le 2026-12-30, un patient peut s'inscrire ou se connecter avec « Continuer avec Google ».
Cela ne concerne que le site patient. L'espace professionnel et l'administration ne l'ont pas.
Le bouton n'apparaît pas non plus dans l'application Android : Google refuse la connexion dans une vue web intégrée.

## Ce qui se passe

- **Compte Google déjà lié** : le patient est connecté.
- **Compte Google inconnu** : le patient finit son inscription. Il donne son téléphone, sa date de naissance, son sexe et sa ville. Il n'a pas de mot de passe à choisir.
- **Adresse e-mail déjà utilisée par un compte** : aucune liaison automatique. L'e-mail des patients n'a jamais été vérifié. Le patient se connecte avec son mot de passe, puis lie Google depuis son profil.
- **Profil du patient** : il peut lier ou détacher Google. Il ne peut pas détacher Google tant qu'il n'a pas choisi de mot de passe. Il choisit son premier mot de passe sans en donner d'ancien.
- **Compte supprimé** : le compte Google redevient libre.

Le serveur ne garde rien pendant l'aller-retour. Deux cookies chiffrés suffisent, sous `/api/v1/auth/google` :

| Cookie | Rôle | SameSite | Durée |
|---|---|---|---|
| `bb_google` | état de la demande | Lax | 10 minutes |
| `bb_google_inscription` | identité en attente d'inscription | Strict | 30 minutes |

## Mise en place

1. Dans Google Cloud, créer un projet dédié nommé « OmniCare ». L'écran de Google affiche le nom de ce projet.
2. Remplir l'écran de consentement :
   - Nom : OmniCare.
   - Pages d'accueil, de confidentialité et des conditions : celles du site patient.
   - Domaine autorisé : `pariso.tech`.
   - Audience : Externe, puis publier.
3. Créer un client OAuth « Application Web ». Son URI de redirection autorisée :
   `https://omnicare.pariso.tech/api/v1/auth/google/retour`
4. Dans les variables d'environnement de l'API (jamais dans le dépôt), ajouter :
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI` : l'adresse de l'étape 3.
5. Redéployer l'API.

Tant que l'une des trois variables manque, la connexion Google est désactivée. Le bouton renvoie alors « pas disponible pour le moment », et le reste du site fonctionne comme avant.
