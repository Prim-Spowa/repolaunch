# 06 — Documentation : RepoLaunch v0.1.0 (MVP)

Sources :
- [Cahier des charges](02-cahier-des-charges.md)
- [User stories](03-user-stories.md)
- [Stories techniques](04-stories-techniques.md)
- code dans `electron/`, `shared/`, `ui/`

---

# Partie 1 — Documentation utilisateur

## Objectif

RepoLaunch affiche tous tes dépôts GitHub (publics et privés). Un clic sur **Lancer** fait tourner un projet sur ton PC Windows. L'application s'occupe de tout :
- clone ;
- outils manquants ;
- dépendances et build ;
- fichier `.env` et infrastructure Docker ;
- démarrage.

Elle t'indique aussi quels projets sont **à jour** par rapport à GitHub, et te prévient par une notification Windows quand l'un d'eux a reçu de nouveaux commits.

## Créer la GitHub App

À faire une seule fois, en 5 minutes. RepoLaunch se connecte à GitHub via **ta propre GitHub App**, en lecture seule. Aucun mot de passe et aucun secret ne sont stockés dans l'application.

1. Ouvre GitHub → **Settings** → **Developer settings** → **GitHub Apps** → **New GitHub App**.
2. Remplis :
   - **GitHub App name** : `RepoLaunch-<ton pseudo>` (le nom doit être unique sur GitHub) ;
   - **Homepage URL** : `https://github.com/Prim-Spowa/RepoLaunch` (n'importe quelle URL convient) ;
   - **Callback URL** : laisse vide ;
   - coche **Enable Device Flow** ;
   - **Webhook** : décoche **Active**.
3. **Permissions → Repository permissions** :
   - **Contents** : *Read-only* ;
   - **Metadata** : *Read-only* (obligatoire, déjà sélectionné) ;
   - rien d'autre.
4. **Where can this GitHub App be installed?** : *Only on this account*. Clique sur **Create GitHub App**.
5. Sur la page de l'App, copie le **Client ID** (il commence par `Iv`). Ne génère **pas** de *client secret* : il est inutile.
6. Menu de gauche **Install App** → **Install** sur ton compte → **All repositories** (ou une sélection).

> Les dépôts visibles dans RepoLaunch sont ceux où l'App est installée. Pour en ajouter ou en retirer :
> Paramètres de RepoLaunch → **Gérer les dépôts autorisés**.

## Première connexion

1. Lance RepoLaunch et colle le **Client ID**, puis clique sur **Enregistrer**.
2. Clique sur **Se connecter avec GitHub**. Un code (ex. `WDJB-MJHT`) s'affiche et la page GitHub s'ouvre dans ton navigateur.
3. Saisis le code sur GitHub, puis clique sur **Authorize**.
4. RepoLaunch passe automatiquement à la liste de tes projets.

La session est conservée d'un démarrage à l'autre. Le jeton est chiffré par Windows et se renouvelle seul (il expire toutes les 8 h). Si ton accès est révoqué sur GitHub, l'écran de connexion réapparaît.

## La liste des projets

Chaque carte affiche :
- le nom, la description, le langage et la date du dernier push ;
- le badge **Privé** ou **Archivé** s'il y a lieu ;
- le **type détecté** (une fois le projet cloné) et le **statut**.

| Statut | Signification |
|---|---|
| À jour | Ta copie correspond à GitHub |
| En retard de N commits | De nouveaux commits existent sur GitHub |
| N commits non poussés | Tu as des commits locaux absents de GitHub |
| Modifications locales | Des fichiers sont modifiés et pas commités |
| Divergé | Retard et avance en même temps |
| Non cloné | Le projet n'est pas encore sur ton PC |

Le point coloré devant le nom indique l'état d'exécution :
- gris : arrêté ;
- bleu : en préparation ;
- vert : en cours ;
- rouge : échec.

## Lancer un projet

1. Sélectionne le projet, puis clique sur **▶ Lancer**.
2. **Lors du premier lancement**, une fenêtre récapitule ce qui va être exécuté : prérequis, commandes de préparation, commandes de lancement. Clique sur **Confirmer et lancer**. Cette fenêtre ne réapparaît que si le plan change.
3. S'il manque un outil (Git, Node.js, Docker Desktop), RepoLaunch te demande l'autorisation de l'installer via winget. Il te prévient si l'installation demande les droits administrateur ou un redémarrage.
4. Les étapes s'affichent avec leur état (✓ réussie, – sautée, ✕ échouée). Les journaux apparaissent dans les onglets de console.

| Type de projet | Résultat |
|---|---|
| CLI Node (FlakeRadar, PRAtlas, mcp-gen, specreview, testpilot-local, tokenscope) | Un terminal PowerShell s'ouvre dans le projet avec la commande prête (ex. `flakeradar --help`). Rien n'est installé globalement. |
| GitHub Action Node (agentgate) | Installation, build et tests, puis un terminal PowerShell s'ouvre dans le projet. |
| Web Node (Portfolio) | Le serveur de dev démarre et ton navigateur s'ouvre sur l'adresse locale. |
| Web Node + Docker (Voxtrait) | Création du `.env`, démarrage de Docker Desktop et des services, `dev:setup` au premier lancement seulement, puis l'application et le worker (une console chacun), et ouverture du navigateur. |
| Unity (PixTech) | Reconnu, mais pas encore lancé automatiquement : voir les limitations. |

**Stop** (■) arrête le projet et tous ses sous-processus. Les conteneurs Docker restent démarrés pour le prochain lancement. Le terminal PowerShell d'une CLI t'appartient : ferme-le toi-même.

Plusieurs projets peuvent tourner en même temps. Si deux projets veulent le même port, l'étape **Lancement** passe en échec avec un message qui le dit.

## Rechercher, ouvrir dans VS Code (v0.3)

- **Recherche :** la barre au-dessus de la liste filtre les projets sur le nom, la description, le langage ou le type, sans tenir compte des majuscules ni des accents. Tous les mots tapés doivent correspondre. **Ctrl+K** place le curseur dans la barre, **Échap** la vide.
- **⌨ VS Code**, à côté de Lancer : ouvre le **dossier de lancement** du projet dans VS Code, c'est-à-dire le sous-dossier « Lancé depuis » s'il y en a un, sinon la racine. Le bouton est grisé tant que le projet n'est pas cloné. Si VS Code est absent, un message propose de l'installer depuis le panneau Outils.

## Panneau Outils (v0.3)

**🛠 Outils**, dans la barre du haut, affiche pour Git, Node.js (avec la version de npm), Docker Desktop et VS Code :
- la version installée ;
- l'état : **À jour**, **Mise à jour : x.y.z**, **Non installé**, ou **inconnue** si winget est absent ;
- les **projets concernés** : chaque projet cloné qui en a besoin, avec sa version demandée (ex. `>=20`). ✓ ou ✕ indique s'il reste compatible avec la version disponible.

Le bouton **Mettre à jour vers x.y.z** (ou **Installer**) ouvre une confirmation qui :
- rappelle la commande winget ;
- signale les projets qui deviendraient **incompatibles** ;
- reste **bloquée tant qu'un projet concerné tourne**. Arrête-le d'abord.

Windows peut afficher sa fenêtre d'autorisation : c'est à toi de l'accepter. Les versions sont relues après la mise à jour.

## Exécutable (v0.3)

Double-clique sur **`creer-executable.cmd`** dans le dossier du projet. Il compile RepoLaunch et produit `release\RepoLaunch-Setup-0.6.0.exe`, puis ouvre le dossier `release`.

Lance ce Setup pour installer RepoLaunch :
- installation pour ton seul compte, sans droits administrateur ;
- dossier d'installation modifiable ;
- raccourcis **Bureau** et **menu Démarrer**, avec l'icône RepoLaunch ;
- désinstallation depuis *Paramètres Windows → Applications*.

La version installée reprend ta session, ton Client ID et tes réglages : ils sont rangés dans `%APPDATA%\RepoLaunch`.

> L'exécutable n'est pas signé numériquement. Au premier lancement, Windows SmartScreen peut afficher « Windows a protégé votre ordinateur » : clique sur *Informations complémentaires* → *Exécuter quand même*.

## Dossiers d'un projet (v0.2)

Le détail d'un projet affiche deux lignes :
- **Emplacement** : où le projet est (ou sera) cloné. Avant le premier lancement, **Emplacement…** permet de choisir un autre dossier : un dossier vide ou inexistant, ou un clone existant de ce même dépôt, qui est alors réutilisé. Déplacer un projet déjà cloné n'est pas pris en charge.
- **Lancé depuis** : le dossier du projet où la détection, l'installation et le lancement ont lieu. Par défaut, c'est la racine. **Changer…** permet de choisir un sous-dossier, par exemple `frontend/` dans un dépôt qui contient plusieurs applications. Le plan de lancement est alors redemandé. La vérification et la mise à jour Git portent toujours sur tout le dépôt.

Le dépôt **RepoLaunch** lui-même apparaît avec la mention « Cette application ». Son bouton **Lancer** est grisé, car il ne peut pas se relancer lui-même ; la vérification et la mise à jour restent disponibles.

## Mettre à jour le portfolio (v0.2)

1. Sur chaque projet à montrer, coche **Afficher dans le portfolio** : la carte affiche alors le repère « Portfolio ».
2. Clique sur **⇪ Mettre à jour le portfolio** dans la barre du haut. Un aperçu liste :
   - les projets **ajoutés** ;
   - ceux **complétés** (champs manquants remplis) ;
   - ceux **retirés** (décochés) ;
   - les entrées **conservées telles quelles**, c'est-à-dire sans dépôt GitHub correspondant.
3. Clique sur **Mettre à jour et publier**. RepoLaunch met d'abord le clone du Portfolio à jour (il doit être sur la branche principale), réécrit `src/data/projects.json` en gardant ton format (tabulations, fins de ligne Windows, listes de technologies sur une ligne) et copie les logos des projets (`assets/logo.svg` de chaque dépôt) dans `public/logos/`.
4. Il commite ensuite uniquement ces fichiers et les pousse directement sur la branche principale du Portfolio. S'il n'y a rien à changer, rien n'est poussé.

Contenu généré pour chaque projet :

| Champ | Source |
|---|---|
| `id` | nom du dépôt, en minuscules |
| `titre` | nom du dépôt |
| `description` | description GitHub |
| `technologies` | langage principal et *topics* du dépôt |
| `lien` | champ *Website* du dépôt s'il est rempli, sinon l'URL GitHub (rien pour un dépôt privé sans site) |

**Les champs déjà présents dans le fichier ne sont jamais écrasés.** Un titre retouché ou une `categorie` ajoutée à la main sont conservés. Pour reprendre la valeur GitHub d'un champ, supprime-le du fichier puis relance la mise à jour.

Le dépôt nommé « Portfolio » et le fichier `src/data/projects.json` sont trouvés automatiquement. Tu peux en choisir d'autres dans Paramètres → **Portfolio**.

> Le fichier est écrit dans le clone du Portfolio **connu de RepoLaunch**. Pour que ce soit ta copie de travail (ex. `D:\Portfolio`), choisis-la avec **Emplacement…** sur le projet Portfolio avant qu'il soit cloné par RepoLaunch.

## Vérifier et mettre à jour

- La vérification de tous les projets clonés se fait **au démarrage** de l'application et via **⟳ Vérifier les mises à jour**. Le bouton **Vérifier** d'un projet ne vérifie que celui-ci.
- Quand des projets ont reçu de nouveaux commits depuis la vérification précédente, **une notification Windows** les liste. Un clic sur la notification ouvre RepoLaunch.
- **⇣ Mettre à jour** apparaît sur un projet en retard. La mise à jour est **refusée**, sans rien modifier, si tu as des modifications locales ou si les branches ont divergé.

## Projet non reconnu : commandes personnalisées

Si le type n'est pas reconnu, RepoLaunch l'indique et ouvre le formulaire **Commandes**. Tu peux aussi l'ouvrir à tout moment pour remplacer les commandes détectées.
- **Préparation** : une commande par ligne, exécutées dans l'ordre (ex. `pip install -r requirements.txt`).
- **Lancement** : une ou plusieurs commandes (5 au maximum), chacune dans sa console.
- **Adresse à ouvrir** (facultatif) : une adresse locale (`http://localhost:…`). Sans adresse, RepoLaunch la repère dans les journaux.

Les commandes sont mémorisées pour ce projet. **Revenir à la détection automatique** les supprime.

## Paramètres

- **Dossier de clonage** : par défaut `%USERPROFILE%\RepoLaunch\projets`. Les projets déjà clonés restent reconnus à leur emplacement.
- **Notifications** : activer ou désactiver la notification Windows.
- **GitHub App** : modifier le Client ID ; lien **Gérer les dépôts autorisés**.
- **Se déconnecter** : supprime le jeton du PC. Les projets clonés restent sur le disque.

## Limitations connues (v0.1.0)

- **Windows uniquement.**
- **Unity (PixTech)** : la version (2020.3.32f1) est détectée, mais l'ouverture automatique viendra dans une prochaine version. En attendant, utilise les commandes personnalisées.
- **FFmpeg (Voxtrait)** n'est pas détecté. Installe-le une fois (`winget install --id Gyan.FFmpeg -e`) ou ajoute la commande dans les commandes personnalisées.
- **Migrations Voxtrait** : `dev:setup` n'est joué qu'au premier lancement. Si une mise à jour ajoute des migrations Prisma, ajoute `npm run prisma:migrate` dans les commandes personnalisées, ou lance-la dans un terminal.
- **Une seule version de Node.js** est gérée (la LTS installée par winget), sans nvm. Tous tes projets actuels demandent Node ≥ 20 ou ≥ 22 : la LTS convient.
- **pnpm / yarn** : reconnus, mais RepoLaunch ne les installe pas (`corepack enable`).
- Lecture seule : aucun push, aucune création de dépôt. Pas de dépôts d'organisation ni de favoris, pas de multi-comptes.
- Hors ligne : la liste n'est pas conservée entre deux démarrages (US-11, prévue plus tard).
- Pas encore de recherche ni de filtres dans la liste (US-09, prévue plus tard).

## FAQ

**La liste est vide.** La GitHub App n'est sans doute installée sur aucun dépôt. Ouvre Paramètres → *Gérer les dépôts autorisés* → choisis tes dépôts.

**« GitHub a refusé la demande de code ».** Le Client ID est faux ou **Enable Device Flow** n'est pas coché dans la GitHub App.

**Docker Desktop vient d'être installé mais le lancement échoue.** Redémarre le PC si Windows le demande, ouvre Docker Desktop une fois pour accepter ses conditions, puis relance le projet : la préparation reprend où elle s'était arrêtée.

**Le navigateur ne s'ouvre pas.** RepoLaunch ouvre la première adresse `http://localhost:…` affichée par le serveur. Si ton serveur n'en affiche pas, indique l'adresse dans les commandes personnalisées.

**Je veux revoir le plan de lancement.** Il est redemandé automatiquement quand les commandes changent. Modifier puis enregistrer les commandes personnalisées le redemande aussi.

**Où sont stockées mes données ?** Dans `%APPDATA%\RepoLaunch` :
- `settings.json` ;
- `projects.json` ;
- `auth.bin`, le jeton chiffré, lisible uniquement par ta session Windows.

---

# Partie 2 — Documentation technique

## Architecture

```
Renderer (Angular 22, sandboxé)  ──window.repolaunch──▶  preload.ts (contextBridge)
                                                             │ ipcRenderer.invoke('rl:<canal>')
                                                             ▼
main.ts ── ipc/handlers.ts (validation + enveloppe {ok,value}|{ok,error})
   │
   ├─ AuthController ── DeviceFlow ── TokenService ── SafeStorageSecretStore (DPAPI)
   ├─ ProjectService ── GitHubClient (API REST)
   │        ├─ LaunchPipeline ── GitRunner · PrereqService · DockerDaemon · recettes · ProcessManager · TerminalLauncher
   │        └─ UpdateChecker ── GitRunner
   └─ Stores JSON (settings.json, projects.json)
```

Principes :
- `electron/core/` **n'importe jamais `electron`**. Toutes les dépendances système passent par des interfaces injectées :
  - `CommandExecutor` (exécution de commandes) ;
  - `SecretStore` (stockage des jetons) ;
  - `HttpClient` (appels réseau) ;
  - `Notifier` (notifications) ;
  - `TerminalLauncher` (terminal PowerShell) ;
  - `LaunchUi` (confirmations).

  Les implémentations Electron/Windows sont dans `electron/adapters.ts`, `core/runner/terminal.ts` et `core/prereqs/docker.ts`.
- Le renderer ne voit **que** l'API de `shared/ipc-contract.ts`. Les erreurs traversent l'IPC sous forme `{ code, message }`.

## Composants

| Module | Rôle | Stories |
|---|---|---|
| `core/store/` | `JsonStore` (écriture atomique, sérialisée, récupération d'un fichier corrompu), `SettingsStore`, `ProjectStore` | ST-01, US-36 |
| `core/auth/` | `DeviceFlow` (code, polling `interval`/`slow_down`, refresh sans secret), `TokenService` (refresh anticipé de 5 min, dédupliqué), `AuthController` | ST-02, US-01/02/03 (+ US-04) |
| `core/github/githubClient.ts` | `GET /user`, `GET /user/repos?affiliation=owner` paginé (`Link`), 401 → invalidation, limite d'appels | ST-03, US-07 |
| `core/git/` | `GitRunner` : jeton via `GIT_CONFIG_COUNT` + `http.https://github.com/.extraheader`, `credential.helper` neutralisé, `Redactor` | ST-04, US-12 |
| `core/recipes/` | `Recipe` (`detect`/`plan`), registre ordonné `node-docker > node-cli > node-web > node-lib > unity > unsupported`, `planHash`, script PowerShell | ST-05/07/11/12 |
| `core/prereqs/` | `PrereqService` (Git ≥ 2.31, Node selon `engines`/`.nvmrc`, Docker ; winget install/upgrade ; PATH relu depuis le registre), `DockerDaemon` | ST-08, ST-11 |
| `core/runner/` | `ProcessManager` (spawn shell, logs bornés, kill d'arbre), `LaunchPipeline`, détection d'URL et de conflit de port, `WindowsTerminalLauncher` | ST-06 |
| `core/status/` | `parseStatus` (porcelain v2), `UpdateChecker` (fetch, statut, pull `--ff-only` gardé), `newsSince` | ST-09/10 |
| `core/projectService.ts` | Façade : liste fusionnée, lancement, `checkAll` (dédupliqué, notification groupée), commandes personnalisées validées | ST-03/10/12 |
| `ipc/` | `createHandlers` (validation des arguments), `PromptBroker` (confirmations, « non » par défaut), `LogBatcher` (100 ms) | ST-01/06 |
| `ui/src/app/` | `AppStore` (signals), `Login`, `ProjectList`, `ProjectDetail`, `PromptDialog`, `CustomDialog`, `SettingsPanel` ; `mock-api.ts` hors Electron | toutes |

## Données

`%APPDATA%\RepoLaunch\settings.json`

```json
{ "cloneDir": "C:\\Users\\ali\\RepoLaunch\\projets", "notifications": true, "githubClientId": "Iv23li…" }
```

`%APPDATA%\RepoLaunch\projects.json` : clé `owner/name`.

```json
{ "projects": { "Prim-Spowa/Voxtrait": {
  "localPath": "C:\\…\\Voxtrait", "planHash": "<sha256>", "setupDone": true,
  "lastRemoteSha": "<sha>", "custom": { "prepare": [], "run": [{ "name": "app", "command": "…" }], "openUrl": "http://localhost:3000" }
} } }
```

`auth.bin` contient `{ accessToken, refreshToken, expiresAt, refreshExpiresAt }`, chiffré par `safeStorage.encryptStringAsync`. Si le chiffrement n'est pas disponible, la session reste en mémoire et rien n'est écrit.

## API IPC

Tous les canaux sont listés dans `INVOKE_CHANNELS` (`shared/ipc-contract.ts`). Un test vérifie que les handlers couvrent exactement le contrat.

| Canal | Entrée | Sortie |
|---|---|---|
| `auth.state` / `start` / `cancel` / `logout` | — | `AuthState` |
| `projects.list` / `refresh` | — | `ProjectView[]` |
| `projects.launch` / `stop` | id | — (erreurs : `UNSUPPORTED`, `ALREADY_RUNNING`, `PREREQ_REFUSED`, `STEP_FAILED`, `CANCELLED`…) |
| `projects.logs` / `clearLogs` | id, console ? | `Record<console, LogLine[]>` |
| `projects.checkAll` / `check` / `pull` | (id) | `ProjectStatus` (`PULL_REFUSED`) |
| `projects.getCustom` / `setCustom` / `clearCustom` | id, `CustomCommands` | `CustomCommands` (`INVALID_INPUT`) |
| `settings.*` | selon la méthode | `Settings` |
| `prompt.respond` | id, booléen | — |

Événements main → UI :
- `auth:changed`, `auth:error` ;
- `launch:progress` ;
- `log:lines` (envoyés par lots) ;
- `run:state`, `status:update` ;
- `prompt:request` ;
- `projects:changed`.

## Dépendances

- **Exécution :** `semver` (comparaison des versions), `tree-kill` (`taskkill /T /F` sous Windows).
- **Build :** Electron 45, esbuild (main + preload en CJS), Angular 22 (`@angular/build`), electron-builder 26 (NSIS).
- **Tests :** Vitest 5 (+ couverture v8). Angular utilise Vitest via `ng test`.
- **Système, chez l'utilisateur :** Git ≥ 2.31, winget (App Installer), PowerShell 5+.

## Lancer les tests

```powershell
npm test            # 176 tests du cœur : vrais dépôts git temporaires, vrais processus Node, faux serveur HTTP
npm run coverage    # seuil 80 % des lignes sur electron/core (actuel : ~96 % des lignes, 93,5 % des instructions)
npm run test:ui     # 6 tests de l'interface avec l'API simulée
npm run typecheck
```

`test/fixtures.ts` reproduit la structure des 10 dépôts réels. Ajoute une fixture pour chaque nouveau type de projet.

**Démo de l'interface sans Electron :** `cd ui` puis `npm start`, puis ouvre `http://localhost:4200`. Ajoute `#plan`, `#installation` ou `#connexion` à l'URL pour voir les boîtes de dialogue.

**Test de fumée de l'application réelle :** `npm start`. Sous Linux, utilise `xvfb-run` et `--no-sandbox`. L'interface se pilote via `--remote-debugging-port`.

## Ajouter un type de projet (ex. Angular, Spring Boot, Python)

1. Crée une recette dans `core/recipes/` en implémentant `Recipe` : `detect` (fichiers marqueurs), puis `plan` avec prérequis, étapes et processus.
2. Si un nouvel outil est requis, ajoute-le à `PREREQS` (`core/prereqs/prereqs.ts`) avec son identifiant winget, et au type `PrereqId` (`shared/types.ts`).
3. Insère la recette dans `RECIPES` (`core/recipes/registry.ts`) **à la bonne priorité** : avant `node-web` si un projet Angular doit être distingué.
4. Ajoute une fixture et des tests dans `recipes.test.ts` et `launchPipeline.test.ts`.

Une recette ne change pas le cœur. Seul le plan affiché à l'utilisateur change, ce qui redemande la confirmation.

## Points de vigilance

- **Sécurité du jeton :** ne jamais passer le jeton dans une URL, un argument de ligne de commande ou un log. Toute nouvelle commande Git authentifiée passe par `GitRunner.run(…, { auth: true })`.
- **Nouveaux canaux IPC :** ajoute-les à `INVOKE_CHANNELS` et valide **chaque** argument dans `handlers.ts`. Le renderer n'est pas de confiance.
- **Commandes shell :** seules les recettes et l'utilisateur fournissent des commandes. Ne jamais construire une commande à partir de données venant de GitHub (descriptions, noms de branches…). Les noms de `bin` sont filtrés (`SAFE_COMMAND_NAME`) et les chemins échappés (`psQuote`, `-EncodedCommand`).
- **`planHash`** couvre recette, étapes, processus et URL. Toute modification d'une recette redemande la confirmation : c'est voulu.
- **Arrêt :** le pipeline s'arrête via `LaunchPipeline.stop` (drapeau d'annulation), jamais par `ProcessManager.stop` seul pendant une préparation.
- **PATH :** après une installation winget, seuls les processus lancés par RepoLaunch voient le nouveau PATH (`PrereqService.env()`). L'application elle-même n'a pas besoin de redémarrer.
- **API Electron :** `safeStorage` utilise l'API asynchrone (l'API synchrone est dépréciée en Electron 45). Surveiller les dépréciations à chaque montée de version.
- **Non testé automatiquement :**
  - les adaptateurs Windows (DPAPI, notifications, PowerShell, winget, Docker Desktop) ;
  - l'installateur NSIS (`npm run dist` à lancer sous Windows ; il échoue sous wine dans un conteneur Linux).

## Zones encore floues

- Structure exacte du dépôt privé **Portfolio** (supposé : site Node avec un script `dev`), à confirmer en recette.
- Rejouer la mise en place (migrations) après une mise à jour de Voxtrait : à trancher (bouton « Rejouer la mise en place » ?).
- Ouverture d'Unity via Unity Hub (US-26) : CLI Unity Hub et installation de l'éditeur à étudier.

## Traçabilité

| User story | Story technique | Code principal |
|---|---|---|
| US-01/02/03 (+04) | ST-02 | `core/auth/*`, `adapters.ts`, `ui/src/app/login.ts` |
| US-07/08 | ST-03 | `core/github/githubClient.ts`, `core/projectService.ts`, `project-list.ts` |
| US-12 | ST-04 | `core/git/gitRunner.ts` |
| US-13/14 | ST-05 | `core/recipes/*`, `prompt-dialog.ts` |
| US-15/17/18/19 | ST-06 | `core/runner/*`, `project-detail.ts` |
| US-22/23/24 | ST-07 | `core/recipes/nodeRecipes.ts` |
| US-27 | ST-08 | `core/prereqs/prereqs.ts` |
| US-30/31 | ST-09 | `core/status/*` |
| US-32/33 | ST-10 | `core/projectService.ts`, `core/status/updateChecker.ts`, `adapters.ts` |
| US-25/28 | ST-11 | `core/recipes/nodeRecipes.ts`, `core/prereqs/docker.ts` |
| US-34 | ST-12 | `core/recipes/registry.ts`, `core/projectService.ts`, `custom-dialog.ts` |
| US-36 | ST-01 | `core/store/settingsStore.ts`, `settings-panel.ts` |
