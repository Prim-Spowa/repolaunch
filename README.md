<p align="center">
  <img src="assets/logo.svg" alt="Logo RepoLaunch" width="96" height="96">
</p>

# RepoLaunch

Application Windows qui relie ton compte GitHub, liste tes dépôts et **lance n'importe quel projet en un clic** :
clone, prérequis, dépendances, build, infrastructure Docker, puis démarrage, avec console de logs et bouton Stop.
Elle signale aussi les projets **à jour** ou **en retard** sur GitHub, avec une notification Windows.

> Statut : **MVP** (v0.1.0). Voir `PROJET.md` et `docs/`.

## Types de projets reconnus

| Type | Exemple | Ce que fait « Lancer » |
|---|---|---|
| CLI Node (`bin`) | FlakeRadar, mcp-gen… | `npm ci` → `build` → terminal PowerShell avec la commande prête (`flakeradar --help`) |
| GitHub Action / bibliothèque Node | agentgate | `npm ci` → `build` → `test` → terminal PowerShell |
| Web Node (`dev`/`start`) | Portfolio | `.env` → `npm ci` → `npm run dev` → navigateur ouvert sur l'URL locale |
| Web Node + Docker | Voxtrait | `.env` → Docker Desktop → `docker compose up -d --wait` → `npm ci` → `dev:setup` (1re fois) → `dev` + `worker` |
| Jeu Godot 4 (`project.godot`) | Runic | Godot téléchargé si besoin → import des ressources → jeu |
| Unity | PixTech | Reconnu ; ouverture automatique prévue dans une prochaine version |
| Autre | — | Commandes personnalisées mémorisées par projet |

## Prérequis

- Windows 10 (21H2+) ou 11, 64 bits.
- Pour développer : **Node.js 24 LTS** (ou 22.22.3+ ; exigence d'Angular 22) et Git. Mise à jour : `winget install --id OpenJS.NodeJS.LTS -e`.
- Une **GitHub App** personnelle (gratuite, 5 minutes). Voir [Créer la GitHub App](docs/06-documentation.md#créer-la-github-app).

Les outils des projets (Git, Node.js LTS, Docker Desktop) sont installés par RepoLaunch via **winget**, après ta confirmation.

## Installation sous Windows (le plus simple)

Double-clique sur **`installer.cmd`** : il met Node.js à jour si besoin (winget), installe les dépendances et compile.
Le déroulé est enregistré dans `installer.log`. Ensuite, double-clique sur **`lancer.cmd`**.

## Installation et lancement (développement)

```powershell
git clone https://github.com/Prim-Spowa/RepoLaunch.git
cd RepoLaunch
npm install          # installe aussi l'interface (ui/)
npm run dev          # interface Angular + Electron, rechargement à chaud
```

Lancer la version compilée : `npm start`.

## Générer l'installateur Windows

Double-clique sur **`creer-executable.cmd`**, ou lance :

```powershell
npm run dist         # → release\RepoLaunch-Setup-0.6.0.exe (icône : build/icon.ico)
```

## Tests

```powershell
npm test             # cœur métier (Vitest) : git réel, processus réels, recettes, auth
npm run coverage     # couverture (seuil 80 % sur electron/core)
npm run test:ui      # interface Angular (Vitest)
npm run typecheck
```

## Structure

```
electron/
  main.ts           fenêtre sécurisée, protocole app://, assemblage des services, IPC
  preload.ts        seule passerelle vers l'interface (API typée et fermée)
  adapters.ts       Windows/Electron : stockage chiffré (DPAPI), notifications
  ipc/              handlers validés, confirmations, regroupement des logs
  core/             logique métier sans Electron, testée
    auth/           Device Flow GitHub App, jetons, contrôleur de connexion
    github/         client API (liste des dépôts)
    git/            git avec authentification éphémère, masquage des secrets
    recipes/        détection du type de projet et plan de lancement
    prereqs/        Git/Node/Docker : détection, installation winget, démon Docker
    runner/         processus, logs, pipeline de lancement, terminal PowerShell
    status/         à jour / en retard / modifié, mise à jour fast-forward
    store/          paramètres et état des projets (JSON, écriture atomique)
shared/             types et contrat IPC communs au main et à l'interface
ui/                 interface Angular 22 (standalone, signals)
test/               fixtures reproduisant les dépôts réels
docs/               besoin, cahier des charges, user stories, stories techniques, documentation
```

## Sécurité

- Accès GitHub **en lecture seule** : permissions *Contents* et *Metadata* de la GitHub App.
- Aucun secret embarqué : le Device Flow n'utilise que le Client ID, une donnée publique.
- Le jeton est **chiffré par Windows** (DPAPI via `safeStorage`). Il n'est jamais envoyé à l'interface, jamais écrit dans `.git/config` et masqué dans tous les logs.
- Le renderer est isolé (`contextIsolation`, `sandbox`, CSP stricte, pas de navigation). Toutes les entrées IPC sont validées.
- Les commandes exécutées sont affichées et confirmées avant la première exécution de chaque projet.
