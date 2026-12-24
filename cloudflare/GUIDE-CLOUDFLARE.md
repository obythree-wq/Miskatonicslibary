# Garder la clé Google hors du dépôt public (relais Cloudflare)

## Pourquoi
Sur GitHub Pages gratuit, le dépôt est public : une clé écrite dans `config.js` est visible par tout le monde, et les
conditions d'utilisation des API Google demandent de garder ses identifiants confidentiels. Ici, un petit « relais »
Cloudflare garde la clé en secret. Le site lui demande la liste des albums, et c'est lui qui interroge Google Drive.
La clé n'apparaît plus ni dans le dépôt, ni dans la page, ni dans le navigateur.

Les fichiers audio et les pochettes continuent d'être chargés directement depuis Drive (sans clé). Le relais ne sert
que pour la liste des albums, la lecture des étiquettes (titre, artiste) et un lien de secours.

Gratuit : le plan gratuit de Cloudflare permet 100 000 requêtes par jour, très largement suffisant ici.
Les noms exacts des menus de Cloudflare et de Google peuvent changer légèrement : suivez les mots-clés.

---

## Étape 1 : une clé Google neuve et propre
(À faire une fois que le projet Google est de nouveau actif. N'en créez pas dans un autre projet pour contourner
une suspension.)

1. https://console.cloud.google.com ▸ choisissez le projet ▸ **API et services ▸ Identifiants**.
2. **Supprimez l'ancienne clé** (corbeille). Elle a été visible dans le dépôt : elle ne doit plus servir.
3. **Créer des identifiants ▸ Clé API.** Copiez la clé (elle commence par `AIza`), mais ne la collez nulle part dans
   GitHub, un message ou un document partagé.
4. Modifiez la clé :
   - **Restrictions relatives aux API** ▸ « Restreindre la clé » ▸ cochez **Google Drive API** seulement.
   - **Restrictions relatives aux applications** : laissez « Aucune ». Ici, ce n'est pas le navigateur qui appelle
     Google mais Cloudflare, donc une restriction par site bloquerait tout. La clé reste secrète côté Cloudflare.
   - **Enregistrer.**

## Étape 2 : créer le relais sur Cloudflare
1. Créez un compte gratuit sur https://dash.cloudflare.com.
2. Menu **Workers & Pages** ▸ **Create** ▸ **Create Worker** (ou « Start with Hello World ») ▸ donnez un nom, par exemple
   `archives` ▸ **Deploy**.
3. Cliquez sur **Edit code**. Supprimez tout le code d'exemple, ouvrez le fichier `worker.js` de ce dossier avec un
   éditeur de texte, copiez tout son contenu, collez-le ▸ **Deploy**.
4. Retour sur la page du worker ▸ **Settings ▸ Variables and Secrets** ▸ **Add**, trois fois :

   | Type | Nom | Valeur |
   |---|---|---|
   | **Secret** | `DRIVE_API_KEY` | la clé Google de l'étape 1 |
   | Texte | `ROOT_ID` | l'identifiant du dossier Drive (la partie après `/folders/`) |
   | Texte | `ALLOWED_ORIGIN` | `https://VOTRE-PSEUDO.github.io` (sans `/` à la fin, ni `/miskatonic-archives`) |

   ▸ **Deploy** pour que les réglages s'appliquent.
5. Notez l'adresse du worker, de la forme `https://archives.VOTRE-COMPTE.workers.dev`.

**Test rapide** : dans le navigateur, ouvrez `https://archives.VOTRE-COMPTE.workers.dev/list?parent=ID_DU_DOSSIER`
(remplacez par l'identifiant du dossier). Vous devez voir du texte JSON avec les noms des albums. Une erreur
« Relais mal configuré » veut dire qu'une des trois variables manque.

## Étape 3 : le site
Dans le dépôt GitHub, ouvrez `config.js` ▸ crayon ▸ mettez :
```
window.CONFIG = {
  FOLDER_ID: "l'identifiant du dossier",
  WORKER_URL: "https://archives.VOTRE-COMPTE.workers.dev",
  API_KEY: "",
};
```
▸ **Commit changes**. `API_KEY` reste vide : plus aucune clé dans le dépôt.
Fermez complètement l'application et rouvrez-la. Si besoin, actualisez avec le bouton ⟳.

## Ce que le relais refuse
- les appels venant d'un autre site que `ALLOWED_ORIGIN` ;
- les dossiers et fichiers qui ne sont pas dans le dossier racine `ROOT_ID` (le relais ne peut pas servir à lire
  autre chose du Drive avec votre clé) ;
- toute méthode autre que la lecture.

## Si ça ne marche pas
| Symptôme | À vérifier |
|---|---|
| « Archives non configurées » | `FOLDER_ID` et `WORKER_URL` renseignés, `WORKER_URL` commence par `https://` |
| « accès refusé » / « origine non autorisée » | `ALLOWED_ORIGIN` identique à l'adresse du site, sans chemin ni `/` final |
| « clé API refusée » | Clé recopiée sans espace ? **Google Drive API** activée dans le projet ? Restriction de la clé sur Drive API seulement ? |
| « dossier hors archive » | `ROOT_ID` est-il bien le dossier racine (celui qui contient les sous-dossiers d'albums) ? |
| Rien ne s'affiche | Test rapide ci-dessus ; fermer et rouvrir l'appli après un changement |

Nul besoin de mettre le dossier `cloudflare` sur GitHub : il sert seulement à créer le relais.
