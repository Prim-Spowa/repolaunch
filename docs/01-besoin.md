# 01 — Synthèse du besoin : RepoLaunch

## Synthèse du besoin

### Contexte
Ali a une dizaine de dépôts GitHub personnels (publics et privés), dans des stacks différentes. Pour lancer un
projet sur son PC, il doit aujourd'hui le cloner, installer les outils, les dépendances, l'infra (Docker), configurer
l'environnement et connaître la bonne commande. RepoLaunch automatise tout ce parcours depuis une seule fenêtre.

### Objectif métier
Passer de « je veux voir / utiliser ce projet » à « il tourne sur mon PC » en **un clic**, et savoir d'un coup d'œil
quels projets locaux sont **à jour** par rapport à GitHub.

### Utilisateurs cibles
- Ali (usage personnel, développeur), sur son PC Windows.
- Plus tard, d'autres développeurs (hors périmètre pour l'instant).

### Inventaire des projets à couvrir (relevé sur le compte Prim-Spowa le 29/11/2026)

| Famille | Dépôts | Ce que « lancer » implique |
|---|---|---|
| **CLI Node/TypeScript** | FlakeRadar, PRAtlas, mcp-gen, specreview, testpilot-local, tokenscope | `npm ci` → `npm run build` → terminal ouvert dans le projet, commande prête (`--help` affiché) |
| **GitHub Action Node** (sans commande de démarrage) | agentgate | `npm ci` → build → tests, puis terminal ouvert dans le projet |
| **Application web Node full-stack + Docker** | Voxtrait (Next.js, Prisma, PostgreSQL/Redis/MinIO via docker-compose, worker, FFmpeg) | `.env` depuis `.env.example` → `docker compose up -d` → migrations/seed (`dev:setup`) → `npm run dev` (+ worker) → navigateur ouvert sur l'URL |
| **Site web Node** (générateur statique ou framework : Astro, Eleventy, Vite, Next…) | Portfolio (privé) | `npm ci` → `npm run dev` → navigateur ouvert sur l'URL |
| **Projet Unity** | PixTech (Unity 2020.3.32f1) | Ouverture du projet dans Unity Hub, avec la bonne version de l'éditeur |

D'autres stacks (Angular, Spring Boot, Python…) seront ajoutées plus tard : le moteur de détection doit être
**extensible** (une « recette » par type de projet).

### Fonctionnalités attendues
1. **Connexion GitHub sécurisée**
   - Connexion par le navigateur (« Se connecter avec GitHub »), sans mot de passe saisi dans l'application.
   - Accès aux dépôts publics **et privés** du compte, en **lecture seule**.
   - Jeton stocké chiffré par Windows, jamais écrit en clair (ni dans un fichier, ni dans la config Git des clones).
2. **Liste des projets** : tous les dépôts du compte, avec nom, description, langage, visibilité, date de dernière mise à jour, statut local.
3. **Lancement en un clic**
   - Clone si absent, dans un dossier configurable.
   - Détection automatique du type de projet, puis préparation complète : prérequis, dépendances, build, `.env`, infra Docker, migrations.
   - Lancement, avec console de logs intégrée, bouton **Stop**, et ouverture automatique du navigateur pour les projets web.
   - **Plusieurs projets** peuvent tourner en même temps.
4. **Prérequis manquants** (Git, Node, Docker Desktop, Unity Hub, FFmpeg…) : l'application les détecte, **demande confirmation**, puis les installe elle-même (via winget).
5. **Projet non reconnu** : message « type non supporté » **et** possibilité de saisir ses propres commandes de préparation et de lancement, mémorisées par projet. Ces commandes peuvent aussi corriger une détection automatique.
6. **Statut de mise à jour**
   - Un badge par projet : non cloné / à jour / en retard de N commits / modifications locales / commits non poussés.
   - Une **notification Windows** quand un projet cloné a reçu de nouveaux commits sur GitHub.
   - Vérification **au démarrage** de l'application **et** via un bouton « Vérifier ».

### Contraintes
- **Windows uniquement** pour l'instant.
- Sécurité prioritaire pour l'accès GitHub : permissions minimales, jetons à durée de vie courte, stockage chiffré.
- Installer Docker Desktop nécessite les droits administrateur, WSL2 et parfois un redémarrage. L'application doit le dire clairement avant d'installer.
- Budget : outils gratuits uniquement.
- Délai : non contraint.

### Périmètre exclu (pour cette version)
- macOS et Linux.
- Stacks absentes du compte actuel : Angular, Spring Boot, Python, etc. (ajout ultérieur prévu).
- Écriture sur GitHub : push, création de dépôt, issues, PR.
- Mise à jour automatique (pull) sans action de l'utilisateur.
- Dépôts des organisations et dépôts en favoris (starred).
- Multi-comptes GitHub.

### Critères de succès
- Chacun des 9 dépôts publics actuels et le Portfolio privé se lance depuis une machine Windows vierge (à part Windows), sans aucune commande tapée à la main. Seules les confirmations d'installation sont demandées.
- Le statut « à jour / en retard » de chaque projet cloné est exact après une vérification.
- Aucun jeton GitHub n'apparaît en clair sur le disque.

## Hypothèses à valider
- **[Hypothèse] Connexion = GitHub App + Device Flow**, l'option la plus sécurisée :
  - permissions limitées à *Contents : lecture* et *Metadata : lecture* ;
  - jeton valable 8 h, renouvelé automatiquement ;
  - tu choisis toi-même les dépôts accessibles.

  Cela demande de **créer une GitHub App gratuite sur ton compte** (≈ 5 min, guidé dans la doc). En secours : un token *fine-grained* en lecture seule.
- **[Hypothèse] Lancer une CLI** = ouvrir un terminal PowerShell dans le projet, outil compilé et commande disponible (ex. `flakeradar --help`), sans installation globale (`npm link`).
- **[Hypothèse]** Pour Voxtrait, l'application et le worker sont lancés tous les deux (deux processus, deux consoles).
- **[Hypothèse]** Un bouton « Mettre à jour » (pull) par projet, déclenché manuellement uniquement.
- **[Hypothèse]** Dossier de clonage par défaut : `%USERPROFILE%\RepoLaunch\projets`, modifiable.
- **[Hypothèse]** Code hébergé dans le dépôt `Prim-Spowa/RepoLaunch`.
