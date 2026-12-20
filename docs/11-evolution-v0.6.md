# 11 — Évolution v0.6 : mise à jour de RepoLaunch par un bouton

Demande du 04/12/2026. Version **0.6.0**.

**US-51 — Mettre à jour l'exécutable en un clic · M**
```gherkin
Étant donné que RepoLaunch installé (Setup.exe) est plus ancien que la dernière version publiée
Alors un bouton « ⬆ Mettre à jour RepoLaunch (x.y.z) » apparaît dans la barre du haut et dans le détail de RepoLaunch
Quand je clique dessus (et confirme si des projets tournent)
Alors la nouvelle version est téléchargée (progression en %), installée sans assistant, et RepoLaunch se relance
Étant donné qu'aucune Release plus récente n'existe, ou que le réseau est coupé, un message l'explique et rien n'est installé
Étant donné le mode développement (npm start), le bouton explique que seul l'exécutable installé peut se mettre à jour
```

## Fonctionnement
- `electron-updater` lit `latest.yml` dans les **Releases GitHub** de Prim-Spowa/repolaunch (dépôt public : aucun jeton).
- `SelfUpdater` (cœur, testé avec un faux moteur) : recherche → téléchargement → `quitAndInstall(silencieux, relance)`.
  Le téléchargement n'a lieu qu'après le clic (`autoDownload` désactivé). L'arrêt des projets lancés se fait par le
  mécanisme de fermeture existant.
- Le bouton n'apparaît que si la vérification de version (US-48) voit une version plus récente dans le `package.json` de GitHub.

## Publier une version (à faire à chaque livraison)
1. Augmenter `version` dans `package.json`, commit, push sur `main`.
2. Le workflow **Release** (`.github/workflows/release.yml`) se lance tout seul quand `package.json` change : il compile sur Windows
   et publie `RepoLaunch-Setup-x.y.z.exe`, son `.blockmap` et `latest.yml` dans la Release `vx.y.z` (le tag est créé avec elle).
   Il ne fait rien si cette Release existe déjà. (Alternative locale : `npm run dist:publish` avec `GH_TOKEN`.)
3. Les RepoLaunch installés en ≥ 0.6.0 proposent alors la mise à jour : le bouton n'apparaît qu'une fois la Release publiée (v0.8.4).

## Limites connues
- **Non vérifiable en dehors de Windows** : le build vérifie que `electron-updater` est embarqué et que `app-update.yml`
  est généré ; l'installation silencieuse et la relance se testent sur le PC.
- La **première** installation en 0.6.0 se fait à la main (`creer-executable.cmd`) : les versions < 0.6.0 n'ont pas le moteur.
- L'installateur n'est pas signé : Windows SmartScreen peut avertir au premier lancement ; la mise à jour n'exige pas
  de signature (pas de `publisherName`).
- Si le workflow échoue avant la publication, aucune Release n'existe : le bouton affiche « Aucune version plus récente publiée ».
