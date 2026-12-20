# 12 — Correctifs v0.8.4 : mise à jour de RepoLaunch et panneau Outils

**Bug** : « Impossible de chercher la mise à jour : No published versions on GitHub ». Le bouton s'affichait parce que le
`package.json` de GitHub annonçait une version plus récente, mais aucune Release n'avait été publiée (le tag `v0.6.0`, seul
déclencheur du workflow, n'a jamais pu être poussé).
- Le workflow **Release** se lance maintenant à chaque changement de `package.json` sur `main` (plus de tag manuel).
- Le bouton n'apparaît que si une Release plus récente existe (`SelfUpdateInfo.installable`) ; sinon le détail de RepoLaunch
  explique que la version n'est pas encore publiée. L'erreur d'electron-updater est traduite.

**Panneau Outils** : il manquait les outils réellement utilisés par les projets clonés.
- **Java (JDK 21)** : requis par les backends Maven/Gradle (FeuVert, VigieScripts) ; détecté d'après `pom.xml` / `build.gradle`
  (racine et dossiers de premier niveau), version lue dans le fichier ; mise à jour via winget (`EclipseAdoptium.Temurin.21.JDK`).
- **Godot** : versions téléchargées par RepoLaunch et projets concernés (Runic 4.7.2) ; géré par RepoLaunch, sans bouton.
- Maven n'est pas listé : FeuVert/VigieScripts le téléchargent eux-mêmes (`scripts/mvn.mjs`). Docker Compose accompagne Docker Desktop.
  Les navigateurs de Playwright (Voxtrait) s'installent par projet.

## Suite : première publication en échec (v0.8.4)
`electron-builder --publish always` envoie l'installateur et son `.blockmap` en parallèle : les deux requêtes ont voulu créer la
Release, l'une a réussi (avec le seul `.blockmap`), l'autre a reçu « 422 Published releases must have a valid tag ». La Release
v0.8.4 est donc **incomplète** (sans `.exe` ni `latest.yml`) et doit être supprimée sur GitHub (avec son tag).
Correctif (v0.8.5) : le workflow compile avec `npm run dist` puis publie par un seul `gh release create` qui envoie les trois
fichiers ; si une Release existe sans `latest.yml`, il échoue en le disant, au lieu de l'ignorer.
