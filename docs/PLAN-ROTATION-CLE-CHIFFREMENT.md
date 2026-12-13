# Changer la clé de chiffrement de la base : le plan

*Sécurité S3, 7 décembre 2026. **Plan seulement : rien de ce qui suit n'est lancé sans l'accord écrit du responsable de la plateforme.***

---

## 1. Ce que la clé protège aujourd'hui

`DB_ENCRYPTION_KEY` (32 octets) chiffre, en AES-256-GCM, les champs déclarés dans `apps/api/src/config/prisma-encryption.extension.ts` :
- profil du patient : groupe sanguin, allergies, maladies, urgence, adresse précise, lieu de naissance, nom de la mère ;
- consultations, lignes d'ordonnance, réactions aux vaccins, notes de soins ;
- messageries et boîte de la structure ;
- fiches d'assurés.

Chaque valeur chiffrée commence par `enc:v1:`. Le serveur sait donc dire si une valeur est chiffrée, mais pas avec quelle clé : **une seule clé à la fois est possible aujourd'hui.**

La même clé sert à fabriquer une seconde clé, celle des **empreintes de recherche** (`emp:v1:`, colonne `nomMereEmpreinte`). Changer la clé change aussi toutes les empreintes.

Deux autres clés sont **indépendantes**, et ce plan ne les concerne pas :
- `MESSAGERIE_FICHIERS_KEY` : les fichiers joints, sur le disque ;
- `BACKUP_ENCRYPTION_KEY` : les sauvegardes.

---

## 2. Quand changer la clé

| Situation | Changer ? |
|---|---|
| La clé a fui, ou on le soupçonne (capture, message, ancien prestataire, poste volé) | **Oui, au plus vite** |
| Quelqu'un qui la connaissait quitte le projet | Oui, sous un mois |
| Par habitude (« tous les ans ») | Non conseillé tant que la rotation n'a pas été répétée sur une copie |
| Réinstallation du serveur | **Non** : reprendre la clé sauvegardée (`GESTION-DES-SECRETS.md`, section 6) |

**Une clé neuve ne protège pas les anciennes sauvegardes.** Une sauvegarde faite avant la rotation reste lisible avec l'ancienne clé. Si l'ancienne clé a fui, il faut aussi traiter les sauvegardes (section 6).

---

## 3. Ce qu'il faut coder d'abord (un lot à valider)

Aucune de ces pièces n'existe. Chacune demande l'accord du responsable, car elle touche au chiffrement.

1. **Une version par clé :**
   - écrire les nouvelles valeurs en `enc:v2:` avec la nouvelle clé ;
   - savoir encore lire `enc:v1:` avec l'ancienne, fournie par une variable temporaire `DB_ENCRYPTION_KEY_ANCIENNE`.
   - Sans l'ancienne clé, une valeur `v1` ne se lit plus, et le serveur doit le dire clairement, pas renvoyer du texte chiffré.
2. **Des empreintes versionnées :** `emp:v2:` sous la nouvelle clé. La recherche de doublons compare les deux versions tant que la migration n'est pas finie.
3. **Un script de rechiffrement :**
   - par lots, et on peut le relancer ;
   - il lit chaque champ déclaré, le déchiffre avec l'ancienne clé, le rechiffre avec la nouvelle, et recalcule son empreinte ;
   - il ne touche pas aux valeurs déjà en `v2`.
   - Il s'appuie sur la même liste de champs que `prisma/backfill-encryption.ts`.
4. **Un contrôle de fin :** compter, table par table, les valeurs encore en `v1`. La rotation n'est finie qu'à zéro.
5. **Des tests :**
   - lecture `v1` et `v2` ;
   - rechiffrement complet ;
   - script relancé sans dégât ;
   - refus de démarrer si des `v1` restent et que l'ancienne clé manque.

---

## 4. Le jour de la rotation (une fois le lot 3 en production)

**Avant :**
1. Répéter toute la procédure sur une **copie** de la base de production, restaurée sur un poste ou un serveur de test, jamais sur la production.
2. Faire une **sauvegarde complète** et vérifier qu'elle se restaure.
3. Engendrer la nouvelle clé : `openssl rand -hex 32`.
4. L'enregistrer **dans le gestionnaire de mots de passe avant toute autre chose**, sous « KENEYA — DB_ENCRYPTION_KEY (production, depuis le JJ/MM/AAAA) ».
5. Garder l'ancienne entrée, renommée « … (ancienne, jusqu'au JJ/MM/AAAA) ».

**Pendant** (la plateforme reste ouverte) :

6. Dans Dokploy :
   - `DB_ENCRYPTION_KEY_ANCIENNE` = l'ancienne clé ;
   - `DB_ENCRYPTION_KEY` = la nouvelle ;
   - puis redéployer.
   - À partir de là, tout ce qui s'écrit est en `v2`, et tout se lit encore.
7. Lancer le script de rechiffrement et suivre son compte rendu.
8. Lancer le contrôle de fin : zéro valeur `v1`.

**Après :**

9. Retirer `DB_ENCRYPTION_KEY_ANCIENNE` de Dokploy et redéployer.
10. Garder l'ancienne clé dans le gestionnaire **tant qu'une sauvegarde faite avant la rotation existe encore**. Sans elle, ces sauvegardes ne se lisent plus.
11. Noter la rotation dans le journal d'exploitation : date, qui, nombre de valeurs rechiffrées.

---

## 5. Si quelque chose tourne mal

| Problème | Que faire |
|---|---|
| Le script s'arrête au milieu | Le relancer : il saute les valeurs déjà en `v2` |
| Des écrans affichent une erreur de lecture | Vérifier que `DB_ENCRYPTION_KEY_ANCIENNE` est bien posée. Ne pas retirer l'ancienne clé avant le contrôle à zéro |
| La nouvelle clé est perdue avant la fin | Remettre l'ancienne en `DB_ENCRYPTION_KEY`, retirer la variable « ancienne », redéployer. Les valeurs déjà en `v2` sont alors perdues : **c'est pour cela que l'étape 4 passe avant tout** |
| Doute sur l'état de la base | Restaurer la sauvegarde de l'étape 2 |

---

## 6. Si l'ancienne clé a fui

La rotation protège la base vivante, pas les copies déjà faites. Il faut aussi :
1. Changer `BACKUP_ENCRYPTION_KEY` : une sauvegarde volée serait alors illisible sans elle.
2. Faire une sauvegarde neuve après la rotation, puis supprimer les anciennes, en accord avec la durée de conservation obligatoire.
3. Chercher dans le journal d'audit les accès inhabituels pendant la période où la clé a pu fuiter.
4. Suivre le plan en cas d'attaque, `PLAN-INCIDENT.md` : qui prévenir, et dans quel délai.

---

## 7. Ce qu'il ne faut jamais faire

- Changer `DB_ENCRYPTION_KEY` dans Dokploy **sans** les pièces de la section 3 : toutes les données chiffrées deviennent illisibles, définitivement.
- Lancer le rechiffrement sur la production sans l'avoir répété sur une copie.
- Supprimer l'ancienne clé tant qu'il reste une valeur `v1` ou une sauvegarde faite avant la rotation.
- Écrire une clé dans ce dépôt, un ticket ou une conversation : le dépôt est public.
