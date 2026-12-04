# PROJET — RepoLaunch

Logiciel Windows qui relie un compte GitHub, liste les dépôts, et en un clic les clone, les prépare et les lance.
Signale les projets à jour / en retard.

## Étape en cours
**v0.7 développée le 04/12/2026, recette à faire sur le PC** (docs/12-evolution-v0.7.md) : lancement des jeux Godot 4.

**v0.6 développée le 04/12/2026, recette à faire sur le PC** (docs/11-evolution-v0.6.md) : bouton « Mettre à jour RepoLaunch »
(electron-updater + Releases GitHub, workflow release.yml sur tag v*). v0.5 : filtre public/privé (docs/10).

Précédemment :
**v0.4 développée le 30/11/2026, recette à faire** (spécification : docs/09-evolution-v0.4.md)
- ST-20 filtre par type (web, CLI, GitHub Action), détecté aussi à distance pour les dépôts non clonés
- ST-21 vérification de RepoLaunch lui-même (version installée vs package.json sur GitHub), même sans clone
- ST-22 clic sur le profil → https://github.com/
- Rappel : incrémenter `version` dans package.json à chaque livraison, sinon la vérification ne voit pas la mise à jour.

Précédemment :
**v0.3 livrée et validée le 30/11/2026** : installateur `RepoLaunch-Setup-0.3.0.exe` généré sur le PC d'Ali, code publié sur GitHub (Prim-Spowa/repolaunch, branche main) (spécification : docs/08-evolution-v0.3.md)
- ST-16 recherche, ST-17 bouton VS Code, ST-18 panneau Outils (winget, projets impactés, mise à jour confirmée),
  ST-19 exécutable (icône depuis le logo ▶, NSIS, creer-executable.cmd)
- Corrigé pendant la v0.3 : le CSS ne se chargeait pas dans la version compilée (CSS critique d'Angular chargé par
  un attribut onload, bloqué par la CSP) → inlineCritical désactivé ; vérifié en lançant la version empaquetée.

Précédemment :
**v0.2 livrée sur le PC d'Ali le 30/11/2026, recette à faire** (spécification : docs/07-evolution-v0.2.md)
- ST-13 (garde-fou d'auto-lancement) et ST-14 (emplacement du clone, sous-dossier de lancement) : faits le 30/11/2026
- ST-15 (bouton « Mettre à jour le portfolio ») : fait le 30/11/2026, d'après le format réel de
  Prim-Spowa/Portfolio (src/data/projects.json : id, titre, description, technologies, lien, categorie ; tabulations, CRLF)

v0.1.1 livrée et validée sur le PC d'Ali le 29/11/2026 (installer.cmd, Node 24)

## Historique
- Étapes 1 à 4 validées le 29/11/2026 (besoin, cahier des charges, user stories + MVP, stack et stories techniques)
- Étape 5 (29/11/2026) : ST-01 à ST-12 développées
  - 182 tests (176 cœur + 6 interface), couverture du cœur : 93,5 % des instructions
  - test de fumée de l'application Electron réelle (protocole app://, preload, IPC, CSP)
- Étape 5 validée le 29/11/2026 ; étape 6 : docs/06-documentation.md ; étape 7 : livraison (zip + historique git local)

## Décisions validées
- Windows uniquement pour l'instant
- Stacks couvertes = celles des dépôts actuels (CLI Node/TS, GitHub Action Node, Next.js + Docker, site Node, Unity détecté)
- Prérequis manquants installés par l'application (winget) après confirmation
- Connexion : GitHub App + Device Flow, lecture seule, jeton chiffré DPAPI
- Statut : badge + notification Windows groupée ; vérification au démarrage + bouton
- Lancement : console de logs, Stop, navigateur automatique, plusieurs projets en parallèle
- Projet non reconnu : message + commandes personnalisées mémorisées
- Nom : RepoLaunch, dépôt Prim-Spowa/RepoLaunch
- Stack : Electron 45 + Angular 22 + TypeScript + Vitest + electron-builder

## Décisions prises pendant le développement
- La recette « Web Node » s'applique à tout projet avec un script `dev`/`start` sans champ `bin`.
  Le framework (Next, Astro, Vite…) ne sert qu'à l'étiquette.
- `.nvmrc` est interprété comme une version minimale (« 20 » → « >=20.0.0 ») pour que la LTS convienne.
- Unity est détecté mais non lancé (US-26 hors MVP) : un message propose les commandes personnalisées.
- Déconnexion (US-04) ajoutée dans les Paramètres : coût quasi nul, utile pour révoquer l'accès.
- Le preload rejette avec un objet `{code, message}` : contextBridge perd les propriétés des Error.

## Hypothèses restantes
- Structure du dépôt privé Portfolio supposée (site Node avec script `dev`) : à vérifier en recette
- FFmpeg (Voxtrait) non détecté automatiquement : installation manuelle ou commande personnalisée

## Non vérifiable dans l'environnement de développement (recette sur le PC Windows)
- winget, PowerShell (terminal), chiffrement DPAPI, notifications Windows, Docker Desktop
- Installateur NSIS : `npm run dist` sous Windows (échec de wine dans le conteneur Linux)

## Prochaines actions
- Créer le dépôt Prim-Spowa/RepoLaunch et pousser l'historique (`git remote add origin … && git push -u origin main`)
- Recette sur le PC Windows : création de la GitHub App, lancement des 10 dépôts, `npm run dist`
- Stories suivantes : US-26 (Unity), US-29 (FFmpeg déclaratif), US-16 (préparation incrémentale),
  US-20 (confirmation à la fermeture), US-05 (jeton de secours), US-11 (liste hors ligne)
- Nouvelles recettes quand de nouvelles stacks apparaîtront (Angular, Spring Boot, Python)
