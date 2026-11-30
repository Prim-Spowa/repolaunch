# 08 — Évolution v0.3 : VS Code, recherche, outils, exécutable

Demande du 30/11/2026 (après la validation de la v0.2), précisée par 4 réponses :

| Point | Décision |
|---|---|
| Bouton VS Code | Ouvre le **dossier de lancement** (sous-dossier « Lancé depuis » s'il existe, sinon la racine) |
| Barre de recherche | Filtre la liste des projets |
| Panneau Outils | **Voir + bouton Mettre à jour** : versions, mise à jour disponible, projets impactés, mise à jour via winget après confirmation |
| Exécutable | **Installateur `Setup.exe`**, avec l'icône tirée du logo de l'application (carré vert ▶) |

## User stories

**US-44 — Ouvrir un projet dans VS Code · M**
```gherkin
Étant donné que Voxtrait est cloné et que VS Code est installé
Quand je clique sur « VS Code »
Alors VS Code s'ouvre sur le dossier de lancement de Voxtrait
Étant donné qu'un projet n'est pas cloné, le bouton est désactivé
Étant donné que VS Code n'est pas installé, un message l'indique (installable depuis le panneau Outils)
```

**US-09 — Rechercher un projet · M** (reprise du backlog v0.1)
```gherkin
Quand je tape « radar » dans la barre de recherche
Alors seuls les projets dont le nom, la description, le langage ou le type contient « radar » restent affichés
Et la recherche ignore les majuscules et les accents ; Ctrl+K place le curseur dans la barre
Quand rien ne correspond, « Aucun projet ne correspond » s'affiche
```

**US-45 — Voir les outils et leurs versions · M**
```gherkin
Quand j'ouvre « Outils »
Alors je vois pour Git, Node.js (avec npm), Docker Desktop et VS Code : installé ou non, la version, la mise à jour disponible
Et pour chaque outil, les projets clonés qui en dépendent
Et pour une mise à jour de Node.js, les projets dont la version demandée (engines) serait incompatible
```

**US-46 — Mettre à jour un outil · S**
```gherkin
Étant donné qu'une mise à jour de Node.js est disponible
Quand je clique sur « Mettre à jour »
Alors une confirmation rappelle la version cible, les projets impactés et ceux qui deviendraient incompatibles
Et après confirmation, la mise à jour passe par winget, puis les versions sont relues
Étant donné qu'un projet qui utilise cet outil est en cours, la mise à jour est refusée tant qu'il tourne
Étant donné qu'un outil n'est pas installé, le bouton propose de l'installer
```

**US-47 — Installer RepoLaunch avec un exécutable · M**
```gherkin
Quand je double-clique sur creer-executable.cmd
Alors release\RepoLaunch-Setup-0.3.0.exe est créé, avec l'icône RepoLaunch
Quand je l'exécute
Alors RepoLaunch s'installe, avec des raccourcis Bureau et menu Démarrer, et se désinstalle depuis Windows
```

## Stories techniques

- **ST-16 Recherche (US-09) · 0,5 j.** Filtrage côté interface (`computed`), normalisation (minuscules, accents retirés), raccourci Ctrl+K, compteur.
- **ST-17 VS Code (US-44) · 0,5 j.**
  - `core/tools/vscode.ts` : recherche de `Code.exe` dans les emplacements standard (installation utilisateur et machine), puis via `code.cmd` dans le PATH.
  - Lancement direct de `Code.exe <dossier>`, sans shell (aucune injection possible).
  - IPC `projects.openInVsCode`.
- **ST-18 Outils (US-45, US-46) · 2 j.** `core/tools/toolsService.ts` :
  - **versions installées** : commandes `--version`, npm via `node npm-cli.js`, VS Code via `resources/app/package.json` ;
  - **mise à jour disponible** : `winget list --id <ID> -e`, lu à partir de la position des colonnes, ce qui marche quelle que soit la langue de Windows ;
  - **projets impactés** : prérequis du plan de chaque projet cloné, avec contrôle semver de la version disponible ;
  - **mise à jour** : `winget upgrade` (ou `install` si absent), refusée si un projet impacté tourne, puis PATH relu.
- **ST-19 Exécutable (US-47) · 1 j.**
  - Icône générée à partir du logo : `build/icon.svg`, `build/icon.png` (1024) et `build/icon.ico` (16 à 256).
  - Configuration electron-builder : NSIS assisté, raccourcis Bureau et menu Démarrer, `artifactName`.
  - Icône de la fenêtre.
  - Version 0.3.0.
  - Script `creer-executable.cmd`.
  - Vérification du paquet (app.asar) par un lancement réel de la version empaquetée.

**DoD :** tests verts sans régression, typecheck, captures de l'interface, docs et `PROJET.md` à jour, fichiers copiés sur le PC d'Ali.
