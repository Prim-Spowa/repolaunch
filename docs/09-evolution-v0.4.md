# 09 — Évolution v0.4 : filtre par type, RepoLaunch à jour ?, lien GitHub

Demande du 30/11/2026 (après la validation de la v0.3). Version **0.4.0**.

## User stories

**US-47 — Filtrer les projets par type · M**
```gherkin
Étant donné la liste des projets
Quand je clique sur « Web », « CLI » ou « GitHub Action »
Alors seuls les projets de ce type restent affichés, avec le nombre de projets par type
Et un projet peut avoir plusieurs types (ex. FlakeRadar : CLI et GitHub Action)
Et le filtre se combine avec la barre de recherche ; « Tous » le retire
Étant donné un projet non cloné
Alors son type est détecté à distance (racine du dépôt + package.json sur GitHub), sans le cloner
```

**US-48 — Savoir si RepoLaunch est à jour · M**
```gherkin
Étant donné que RepoLaunch ne peut pas se lancer lui-même (US-43), qu'il soit cloné ou non
Quand l'application démarre, ou quand je clique sur « Vérifier les mises à jour »
Alors la version installée est comparée à celle du package.json de la branche par défaut sur GitHub
Et la carte et le détail de RepoLaunch affichent « Version 0.3.0 · 0.4.0 disponible », « à jour », ou « vérification impossible » (hors ligne)
```

**US-49 — Le profil ouvre GitHub · S**
```gherkin
Quand je clique sur mon profil (avatar + identifiant) dans la barre du haut
Alors https://github.com/ s'ouvre dans le navigateur par défaut
```

## Décisions

- **Types** : `action` = `action.yml`/`action.yaml` à la racine ; `cli` = champ `bin` du package.json ;
  `web` = script `dev`/`start`, framework web ou `index.html`, sauf pour un outil CLI. Les sujets (topics)
  GitHub (`cli`, `github-action`, `website`…) et le langage HTML/Vue/Svelte/Astro complètent l'indice.
- **Détection à distance** : 1 appel pour la racine + 1 pour le package.json, par dépôt non cloné, en
  arrière-plan (4 en parallèle). Résultat mémorisé tant que le dépôt n'a pas reçu de push. Arrêt sur limite
  d'appels, session expirée ou panne réseau ; un dépôt vide est retenté à la prochaine actualisation.
- **RepoLaunch à jour** : comparaison de versions (semver), pas de commits. Limite connue : deux commits avec la
  même version ne sont pas distingués → **incrémenter la version dans `package.json` à chaque livraison**.
  S'il est cloné dans le dossier de clonage, son statut Git (retard, modifications) reste affiché en plus.
- **Profil** : lien fixe vers https://github.com/ (et non la page du profil), comme demandé.

## Stories techniques

- **ST-20** `recipes/kinds.ts` (`classifyFiles`, `classifyMetadata`), `GitHubClient.listRootNames` / `getFileText`
  (404 → null, identifiant et chemin validés), `ProjectService.detectRemoteKinds`, cache `kinds`/`kindsAt`,
  filtre et compteurs dans `AppStore`, pastilles de filtre dans la liste.
- **ST-21** `ProjectService.checkSelf` (appelé par `checkAll`), `selfUpdate` dans `ProjectView`, `appVersion`
  injecté depuis `app.getVersion()`, évènement `projects:changed` quand le résultat arrive.
- **ST-22** bouton profil dans la barre du haut (`openExternal`, qui n'accepte que http/https).

## Tests

248 tests du cœur (+13) et 17 de l'interface (+3) : classification, client GitHub, détection distante
(cache, limite d'appels), vérification de RepoLaunch (en retard, à jour, en avance, injoignable), filtre combiné
à la recherche, carte et détail de RepoLaunch, clic sur le profil.
