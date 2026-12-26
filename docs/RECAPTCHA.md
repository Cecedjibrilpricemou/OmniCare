# La case « Je ne suis pas un robot » (Google reCAPTCHA)

La case s'affiche sur quatre formulaires :

- la connexion, y compris « Renvoyer le code » ;
- l'inscription d'un patient ;
- le mot de passe oublié ;
- le formulaire de contact de la page d'accueil.

Tant que les deux clés ne sont pas posées, la case n'apparaît pas et rien
n'est vérifié. C'est le cas en développement et dans les tests de parcours.

## La mettre en service

1. Ouvrir la console reCAPTCHA de Google (google.com/recaptcha/admin) avec le
   compte Google de la plateforme.
2. Créer un site :
   - type : **reCAPTCHA v2**, case « Je ne suis pas un robot » ;
   - domaines : `omnicare.pariso.tech`, `pro.omnicare.pariso.tech`,
     `admin.omnicare.pariso.tech`.
3. Google donne deux clés : la **clé de site** et la **clé secrète**.
4. Dans Dokploy, service **api**, onglet Environment, ajouter :
   - `RECAPTCHA_SITE_KEY` : la clé de site ;
   - `RECAPTCHA_SECRET_KEY` : la clé secrète.
5. Redéployer le service **api**. Les sites n'ont pas besoin d'être
   redéployés : ils lisent la clé de site auprès de l'API.

**La clé secrète ne s'écrit nulle part ailleurs** : ni dans le dépôt, ni dans
un message.

## Vérifier

1. Ouvrir la page de connexion (une fenêtre privée, pour ne pas garder la
   page en mémoire) : la case apparaît au-dessus du bouton.
2. Se connecter sans cocher : le site demande de cocher la case.
3. Cocher, se connecter : ça marche.

## Comment ça marche

- La personne coche la case. Google donne au navigateur un jeton, valable
  deux minutes et pour un seul envoi.
- Le navigateur l'envoie à l'API dans l'en-tête `X-Recaptcha`.
- L'API demande à Google si le jeton est bon.
  - **Oui** : la demande continue.
  - **Non** : la demande est refusée avec « Cochez la case… ».
  - **Google ne répond pas** : la demande passe, et le journal de l'API le
    note. Une panne chez Google ne doit pas fermer la plateforme ; les
    limites de requêtes protègent toujours ces adresses.
- Une seule des deux clés posée : la case reste coupée, pour ne bloquer
  personne. Une clé secrète refusée par Google s'écrit en erreur dans le
  journal de l'API, sans la clé.
- En production, l'API refuse de démarrer avec une clé secrète publiée dans
  le dépôt (comme les autres secrets, S3).

Code : `apps/api/src/services/recaptcha.service.ts`,
`apps/api/src/middlewares/recaptcha.middleware.ts`,
`apps/web/src/app/shared/components/recaptcha/`.
