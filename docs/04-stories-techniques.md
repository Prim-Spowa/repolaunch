# 04 — Stack et stories techniques : RepoLaunch (MVP)

Source : `docs/03-user-stories.md` (MVP validé le 29/11/2026 : 18 Must et 6 Should).

---

## 1. Stack retenue

**Electron 45 + Angular 22 (standalone, signals) + TypeScript, tests Vitest, installateur electron-builder (NSIS).**

- **Type de projet :** application de bureau qui doit lancer des processus, piloter Git, PowerShell, Docker et winget, lire le système de fichiers et notifier Windows. Le processus principal Node d'Electron fait tout cela nativement (`child_process`), sans pont vers un autre langage.
- **Simplicité :** tout est en TypeScript, et l'interface est en **Angular**, ton framework quotidien. Les commandes lancées (npm, node) sont de l'écosystème Node, déjà maîtrisé.
- **Sécurité intégrée :**
  - `safeStorage` d'Electron chiffre les jetons avec **DPAPI** (Windows, lié à ta session) ;
  - la notification Windows native est fournie ;
  - le renderer est isolé (`contextIsolation`, `sandbox`, aucun accès Node).
- **Maintenance :** la logique métier (`electron/core`) est en TypeScript pur, sans import Electron. Elle se teste avec Vitest sur n'importe quel OS. Chaque type de projet est une **recette** isolée, donc ajouter Angular ou Spring Boot plus tard revient à ajouter un fichier.
- **Distribution :** electron-builder produit un installateur Windows `.exe` (NSIS), sans signature de code pour l'usage personnel.

**Alternative :** **Tauri 2 + Angular**. L'installateur fait environ 10 Mo au lieu de 100 Mo et la mémoire consommée est moindre. En contrepartie, le cœur est en Rust (langage nouveau pour toi) et il faut un pont de plugins pour les processus et le stockage sécurisé. À retenir si la taille de l'application devient un critère.

## 2. Architecture

```
repolaunch/
├─ electron/
│  ├─ main.ts            # fenêtre, cycle de vie, enregistrement IPC
│  ├─ preload.ts         # API typée exposée au renderer via contextBridge (seule surface)
│  ├─ ipc/               # handlers IPC → appellent core/
│  └─ core/              # logique métier PURE (aucun import 'electron'), 100 % testée
│     ├─ auth/           # Device Flow, refresh, validation PAT, TokenStore (interface)
│     ├─ github/         # client API REST GitHub (fetch)
│     ├─ git/            # GitRunner (spawn git + auth éphémère), parse status
│     ├─ recipes/        # Recipe (interface), nodeCli, nodeLib, nodeWeb, nodeDocker, custom, registry
│     ├─ prereqs/        # détection Git/Node/Docker, installation winget, relecture du PATH
│     ├─ runner/         # ProcessManager (spawn, logs, kill d'arbre), LaunchPipeline (étapes)
│     ├─ status/         # UpdateChecker (fetch + ahead/behind/dirty), diff des nouveautés
│     └─ store/          # settings.json, projects.json (userData), écriture atomique
├─ ui/                   # Angular 22 (standalone, signals, zoneless)
│  └─ src/app/           # login, project-list, project-detail, launch-plan, console, settings
├─ test/fixtures/        # faux dépôts imitant ceux d'Ali (CLI, lib, web, docker, unity, inconnu)
└─ build/                # config electron-builder
```

**Principes :**
- **Injection de dépendances simple** (constructeurs). `core/` reçoit des interfaces :
  - `CommandExecutor` (exécution de commandes) ;
  - `SecretStore` (stockage des jetons) ;
  - `HttpClient` (appels réseau) ;
  - `Notifier` (notifications Windows) ;
  - `Clock` (horloge, pour les tests).

  Les implémentations Electron/Windows sont branchées dans `main.ts`. Les tests utilisent des faux.
- **IPC :** canaux nommés et typés (`shared/ipc-contract.ts`), validés à l'entrée du main. Le renderer ne peut ni exécuter de commande arbitraire ni lire de fichier.
- **Événements temps réel** (logs, état des étapes, statut) envoyés du main vers le renderer par `webContents.send`, consommés en signals Angular.

## 3. Choix transverses

| Sujet | Choix | Justification |
|---|---|---|
| Git | Binaire `git` système (prérequis) via `spawn` | Couvre clone, fetch, status, pull ff-only ; fiable ; Git est déjà nécessaire aux projets |
| Auth Git sans persistance | En-tête `http.<github>.extraheader` passé par variables d'environnement `GIT_CONFIG_COUNT/KEY/VALUE` (Git ≥ 2.31), `GIT_TERMINAL_PROMPT=0` | Le jeton n'est ni dans l'URL, ni dans `.git/config`, ni dans la ligne de commande visible |
| Jetons | `safeStorage.encryptString` → `auth.bin` dans `userData` | DPAPI Windows ; illisible hors de ta session |
| Device Flow GitHub App | `POST /login/device/code`, polling `/login/oauth/access_token`, refresh sans secret | GitHub n'exige pas le `client_secret` pour un jeton issu du Device Flow : aucun secret embarqué |
| Lancement des commandes | `spawn(cmd, { shell: true, cwd, env })` ; commandes issues des recettes ou saisies par toi | Nécessaire pour `npm.cmd` sous Windows ; jamais de donnée distante injectée dans une commande |
| Arrêt | `taskkill /PID <pid> /T /F` sous Windows (lib `tree-kill`) | Tue l'arbre complet (npm → node → next) |
| Versions | Lecture de `engines.node` / `.nvmrc`, comparaison avec `semver` | Vérifier la compatibilité de Node |
| Prérequis | `winget install --id <ID> -e --accept-source-agreements --accept-package-agreements` ; PATH relu depuis le registre après installation | Gestionnaire officiel Windows ; le PATH du processus n'est pas mis à jour automatiquement |
| Stockage local | JSON dans `%APPDATA%\RepoLaunch`, écriture atomique (fichier temporaire + rename) | Simple, lisible, pas de base de données nécessaire |
| Tests | Vitest (core et UI via `@angular/build:unit-test`), vrais dépôts Git temporaires pour le statut | Rapide ; teste le vrai comportement Git |

## 4. Stories techniques du MVP

Estimation en jours-homme (j). **Total ≈ 15 j.**
Definition of Done commune à toutes les stories :
- tests unitaires verts (couverture `core/` ≥ 80 %) ;
- `npm run lint` et `npm run typecheck` sans erreur ;
- aucun jeton dans les logs (test dédié quand la story touche à l'auth ou à Git) ;
- commentaires sur les choix non évidents ;
- `PROJET.md` mis à jour.

---

### ST-01 — Socle Electron + Angular, IPC typé, paramètres · US-36 · 1,5 j
**Résumé :**
- Initialiser le dépôt : Electron (main + preload, bundlés avec esbuild) et Angular 22 dans `ui/`.
- Fenêtre sécurisée.
- Contrat IPC typé.
- `SettingsStore` avec un dossier de clonage par défaut `%USERPROFILE%\RepoLaunch\projets`, modifiable via un sélecteur de dossier.

**Tâches :**
- [ ] `package.json` racine, scripts : `dev` (Angular + Electron), `build`, `test`, `lint`, `typecheck`, `dist`
- [ ] `main.ts` : `BrowserWindow` avec `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` ; CSP stricte ; blocage des navigations et `window.open`
- [ ] `shared/ipc-contract.ts`, `preload.ts` exposant `window.repolaunch`
- [ ] `core/store/jsonStore.ts` (écriture atomique) et `settingsStore.ts`
- [ ] UI : coquille de l'application (en-tête, zone principale), page Paramètres (dossier de clonage)
- [ ] Tests : `jsonStore` (atomicité, valeurs par défaut, fichier corrompu → valeurs par défaut et sauvegarde)

**Points d'attention :** les chemins Windows (espaces, accents) sont toujours passés entre guillemets ou en arguments séparés.
**DoD spécifique :** l'application démarre en dev (`npm run dev`) et le dossier choisi est conservé après redémarrage.

### ST-02 — Authentification GitHub App (Device Flow) et stockage chiffré · US-01, 02, 03 · 2 j
**Résumé :**
- `core/auth/deviceFlow.ts` :
  - demande du code ;
  - polling qui respecte `interval` et `slow_down` ;
  - gestion de `expired_token` et `access_denied`.
- `TokenService` :
  - conserve `access_token`, `refresh_token` et les dates d'expiration ;
  - fournit `getValidToken()`, qui rafraîchit le jeton s'il reste moins de 5 minutes ;
  - renvoie une erreur `AUTH_REQUIRED` en cas de 401 ou d'échec du refresh.
- `SecretStore` est implémenté par `safeStorage` dans le main.
- Le `Client ID` de la GitHub App est lu dans la configuration (`settings.json` ou variable `REPOLAUNCH_CLIENT_ID`). Ce n'est pas un secret.

**Tâches :**
- [ ] `deviceFlow.ts` avec `HttpClient` injecté, `tokenService.ts`, `secretStore.ts` (interface + implémentation Electron)
- [ ] IPC : `auth:start`, `auth:status`, `auth:cancel` ; événement `auth:code` (code + URL)
- [ ] UI : écran de connexion (bouton, code affiché en grand avec copie, attente, erreurs) ; ouverture de l'URL via `shell.openExternal`
- [ ] Récupération de l'utilisateur (`GET /user`) pour l'affichage
- [ ] Doc : procédure de création de la GitHub App (permissions *Contents: read*, *Metadata: read*, *Enable Device Flow*, installation sur ton compte)
- [ ] Tests : succès, `authorization_pending`, `slow_down` (intervalle +5 s), expiration, refus, refresh, refresh en échec → `AUTH_REQUIRED`, jeton jamais présent dans les erreurs sérialisées

**Points d'attention :**
- Les permissions se règlent côté GitHub App. US-03 est donc garantie par la configuration de l'App, et la doc l'explique.
- Le jeton ne transite jamais vers le renderer.

**Dépendance externe :** tu dois créer la GitHub App avant le test réel. Le développement se fait avec un faux client HTTP.

### ST-03 — Client GitHub et liste des projets · US-07, US-08 · 1,5 j
**Résumé :**
- `core/github/githubClient.ts` : `GET /user/repos?affiliation=owner&per_page=100` avec pagination (en-tête `Link`).
- Les réponses sont mappées vers `RepoSummary` : nom, description, langage, privé, archivé, fork, `pushed_at`, branche par défaut, `clone_url`.
- `ProjectService` fusionne la liste GitHub avec l'état local : cloné ou non (dossier `.git` présent), type détecté (via ST-05), état d'exécution (via ST-06).

**Tâches :**
- [ ] Client avec en-têtes `Accept: application/vnd.github+json` et `X-GitHub-Api-Version`, gestion 401 → `AUTH_REQUIRED`, 403 rate limit → message
- [ ] `ProjectService.list()` ; IPC `projects:list`, `projects:refresh`
- [ ] UI : liste en cartes (nom, description, langage, badge public/privé, date relative, type, état local/exécution), bouton Actualiser, état vide, erreurs
- [ ] Tests : pagination, mapping, fusion avec l'état local (fixtures)

**Point d'attention :** avec un jeton de GitHub App, `/user/repos` ne renvoie que les dépôts où l'App est installée. C'est le comportement voulu, et il est documenté.

### ST-04 — GitRunner et clone sans persistance du jeton · US-12 · 1 j
**Résumé :**
- `core/git/gitRunner.ts` exécute `git` avec un environnement d'authentification éphémère :
  - `GIT_CONFIG_COUNT=1` ;
  - `GIT_CONFIG_KEY_0=http.https://github.com/.extraheader` ;
  - `GIT_CONFIG_VALUE_0=AUTHORIZATION: basic <base64(x-access-token:TOKEN)>` ;
  - `GIT_TERMINAL_PROMPT=0`.
- La sortie est filtrée par un *redactor* qui masque le jeton et sa forme base64.
- `clone(repo, dest)` utilise l'URL sans identifiants.

**Tâches :**
- [ ] `gitRunner.ts`, `redact.ts`
- [ ] `clone()` avec un dossier de destination dérivé du nom du dépôt ; refus si le dossier existe et n'est pas le bon dépôt
- [ ] Tests :
  - clone d'un dépôt local (`file://`) ;
  - après le clone, `.git/config` ne contient ni le jeton ni `extraheader` ;
  - masquage du jeton dans la sortie ;
  - test d'intégration : le jeton est bien transmis à un faux serveur HTTP

**Point d'attention :** Git ≥ 2.31 est requis pour `GIT_CONFIG_COUNT`. Le contrôle de version est fait dans ST-08.

### ST-05 — Moteur de recettes, détection et plan · US-13, US-14 · 1,5 j
**Résumé :**
- L'interface `Recipe` expose :
  - `id` et `label` ;
  - `detect(dir) → DetectResult | null` ;
  - `prerequisites(dir) → Prereq[]` ;
  - `plan(dir) → Plan`, avec les étapes de préparation (`{label, cmd, cwd, skipIf?}`), les processus de lancement (`{name, cmd, kind: 'service' | 'terminal' | 'open'}`) et `openUrl: 'auto' | string | null`.
- Le `RecipeRegistry` est ordonné : custom > nodeDocker > nodeWeb > nodeCli > nodeLib > unsupported.
- Détection du gestionnaire de paquets d'après le fichier de verrouillage.
- `planHash` est un hash SHA-256 du plan, mémorisé dans `projects.json` dès que tu confirmes. US-14 ne redemande la confirmation que si le hash change.

**Tâches :**
- [ ] `recipes/types.ts`, `registry.ts`, `packageManager.ts`, `nodeVersion.ts` (`engines.node`, `.nvmrc`)
- [ ] Recette `unsupported` (retourne « Type de projet non supporté »)
- [ ] IPC `launch:plan` ; UI : boîte de dialogue du plan (type, prérequis, commandes, bouton Confirmer et lancer)
- [ ] Fixtures reproduisant les 10 dépôts (`package.json` réels, `docker-compose.yml`, `action.yml`, `ProjectVersion.txt`)
- [ ] Tests : chaque fixture reçoit le type attendu ; stabilité du `planHash`

### ST-06 — ProcessManager, pipeline de lancement, console et Stop · US-15, 17, 18, 19 · 2,5 j
**Résumé :**
- `LaunchPipeline` exécute les étapes dans l'ordre : clone si besoin → prérequis → préparation → lancement. Il émet `step:update` (état en cours / réussi / échoué) et s'arrête à la première erreur, en gardant le journal de l'étape.
- `ProcessManager` :
  - `start(projectId, proc)` ;
  - un tampon circulaire de logs par processus (5 000 lignes) ;
  - suppression des codes ANSI pour l'affichage ;
  - `stop(projectId)` par kill d'arbre ;
  - suivi des processus par projet, ce qui permet plusieurs projets en parallèle.
- Les processus `kind: 'terminal'` s'ouvrent dans une nouvelle fenêtre PowerShell détachée. Ils ne sont pas suivis par Stop : le terminal t'appartient.
- Détection de l'URL : première occurrence de `http://(localhost|127.0.0.1|[::1]):<port>` dans la sortie d'un processus `service`, puis `shell.openExternal`.
- Conflit de port : motifs `EADDRINUSE` et `address already in use`, convertis en message explicite.

**Tâches :**
- [ ] `processManager.ts`, `launchPipeline.ts`, `urlDetector.ts`, `portConflict.ts`
- [ ] IPC `launch:start`, `launch:stop`, `logs:get`, `logs:clear` ; événements `step:update`, `log:line`, `run:state`
- [ ] UI : panneau Détail projet (étapes avec icônes d'état, onglets de console par processus, Copier/Effacer, défilement auto, bouton Stop), badge « En cours » dans la liste
- [ ] Tests : ordre des étapes et arrêt sur échec ; Stop tue les enfants (test réel avec `node -e` qui lance un sous-processus) ; détection d'URL ; détection de conflit de port ; deux projets simultanés

**Point d'attention :** en mode dev, les processus enfants sont tués si Electron plante. La fermeture propre de l'application est traitée par US-20, hors MVP.

### ST-07 — Recettes Node : CLI, bibliothèque/Action, Web · US-22, 23, 24 · 1,5 j
**Résumé :**
- **nodeCli** (`bin` présent) :
  - préparation : `npm ci` (selon le gestionnaire de paquets) puis `npm run build` si ce script existe ;
  - lancement : terminal PowerShell (`powershell -NoExit -Command <script>`). Le script définit une fonction par entrée de `bin` (`function flakeradar { node "<abs>\dist\cli.js" @args }`), puis exécute `<bin> --help`. Rien n'est installé globalement.
- **nodeLib** (ni `bin`, ni `start`/`dev`, ou présence d'`action.yml`) :
  - préparation : installation, `build` et `test` (s'ils existent) ;
  - lancement : terminal PowerShell ouvert dans le projet.
- **nodeWeb** (script `dev` ou `start` et un framework parmi next, vite, astro, @11ty/eleventy, @angular/core, nuxt, svelte, remix ou react-scripts) :
  - copie de `.env.example` vers `.env` si absent ;
  - installation ;
  - lancement de `dev` (sinon `start`) en `service` ;
  - ouverture de l'URL en `openUrl: 'auto'`.

**Tâches :**
- [ ] 3 recettes et la génération du script PowerShell (échappement des guillemets simples, chemins absolus)
- [ ] `skipIf` pour US-16 hors MVP : non implémenté, mais le champ est prévu dans le type
- [ ] Tests : plans générés pour FlakeRadar, specreview (bin `dist/src/cli.js`), tokenscope, agentgate, Portfolio (fixture Astro) ; échappement PowerShell

**Point d'attention :** le dépôt Portfolio est privé et je ne vois pas son contenu. La fixture suppose un site Node avec un script `dev`. **[Hypothèse]** à confirmer lors de la recette.

### ST-08 — Prérequis : détection et installation via winget · US-27 · 1,5 j
**Résumé :**
- `PrereqChecker` vérifie :
  - Git (`git --version` ≥ 2.31) ;
  - Node (`node --version`, conforme à `engines`) ;
  - Docker (`docker --version`, puis `docker info` pour le démon) ;
  - winget (`winget --version`).
- `Installer` lance `winget install --id <ID> -e --silent --accept-source-agreements --accept-package-agreements`. Identifiants : `Git.Git`, `OpenJS.NodeJS.LTS`, `Docker.DockerDesktop`.
- Après installation, le PATH est relu depuis le registre (`HKLM\...\Environment` et `HKCU\Environment`) et injecté dans l'environnement des processus suivants.
- Étape du pipeline « Prérequis » : liste des manquants → demande de confirmation à l'UI (IPC `prereq:confirm`, avec raison et commande) → installation → re-vérification.

**Tâches :**
- [ ] `prereqs.ts`, `winget.ts`, `windowsPath.ts`
- [ ] UI : boîte de dialogue de confirmation par prérequis (ce qui manque, pourquoi, commande exécutée), lien d'installation manuelle si refus ou échec
- [ ] Tests : parsing des versions, comparaison semver, décisions (manquant, version trop ancienne, OK), construction des commandes winget, refus → arrêt du pipeline

**Points d'attention :**
- Si une version de Node est installée mais incompatible, l'application propose d'installer la LTS. **[Hypothèse]** Pas de gestion multi-versions (nvm) dans le MVP. Tous tes projets demandent Node ≥ 20 ou ≥ 22, donc la LTS couvre tout.
- winget peut déclencher une fenêtre UAC. C'est normal, et l'avertissement vient de ST-11.

### ST-09 — Statut de mise à jour et vérification · US-30, US-31 · 1,5 j
**Résumé :**
- `UpdateChecker.check(project)` :
  1. `git fetch --quiet --prune origin`, avec l'auth éphémère de ST-04 ;
  2. `git status --porcelain=v2 --branch` ;
  3. parsing de `# branch.ab +A -B`, de l'absence d'upstream et des lignes modifiées.
- Statuts : `notCloned`, `upToDate`, `behind(n)`, `ahead(n)`, `dirty`, `diverged`, cumulables. `error` en cas d'échec réseau.
- Vérification de tous les projets clonés au démarrage (concurrence limitée à 4) et à la demande (global ou par projet). Ne touche pas aux processus en cours.

**Tâches :**
- [ ] `statusParser.ts`, `updateChecker.ts` ; IPC `status:checkAll`, `status:check`, événement `status:update`
- [ ] UI : badges colorés avec info-bulle, bouton « Vérifier » global et par projet, indicateur de vérification en cours
- [ ] Tests avec de vrais dépôts temporaires (origine *bare* + clone) : à jour, en retard de 2, en avance de 1, divergé, modifs locales, absence d'upstream

### ST-10 — Notification des nouveautés et mise à jour fast-forward · US-32, US-33 · 1 j
**Résumé :**
- Après chaque vérification globale, comparer le SHA distant (`git rev-parse @{u}`) au SHA mémorisé lors de la vérification précédente (`projects.json`).
- Les projets dont le SHA a changé et qui sont en retard donnent **une** notification groupée (`Notifier` → `new Notification()` d'Electron, `appUserModelId` défini). Un clic sur la notification met la fenêtre au premier plan.
- `pull` : refusé si `dirty` ou `diverged`, avec explication. Sinon `git pull --ff-only`, puis nouvelle vérification.

**Tâches :**
- [ ] `newsDiff.ts`, `notifier.ts` (interface + Electron), `pull()` dans gitRunner ; IPC `git:pull`
- [ ] UI : bouton « Mettre à jour » visible si en retard, message de refus
- [ ] Tests : notification groupée (2 projets), pas de notification au premier passage (aucun SHA de référence), pas de doublon si rien n'a changé, refus du pull si modifications locales (fichiers intacts), pull ff réussi

### ST-11 — Recette Web Node + Docker et avertissements · US-25, US-28 · 2 j
**Résumé :**
- **Recette nodeDocker** (`package.json` et `docker-compose.yml` / `compose.yml`). Préparation :
  1. copie de `.env.example` vers `.env` si absent ;
  2. vérification que le démon Docker tourne (sinon démarrage de `Docker Desktop.exe` et attente de `docker info`, au plus 120 s) ;
  3. `docker compose up -d --wait` (attend les *healthchecks*) ;
  4. installation des dépendances ;
  5. script `dev:setup` ou `setup` **au premier lancement seulement** (drapeau `setupDone` dans `projects.json`).
- Lancement : `dev` (sinon `start`) et `worker` s'il existe, chacun en `service`. Ouverture de l'URL.
- Stop arrête l'application et le worker. Les conteneurs restent démarrés.
- Prérequis marqués « lourds » (`heavy: { admin, reboot, sizeMb }`) : Docker Desktop. La confirmation affiche ces avertissements.
- Reprise après redémarrage : chaque étape vérifie son état. Relancer le projet reprend donc naturellement après l'installation.

**Tâches :**
- [ ] `nodeDocker.ts`, `dockerDaemon.ts`, drapeau `setupDone`
- [ ] UI : avertissements des installations lourdes dans la boîte de dialogue de confirmation
- [ ] Tests : plan de Voxtrait (fixture fidèle : scripts `dev`, `worker`, `dev:setup`), setup joué une seule fois, logique d'attente du démon avec un faux `CommandExecutor`

**Ambiguïté signalée (non bloquante) :** après une mise à jour qui ajoute des migrations Prisma, le setup n'est pas rejoué automatiquement. Contournement dans le MVP : commandes personnalisées (ST-12). À trancher plus tard, par exemple avec un bouton « Rejouer la mise en place ».

### ST-12 — Commandes personnalisées · US-34 · 1 j
**Résumé :**
- Recette `custom` prioritaire, construite à partir de `projects.json[repo].custom = { prepare: string[], run: {name, cmd}[], openUrl?: string }`.
- Pour un projet `unsupported`, l'UI propose le formulaire. L'enregistrement réinitialise `planHash`, donc le plan est reconfirmé.

**Tâches :**
- [ ] `custom.ts`, validation (commandes non vides, au moins un processus de lancement, URL `http(s)://localhost` ou `127.0.0.1` uniquement)
- [ ] UI : formulaire (listes éditables de préparation et de lancement, URL optionnelle)
- [ ] Tests : priorité sur la détection automatique, persistance, validation

---

## 5. Ordre de développement

ST-01 → ST-02 → ST-03 → ST-04 → ST-05 → ST-06 → ST-07 → ST-08 → ST-09 → ST-10 → ST-11 → ST-12

## 6. Limites de l'environnement de développement

- Le développement et les tests automatisés tournent dans un environnement Linux. Toute la logique `core/` y est testée : Git réel, processus réels, recettes, parsing, auth avec faux serveur.
- Ce qui ne peut être vérifié que sur ton Windows : winget, PowerShell, DPAPI, notifications, Docker Desktop, et l'installateur `.exe`. Ces parties sont isolées derrière des interfaces, avec des implémentations Windows courtes.
- La recette finale se fait sur ton PC :
  - toi : `npm install` puis `npm run dev`, ou `npm run dist` pour générer l'installateur ;
  - moi, si tu connectes un dossier de ton PC à cette conversation.
