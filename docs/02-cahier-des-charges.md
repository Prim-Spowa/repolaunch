# 02 — Cahier des charges : RepoLaunch

Version 1.0 — 29/11/2026 — Source : `docs/01-besoin.md` (validé le 29/11/2026)

---

## 1. Contexte et enjeux

Ali possède une dizaine de dépôts GitHub personnels sous le compte **Prim-Spowa**, publics et privés, écrits dans
plusieurs technologies : outils en ligne de commande Node/TypeScript, application web Next.js avec infrastructure Docker,
site web, projet de jeu Unity.

Lancer l'un de ces projets sur un PC demande aujourd'hui une suite d'opérations manuelles :
- cloner le dépôt ;
- vérifier et installer les outils requis (Node, Docker, Unity…) ;
- installer les dépendances et compiler ;
- créer la configuration locale (`.env`) et démarrer l'infrastructure (base de données, cache, stockage) ;
- connaître la bonne commande de démarrage.

Ces opérations diffèrent d'un projet à l'autre et se perdent avec le temps.

**Enjeu :** rendre n'importe quel projet du compte utilisable en un clic, et savoir à tout moment si la copie locale
d'un projet correspond à la version publiée sur GitHub.

## 2. Objectifs du projet

| # | Objectif | Indicateur |
|---|---|---|
| O1 | Lancer un projet sans taper de commande | 100 % des 10 dépôts actuels lancés depuis l'application, sans aucune commande manuelle |
| O2 | Préparer automatiquement une machine Windows vierge | Les prérequis manquants sont détectés et installés après une seule confirmation par outil |
| O3 | Connaître l'état de mise à jour des projets | Statut exact pour 100 % des projets clonés après une vérification |
| O4 | Accéder à GitHub de manière sûre | Aucun jeton en clair sur le disque ; accès en lecture seule |
| O5 | Pouvoir ajouter de nouvelles technologies | L'ajout d'un nouveau type de projet ne modifie pas le cœur de l'application |

## 3. Périmètre fonctionnel

### 3.1 Inclus
- Application de bureau pour **Windows 10 et 11 (64 bits)**.
- Connexion à **un** compte GitHub, avec accès à ses dépôts publics et privés.
- Liste, recherche et filtre des dépôts.
- Clone, préparation et lancement automatiques pour 5 familles de projets (voir 4.4).
- Détection et installation, après confirmation, des prérequis manquants.
- Commandes personnalisées par projet.
- Exécution simultanée de plusieurs projets, avec logs et arrêt.
- Statut de mise à jour par projet, notification Windows, bouton de mise à jour manuelle (pull).
- Paramètres : dossier de clonage, gestion du compte.

### 3.2 Exclu (version 1)
- macOS et Linux.
- Technologies absentes des dépôts actuels : Angular, Spring Boot, Python, etc. Elles seront ajoutées dans une version ultérieure.
- Toute écriture vers GitHub : push, création de dépôt, issues, pull requests.
- Mise à jour automatique (pull) sans action de l'utilisateur.
- Dépôts des organisations et dépôts en favoris.
- Plusieurs comptes GitHub simultanés.
- Distribution publique de l'application (store, site de téléchargement).

## 4. Description détaillée des fonctionnalités

### 4.1 F1 — Connexion au compte GitHub
- **Au premier démarrage**, l'application propose « Se connecter avec GitHub ».
- **Mode principal : GitHub App avec Device Flow.**
  1. L'application affiche un code court.
  2. Elle ouvre la page de validation GitHub dans le navigateur.
  3. L'utilisateur saisit le code et autorise l'accès.
  4. L'application détecte l'autorisation et poursuit sans autre saisie.
- **Permissions demandées :** lecture du contenu des dépôts (*Contents : read*) et lecture des métadonnées (*Metadata : read*). Rien d'autre.
- **Dépôts accessibles :** ceux sur lesquels l'utilisateur a installé la GitHub App. L'application affiche un lien pour modifier cette sélection.
- **Durée de vie :** le jeton d'accès expire (8 h) et se renouvelle automatiquement avec le jeton de rafraîchissement, sans action de l'utilisateur. Si le renouvellement échoue, l'application redemande la connexion.
- **Mode secours :** saisie d'un jeton *fine-grained* GitHub en lecture seule. L'application vérifie qu'il est valide et en lecture seule avant de l'accepter.
- **Déconnexion :** depuis les paramètres. Supprime les jetons stockés. Les projets clonés restent sur le disque.
- **Prérequis côté utilisateur :** créer une fois une GitHub App gratuite sur son compte. La procédure est fournie dans la documentation : nom, permissions, activation du Device Flow, récupération du *Client ID*.

### 4.2 F2 — Liste des projets
- Affiche tous les dépôts accessibles, avec :
  - nom et description ;
  - langage principal ;
  - visibilité (public / privé) ;
  - date de dernière mise à jour sur GitHub ;
  - type de projet détecté (si cloné) ;
  - statut local (voir 4.6) ;
  - état d'exécution (arrêté / en préparation / en cours).
- Recherche par nom, filtres par visibilité, par statut et par type.
- Les dépôts archivés et les forks sont signalés.
- Fonctionne hors ligne avec la dernière liste connue, signalée comme non actualisée.

### 4.3 F3 — Lancement en un clic
Le clic sur **Lancer** déroule automatiquement les étapes suivantes. Chaque étape est visible avec son état (en cours / réussie / échouée).

1. **Clone**, si le projet n'est pas présent, dans le dossier de clonage configuré. Pour un dépôt privé, l'authentification passe par le jeton de session, **sans qu'il soit enregistré dans la configuration Git du clone**.
2. **Détection** du type de projet (voir 4.4).
3. **Vérification des prérequis** (voir 4.5).
4. **Préparation :** dépendances, compilation, fichier `.env`, infrastructure Docker, migrations et données de démonstration, selon le type.
   - Une étape de préparation déjà réussie n'est pas rejouée tant que le projet n'a pas changé, par exemple si les dépendances sont déjà installées et que le fichier de verrouillage est identique.
5. **Lancement** du ou des processus.
   - Projet web : l'application repère l'adresse locale dans les logs et ouvre le navigateur par défaut dessus.
   - Outil en ligne de commande : l'application ouvre un terminal PowerShell dans le dossier du projet, avec la commande prête à l'emploi.

**Pendant l'exécution :**
- console de logs intégrée par processus (défilement, copie, effacement) ;
- bouton **Stop** qui arrête le processus et tous ses sous-processus ;
- plusieurs projets peuvent tourner en même temps ; en cas de conflit de port, l'erreur est affichée clairement ;
- en cas d'échec d'une étape, le lancement s'arrête et le message d'erreur et les logs restent consultables ;
- à la fermeture de l'application, les projets en cours sont arrêtés, après confirmation.

**Actions secondaires :** ouvrir le dossier dans l'Explorateur, ouvrir dans VS Code (si installé), ouvrir sur GitHub.

### 4.4 F4 — Détection du type de projet
La détection repose sur des **recettes** indépendantes, une par type de projet. Chaque recette sait :
- reconnaître un projet ;
- lister ses prérequis ;
- le préparer ;
- le lancer.

La première recette qui reconnaît le projet s'applique.

| Recette | Reconnaissance | Préparation | Lancement |
|---|---|---|---|
| **Web Node + Docker** | `package.json` et un fichier `docker-compose.yml` / `compose.yml` | Copie de `.env.example` vers `.env` si absent ; `docker compose up -d` ; attente que les services soient prêts ; installation des dépendances ; script de mise en place s'il existe (`dev:setup`, `setup`) | Script `dev` (sinon `start`), plus le script `worker` s'il existe, chacun dans sa console |
| **Web Node** | `package.json` avec un script `dev` ou `start` et un framework web reconnu (Next, Vite, Astro, Eleventy, Angular…) | `.env` si `.env.example` ; installation des dépendances | Script `dev` (sinon `start`) ; ouverture du navigateur |
| **CLI Node** | `package.json` avec un champ `bin` | Installation des dépendances ; script `build` | Terminal PowerShell dans le projet, commande(s) du champ `bin` disponible(s) sans installation globale, aide (`--help`) affichée |
| **Bibliothèque / GitHub Action Node** | `package.json` sans `bin` ni script de démarrage (ex. présence d'`action.yml`) | Installation des dépendances ; script `build` ; script `test` | Terminal PowerShell ouvert dans le projet |
| **Unity** | `ProjectSettings/ProjectVersion.txt` | Vérification de la version d'éditeur demandée | Ouverture du projet dans l'éditeur Unity de cette version (via Unity Hub) |

**Règles communes :**
- Gestionnaire de paquets choisi selon le fichier de verrouillage : `package-lock.json` → `npm ci`, `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn.
- Version de Node lue dans `engines.node` du `package.json`, ou dans `.nvmrc` s'il existe.
- Le type détecté et les commandes prévues sont affichés **avant** l'exécution et peuvent être modifiés (voir 4.7).

### 4.5 F5 — Prérequis
- Prérequis gérés en version 1 :
  - **Git** : toujours requis ;
  - **Node.js**, dans la version demandée par le projet ;
  - **Docker Desktop** ;
  - **Unity Hub** et l'éditeur Unity de la version demandée ;
  - **FFmpeg**, si le README ou la configuration du projet le déclare : la manière de le déclarer est *à préciser* à l'étape technique.
- Pour chaque prérequis manquant, l'application affiche ce qui manque, pourquoi, et la commande d'installation. Elle demande **confirmation**, puis installe via **winget**.
- **Avertissements spécifiques :**
  - Docker Desktop nécessite les droits administrateur, WSL2, et parfois un redémarrage du PC ;
  - l'éditeur Unity pèse plusieurs Go ;
  - ces informations sont affichées avant la confirmation.
- Si l'utilisateur refuse ou si l'installation échoue, le lancement s'arrête avec un message et un lien d'installation manuelle.
- Si winget est absent, l'application l'indique et propose le lien d'installation officiel.

### 4.6 F6 — Statut de mise à jour
**Statuts possibles par projet :**

| Statut | Signification |
|---|---|
| Non cloné | Le projet n'est pas sur le PC |
| À jour | La branche locale correspond à la branche distante |
| En retard de N commits | De nouveaux commits existent sur GitHub |
| Modifications locales | Des fichiers ont été modifiés localement et ne sont pas commités |
| Commits non poussés | La branche locale contient des commits absents de GitHub |
| Divergé | Retard et avance en même temps |

Plusieurs statuts peuvent se cumuler, par exemple « en retard » et « modifications locales ».

**Vérification :**
- automatique au démarrage de l'application ;
- manuelle via un bouton **Vérifier** (tous les projets) et par projet ;
- portée : la branche actuellement extraite, comparée à sa branche distante ;
- un projet en cours d'exécution est vérifié sans être interrompu.

**Notification Windows :** à l'issue d'une vérification, une notification signale les projets clonés qui ont reçu de nouveaux commits depuis la vérification précédente. Une seule notification groupée par vérification.

**Bouton Mettre à jour (pull) :**
- uniquement à la demande ;
- refusé avec explication en cas de modifications locales ou de branches divergentes : l'application ne fait jamais de fusion forcée ;
- après une mise à jour, la préparation est rejouée au prochain lancement si nécessaire, par exemple quand les dépendances ont changé.

### 4.7 F7 — Projet non reconnu et commandes personnalisées
- Si aucune recette ne reconnaît le projet, l'application affiche « Type de projet non supporté ». Elle propose ensuite de saisir :
  - les commandes de **préparation** (liste ordonnée) ;
  - les commandes de **lancement** (une ou plusieurs, chacune dans sa console) ;
  - en option, l'adresse à ouvrir dans le navigateur.
- Ces commandes sont **mémorisées par projet** et réutilisées aux lancements suivants.
- Elles peuvent aussi **remplacer** les commandes d'une recette détectée.
- Un bouton permet de revenir aux commandes détectées automatiquement.

### 4.8 F8 — Paramètres
- Dossier de clonage (par défaut `%USERPROFILE%\RepoLaunch\projets`).
- Compte GitHub : utilisateur connecté, déconnexion, lien vers la gestion des dépôts autorisés.
- Activation ou désactivation des notifications.
- Éditeur de code à proposer (VS Code par défaut, si détecté).

## 5. Contraintes techniques, réglementaires et de sécurité

### 5.1 Techniques
- Système : Windows 10 (21H2 et plus) et Windows 11, 64 bits.
- Installation des prérequis via **winget** (inclus dans Windows 11 et les Windows 10 récents).
- L'application ne nécessite pas les droits administrateur pour fonctionner. Seules certaines installations de prérequis peuvent les demander (fenêtre UAC de Windows).
- Architecture extensible : l'ajout d'une recette ne modifie pas le cœur de l'application.
- Technologie de développement : choisie à l'étape 4 (stories techniques).

### 5.2 Sécurité
- Accès GitHub en **lecture seule**, permissions minimales.
- Jetons stockés **chiffrés par Windows** (DPAPI, lié à la session utilisateur). Jamais en clair dans un fichier, un log, ou la configuration Git d'un clone.
- Les jetons n'apparaissent jamais dans les logs affichés ni dans les URL.
- Aucun secret applicatif embarqué : le Device Flow n'utilise que le *Client ID* de la GitHub App, une donnée non secrète.
- Les commandes exécutées sont celles du projet, que l'utilisateur possède. L'application affiche les commandes **avant** la première exécution d'un projet, pour que l'utilisateur sache ce qui va tourner.
- Aucune donnée n'est envoyée ailleurs qu'à GitHub et aux sources officielles des installateurs (winget).

### 5.3 Réglementaires
- Usage personnel, aucune donnée personnelle de tiers traitée : pas de contrainte RGPD particulière.
- Licence de l'application : *à préciser*.

## 6. Contraintes de délai et jalons
Aucune échéance imposée. Jalons proposés, sans date :

| Jalon | Contenu |
|---|---|
| J1 | Cahier des charges et user stories validés |
| J2 | Stack et stories techniques validées |
| J3 | MVP : connexion, liste, lancement des CLI Node et des sites web Node, statut de mise à jour |
| J4 | Recettes Docker (Voxtrait) et Unity, installation des prérequis, commandes personnalisées |
| J5 | Documentation et livraison |

Le contenu exact du MVP est arrêté à l'étape des user stories.

## 7. Parties prenantes et rôles

| Partie prenante | Rôle |
|---|---|
| Ali Guicheri | Commanditaire, utilisateur unique, valide chaque étape, crée la GitHub App, réalise la recette sur son PC |
| Claude | Analyse, rédaction des livrables, développement, tests automatisés |
| GitHub | Fournisseur de l'API et de l'authentification |

## 8. Critères de réception

1. Depuis un Windows sans Node ni Docker, chaque dépôt actuel se lance depuis l'application sans commande manuelle. Seules les confirmations d'installation sont demandées.
   - **CLI :** FlakeRadar, PRAtlas, mcp-gen, specreview, testpilot-local, tokenscope : un terminal s'ouvre avec la commande fonctionnelle.
   - **agentgate :** build et tests exécutés, terminal ouvert.
   - **Voxtrait :** infrastructure démarrée, migrations appliquées, application et worker lancés, navigateur ouvert sur l'application.
   - **Portfolio :** site lancé, navigateur ouvert.
   - **PixTech :** projet ouvert dans Unity 2020.3.32f1.
2. Les dépôts privés apparaissent et se clonent après connexion.
3. Après un commit poussé depuis une autre machine, « Vérifier » affiche « En retard de 1 commit » et une notification Windows apparaît.
4. Une modification locale non commitée affiche « Modifications locales ». Le bouton Mettre à jour refuse alors le pull, avec explication.
5. Le bouton Stop arrête le projet et tous ses sous-processus : aucun processus orphelin, port libéré.
6. Deux projets web tournent simultanément.
7. Un projet sans recette accepte des commandes personnalisées, qui sont réutilisées au lancement suivant.
8. Aucun jeton GitHub n'est trouvé en clair dans le dossier de l'application, les logs ou les dossiers `.git` des clones.
9. Les tests automatisés du projet passent.

## 9. Risques identifiés

| Risque | Impact | Mesure |
|---|---|---|
| Installation de Docker Desktop complexe (WSL2, admin, redémarrage) | Lancement de Voxtrait bloqué au premier essai | Avertissement préalable, reprise du lancement après redémarrage, lien manuel |
| Installation automatique d'une version précise de l'éditeur Unity peu fiable | PixTech non ouvert automatiquement | Ouverture d'Unity Hub sur l'installation de la bonne version si l'automatisation échoue |
| Prérequis non déclarés dans les projets (ex. FFmpeg, mentionné seulement dans le README de Voxtrait) | Échec à l'exécution | Messages d'erreur clairs ; commandes et prérequis personnalisables par projet |
| Conflits de ports entre projets lancés simultanément | Un des projets ne démarre pas | Détection et message explicite |
| Détection automatique erronée sur un projet atypique | Mauvaises commandes exécutées | Affichage des commandes avant la première exécution ; surcharge par commandes personnalisées |
| Évolution de l'API GitHub ou de winget | Fonctionnalités cassées | Couche d'accès isolée, tests automatisés |
| Création de la GitHub App jugée contraignante | Frein à la première connexion | Procédure pas à pas ; mode secours par jeton fine-grained |
| Tests sur un vrai Windows non réalisables depuis l'environnement de développement | Défauts découverts tard | Tests automatisés sur la logique ; recette sur le PC d'Ali à chaque jalon |
