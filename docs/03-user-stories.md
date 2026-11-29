# 03 — User stories : RepoLaunch

Source : `docs/02-cahier-des-charges.md` v1.0 (validé le 29/11/2026)
Rôle unique : **l'utilisateur** (Ali, développeur, propriétaire des dépôts).
Priorités MoSCoW : **M** = Must, **S** = Should, **C** = Could, **W** = Won't (cette version).

---

## Epic E1 — Connexion au compte GitHub

### US-01 — Se connecter avec GitHub · **M**
**En tant qu'** utilisateur
**Je veux** relier mon compte GitHub en validant un code dans mon navigateur
**Afin de** donner accès à mes dépôts sans saisir mon mot de passe dans l'application

```gherkin
Étant donné que je lance l'application pour la première fois
Quand je clique sur « Se connecter avec GitHub »
Alors un code court s'affiche et la page de validation GitHub s'ouvre dans mon navigateur

Étant donné que j'ai saisi le code et autorisé l'accès sur GitHub
Quand je reviens dans l'application
Alors elle affiche mon nom d'utilisateur GitHub et passe à la liste de mes projets, sans autre saisie

Étant donné que je refuse l'autorisation ou que le code expire
Quand l'application le détecte
Alors un message l'explique et propose de recommencer
```
Dépendances : aucune

### US-02 — Rester connecté de manière sûre · **M**
**En tant qu'** utilisateur
**Je veux** rester connecté d'une session à l'autre sans que mes accès soient lisibles sur mon disque
**Afin de** ne pas me reconnecter à chaque démarrage sans prendre de risque pour mes dépôts privés

```gherkin
Étant donné que je suis connecté
Quand je ferme puis rouvre l'application, même le lendemain
Alors je suis toujours connecté sans action de ma part

Étant donné que je suis connecté
Quand je cherche mes accès GitHub dans les fichiers de l'application, ses journaux ou les dossiers des projets clonés
Alors je ne les trouve nulle part en clair

Étant donné que mon accès n'est plus valide (révoqué sur GitHub)
Quand l'application tente de l'utiliser
Alors elle me demande de me reconnecter
```
Dépendances : US-01

### US-03 — Accès en lecture seule · **M**
**En tant qu'** utilisateur
**Je veux** que l'application ne puisse que lire mes dépôts
**Afin de** être certain qu'elle ne modifiera jamais rien sur GitHub

```gherkin
Étant donné que je valide l'accès sur GitHub
Quand je consulte les permissions demandées
Alors seules la lecture du contenu et la lecture des informations des dépôts sont demandées
```
Dépendances : US-01

### US-04 — Se déconnecter · **S**
**En tant qu'** utilisateur
**Je veux** me déconnecter depuis les paramètres
**Afin de** retirer l'accès de l'application à mon compte

```gherkin
Étant donné que je suis connecté
Quand je clique sur « Se déconnecter » et confirme
Alors mes accès sont supprimés de l'application
Et mes projets clonés restent sur mon disque
Et l'écran de connexion s'affiche
```
Dépendances : US-02

### US-05 — Se connecter avec un jeton personnel (secours) · **S**
**En tant qu'** utilisateur
**Je veux** pouvoir coller un jeton personnel GitHub en lecture seule
**Afin de** me connecter même si la connexion par navigateur n'est pas disponible

```gherkin
Étant donné que je suis sur l'écran de connexion
Quand je colle un jeton valide en lecture seule
Alors je suis connecté comme avec US-01

Quand je colle un jeton invalide ou qui donne des droits d'écriture
Alors il est refusé avec une explication
```
Dépendances : US-02

### US-06 — Gérer les dépôts autorisés · **C**
**En tant qu'** utilisateur
**Je veux** un lien vers la page GitHub qui gère les dépôts accessibles à l'application
**Afin de** ajouter ou retirer des dépôts de la liste

```gherkin
Étant donné que je suis dans les paramètres
Quand je clique sur « Gérer les dépôts autorisés »
Alors la page GitHub correspondante s'ouvre dans mon navigateur
```
Dépendances : US-01

---

## Epic E2 — Liste des projets

### US-07 — Voir tous mes projets · **M**
**En tant qu'** utilisateur
**Je veux** voir la liste de tous mes dépôts accessibles, publics et privés
**Afin de** choisir le projet à lancer

```gherkin
Étant donné que je suis connecté
Quand la liste s'affiche
Alors chaque dépôt montre son nom, sa description, son langage principal, sa visibilité et sa date de dernière mise à jour sur GitHub
Et mes dépôts privés autorisés y figurent
```
Dépendances : US-01

### US-08 — Voir l'état local de chaque projet · **M**
**En tant qu'** utilisateur
**Je veux** voir pour chaque projet s'il est cloné, son type détecté et s'il est en cours d'exécution
**Afin de** savoir d'un coup d'œil où en est chaque projet sur mon PC

```gherkin
Étant donné qu'un projet est cloné et en cours d'exécution
Quand je regarde la liste
Alors il affiche son type (ex. « CLI Node ») et l'état « En cours »

Étant donné qu'un projet n'est pas cloné
Alors il affiche « Non cloné »
```
Dépendances : US-07, US-13

### US-09 — Rechercher et filtrer · **S**
**En tant qu'** utilisateur
**Je veux** rechercher un projet par nom et filtrer par visibilité, statut ou type
**Afin de** trouver rapidement un projet quand la liste grandit

```gherkin
Étant donné que la liste contient 10 projets
Quand je tape « radar »
Alors seul FlakeRadar reste affiché

Quand je filtre sur « Privé »
Alors seuls les dépôts privés sont affichés
```
Dépendances : US-07

### US-10 — Repérer forks et dépôts archivés · **C**
**En tant qu'** utilisateur
**Je veux** que les forks et les dépôts archivés soient signalés
**Afin de** ne pas les confondre avec mes projets actifs

```gherkin
Étant donné qu'un dépôt est archivé sur GitHub
Quand je regarde la liste
Alors il porte la mention « Archivé »
```
Dépendances : US-07

### US-11 — Consulter la liste hors ligne · **C**
**En tant qu'** utilisateur
**Je veux** voir la dernière liste connue quand je n'ai pas de connexion internet
**Afin de** lancer un projet déjà cloné même hors ligne

```gherkin
Étant donné que je n'ai pas de connexion internet
Quand j'ouvre l'application
Alors la dernière liste connue s'affiche avec la mention « Non actualisée »
Et je peux lancer un projet déjà cloné
```
Dépendances : US-07, US-12

---

## Epic E3 — Lancement en un clic

### US-12 — Cloner un projet · **M**
**En tant qu'** utilisateur
**Je veux** que le projet soit cloné automatiquement s'il n'est pas sur mon PC
**Afin de** ne pas avoir à le récupérer moi-même

```gherkin
Étant donné qu'un projet public ou privé n'est pas cloné
Quand je clique sur « Lancer »
Alors il est cloné dans mon dossier de clonage
Et le dossier .git du clone ne contient aucun de mes accès
```
Dépendances : US-02, US-07

### US-13 — Détecter le type de projet · **M**
**En tant qu'** utilisateur
**Je veux** que l'application reconnaisse seule le type de mon projet
**Afin de** ne pas avoir à lui dire comment le préparer et le lancer

```gherkin
Étant donné qu'un projet est cloné
Quand l'application l'analyse
Alors elle lui attribue l'un des types : CLI Node, Bibliothèque/Action Node, Web Node, Web Node + Docker, Unity, ou « Non supporté »
Et chacun de mes 10 dépôts actuels reçoit le type attendu (cf. cahier des charges §8)
```
Dépendances : US-12

### US-14 — Voir le plan avant la première exécution · **M**
**En tant qu'** utilisateur
**Je veux** voir le type détecté et les commandes prévues avant leur première exécution
**Afin de** savoir exactement ce qui va tourner sur mon PC

```gherkin
Étant donné que je lance un projet pour la première fois
Quand la détection est terminée
Alors l'application affiche le type et la liste des commandes de préparation et de lancement
Et attend que je confirme

Étant donné que j'ai déjà confirmé ce plan et qu'il n'a pas changé
Quand je relance le projet
Alors le plan n'est pas redemandé
```
Dépendances : US-13

### US-15 — Suivre la préparation étape par étape · **M**
**En tant qu'** utilisateur
**Je veux** voir chaque étape (clone, prérequis, dépendances, build, lancement) avec son état
**Afin de** savoir où en est le lancement et où il a échoué

```gherkin
Étant donné que je lance un projet
Quand la préparation se déroule
Alors chaque étape affiche « en cours », « réussie » ou « échouée »

Quand une étape échoue
Alors le lancement s'arrête
Et le message d'erreur et les journaux de l'étape restent consultables
```
Dépendances : US-13

### US-16 — Ne pas refaire une préparation inutile · **S**
**En tant qu'** utilisateur
**Je veux** que les étapes déjà réussies ne soient pas rejouées si le projet n'a pas changé
**Afin de** relancer un projet en quelques secondes

```gherkin
Étant donné qu'un projet a déjà été préparé avec succès et n'a pas changé
Quand je le relance
Alors l'installation des dépendances et le build sont sautés

Étant donné que les dépendances du projet ont changé depuis (après une mise à jour)
Quand je le relance
Alors elles sont réinstallées
```
Dépendances : US-15

### US-17 — Voir les journaux d'exécution · **M**
**En tant qu'** utilisateur
**Je veux** une console de journaux par processus lancé
**Afin de** suivre ce que fait mon projet et diagnostiquer les erreurs

```gherkin
Étant donné qu'un projet est en cours
Quand j'ouvre sa console
Alors je vois sa sortie en direct
Et je peux la faire défiler, la copier et l'effacer

Étant donné qu'un projet lance deux processus (ex. application + worker)
Alors chacun a sa propre console
```
Dépendances : US-15

### US-18 — Arrêter un projet · **M**
**En tant qu'** utilisateur
**Je veux** un bouton Stop par projet
**Afin de** l'arrêter proprement sans laisser de processus en arrière-plan

```gherkin
Étant donné qu'un projet est en cours
Quand je clique sur « Stop »
Alors tous ses processus sont arrêtés
Et le port qu'il utilisait est libéré
Et son état repasse à « Arrêté »
```
Dépendances : US-17

### US-19 — Lancer plusieurs projets en même temps · **S**
**En tant qu'** utilisateur
**Je veux** pouvoir faire tourner plusieurs projets simultanément
**Afin de** travailler sur des projets qui dialoguent ou comparer des projets

```gherkin
Étant donné qu'un projet web est en cours
Quand j'en lance un deuxième
Alors les deux tournent en même temps, chacun avec sa console et son bouton Stop

Étant donné que le deuxième projet veut un port déjà utilisé
Alors un message indique clairement le conflit de port
```
Dépendances : US-18

### US-20 — Arrêter les projets à la fermeture · **S**
**En tant qu'** utilisateur
**Je veux** être prévenu à la fermeture si des projets tournent encore
**Afin de** ne pas laisser de processus orphelins

```gherkin
Étant donné que des projets sont en cours
Quand je ferme l'application
Alors elle me demande confirmation
Et si je confirme, tous les projets sont arrêtés avant la fermeture
```
Dépendances : US-18

### US-21 — Actions rapides sur un projet · **C**
**En tant qu'** utilisateur
**Je veux** ouvrir un projet dans l'Explorateur, dans VS Code ou sur GitHub
**Afin de** passer vite du lancement au travail sur le code

```gherkin
Étant donné qu'un projet est cloné
Quand je choisis « Ouvrir dans VS Code »
Alors VS Code s'ouvre sur le dossier du projet (si VS Code est installé, sinon l'option est masquée)
```
Dépendances : US-12

---

## Epic E4 — Lancement par type de projet

### US-22 — Lancer un outil en ligne de commande Node · **M**
**En tant qu'** utilisateur
**Je veux** que mes CLI soient préparées puis ouvertes dans un terminal prêt à l'emploi
**Afin de** utiliser directement l'outil (ex. `flakeradar`) sans l'installer globalement

```gherkin
Étant donné que FlakeRadar est détecté comme « CLI Node »
Quand je le lance
Alors ses dépendances sont installées et il est compilé
Et un terminal PowerShell s'ouvre dans son dossier
Et la commande « flakeradar » y fonctionne et son aide est affichée
Et rien n'est installé globalement sur mon PC
```
Dépendances : US-15
Couvre : FlakeRadar, PRAtlas, mcp-gen, specreview, testpilot-local, tokenscope

### US-23 — Préparer une bibliothèque ou GitHub Action Node · **M**
**En tant qu'** utilisateur
**Je veux** qu'un projet sans commande de démarrage soit installé, compilé et testé
**Afin de** vérifier qu'il fonctionne et travailler dessus

```gherkin
Étant donné qu'agentgate est détecté comme « Bibliothèque/Action Node »
Quand je le lance
Alors ses dépendances sont installées, il est compilé et ses tests s'exécutent
Et un terminal PowerShell s'ouvre dans son dossier
```
Dépendances : US-15

### US-24 — Lancer un site ou une application web Node · **M**
**En tant qu'** utilisateur
**Je veux** que mon site soit démarré et ouvert dans mon navigateur
**Afin de** le voir tourner immédiatement

```gherkin
Étant donné que Portfolio est détecté comme « Web Node »
Quand je le lance
Alors un fichier de configuration locale est créé depuis le modèle s'il en existe un et que la configuration est absente
Et le serveur de développement démarre
Et mon navigateur s'ouvre sur l'adresse locale affichée par le serveur
```
Dépendances : US-15, US-17

### US-25 — Lancer une application web avec infrastructure Docker · **S** *(retenue dans le MVP)*
**En tant qu'** utilisateur
**Je veux** que l'infrastructure de mon application (base de données, cache, stockage) soit démarrée et initialisée avant l'application
**Afin de** lancer Voxtrait complet sans aucune manipulation

```gherkin
Étant donné que Voxtrait est détecté comme « Web Node + Docker »
Quand je le lance
Alors sa configuration locale est créée depuis le modèle si absente
Et ses services d'infrastructure sont démarrés et l'application attend qu'ils soient prêts
Et sa mise en place (migrations, données de démonstration) est exécutée au premier lancement
Et l'application web et le worker démarrent, chacun dans sa console
Et mon navigateur s'ouvre sur l'application

Quand je clique sur « Stop »
Alors l'application et le worker s'arrêtent
Et les services d'infrastructure restent disponibles pour le prochain lancement
```
Dépendances : US-24, US-27

### US-26 — Ouvrir un projet Unity · **C**
**En tant qu'** utilisateur
**Je veux** que mon projet Unity s'ouvre dans la bonne version de l'éditeur
**Afin de** reprendre PixTech sans chercher quelle version installer

```gherkin
Étant donné que PixTech est détecté comme « Unity » (version 2020.3.32f1)
Quand je le lance
Alors il s'ouvre dans l'éditeur Unity 2020.3.32f1

Étant donné que cette version de l'éditeur n'est pas installée
Alors l'application me guide pour l'installer
```
Dépendances : US-15, US-27

---

## Epic E5 — Prérequis

### US-27 — Détecter et installer les prérequis manquants · **M**
**En tant qu'** utilisateur
**Je veux** que l'application détecte les outils manquants et les installe après mon accord
**Afin de** lancer un projet sur un PC neuf sans rien installer à la main

```gherkin
Étant donné que Node.js n'est pas installé et qu'un projet en a besoin
Quand je le lance
Alors l'application m'indique ce qui manque, pourquoi, et ce qu'elle va installer
Et après ma confirmation, l'installe puis reprend le lancement

Quand je refuse ou que l'installation échoue
Alors le lancement s'arrête avec un message et un lien d'installation manuelle

Étant donné que le projet demande une version précise de Node.js
Alors c'est une version compatible qui est utilisée
```
Dépendances : US-15
Prérequis du MVP : Git, Node.js. Docker Desktop avec US-25, Unity Hub avec US-26.

### US-28 — Être averti des installations lourdes · **S**
**En tant qu'** utilisateur
**Je veux** être averti avant une installation qui demande des droits administrateur, un redémarrage ou beaucoup d'espace
**Afin de** choisir le bon moment pour la faire

```gherkin
Étant donné que Docker Desktop doit être installé
Quand l'application me demande confirmation
Alors elle précise que les droits administrateur et peut-être un redémarrage seront nécessaires

Étant donné que le PC a redémarré après l'installation
Quand je relance le projet
Alors la préparation reprend là où elle s'était arrêtée
```
Dépendances : US-27

### US-29 — Déclarer un prérequis non détectable · **C**
**En tant qu'** utilisateur
**Je veux** pouvoir indiquer qu'un projet a besoin d'un outil supplémentaire (ex. FFmpeg pour Voxtrait)
**Afin de** qu'il soit vérifié et installé comme les autres

```gherkin
Étant donné que j'ai déclaré FFmpeg comme prérequis de Voxtrait
Quand je lance Voxtrait sans FFmpeg installé
Alors l'application propose de l'installer comme pour US-27
```
Dépendances : US-27

---

## Epic E6 — Statut de mise à jour

### US-30 — Voir si chaque projet est à jour · **M**
**En tant qu'** utilisateur
**Je veux** un badge de statut par projet cloné
**Afin de** savoir si ma copie locale correspond à GitHub

```gherkin
Étant donné qu'un projet cloné correspond exactement à GitHub
Alors il affiche « À jour »

Étant donné que 2 nouveaux commits ont été poussés sur GitHub
Alors après vérification il affiche « En retard de 2 commits »

Étant donné que j'ai modifié des fichiers sans les commiter
Alors il affiche « Modifications locales »

Étant donné que j'ai des commits locaux non poussés
Alors il affiche « Commits non poussés »

Étant donné que j'ai à la fois du retard et de l'avance
Alors il affiche « Divergé »
```
Dépendances : US-12

### US-31 — Vérifier au démarrage et à la demande · **M**
**En tant qu'** utilisateur
**Je veux** que les statuts soient vérifiés au démarrage et quand je clique sur « Vérifier »
**Afin de** avoir une information fraîche quand j'en ai besoin

```gherkin
Étant donné que j'ouvre l'application
Alors la vérification de tous les projets clonés se lance automatiquement

Quand je clique sur « Vérifier » (global ou sur un projet)
Alors les statuts concernés sont actualisés
Et un projet en cours d'exécution n'est pas interrompu
```
Dépendances : US-30

### US-32 — Être notifié des nouveautés · **S** *(retenue dans le MVP)*
**En tant qu'** utilisateur
**Je veux** une notification Windows quand des projets clonés ont reçu de nouveaux commits
**Afin de** être prévenu même si je ne regarde pas l'application

```gherkin
Étant donné que FlakeRadar et Voxtrait ont reçu de nouveaux commits depuis la dernière vérification
Quand une vérification se termine
Alors une seule notification Windows signale ces 2 projets
Et un clic sur la notification ouvre l'application
```
Dépendances : US-31

### US-33 — Mettre à jour un projet · **S** *(retenue dans le MVP)*
**En tant qu'** utilisateur
**Je veux** un bouton « Mettre à jour » sur un projet en retard
**Afin de** récupérer les derniers commits sans ouvrir un terminal

```gherkin
Étant donné qu'un projet est « En retard » sans modifications locales
Quand je clique sur « Mettre à jour »
Alors les nouveaux commits sont récupérés et le statut passe à « À jour »

Étant donné qu'un projet a des modifications locales ou est « Divergé »
Quand je clique sur « Mettre à jour »
Alors l'opération est refusée avec une explication
Et rien n'est modifié dans mon projet
```
Dépendances : US-30

---

## Epic E7 — Commandes personnalisées

### US-34 — Définir mes commandes pour un projet non reconnu · **S** *(retenue dans le MVP)*
**En tant qu'** utilisateur
**Je veux** saisir les commandes de préparation et de lancement d'un projet non reconnu
**Afin de** le lancer quand même en un clic les fois suivantes

```gherkin
Étant donné qu'un projet est « Non supporté »
Quand je le lance
Alors l'application me l'indique et me propose de saisir mes commandes de préparation, de lancement et, en option, l'adresse à ouvrir

Étant donné que j'ai enregistré ces commandes
Quand je relance le projet plus tard
Alors elles sont exécutées sans que je les ressaisisse
```
Dépendances : US-15

### US-35 — Remplacer les commandes détectées · **C**
**En tant qu'** utilisateur
**Je veux** modifier les commandes proposées pour un projet reconnu, et pouvoir revenir aux commandes automatiques
**Afin de** corriger une détection qui ne me convient pas

```gherkin
Étant donné que Voxtrait est reconnu
Quand je modifie ses commandes de lancement et enregistre
Alors mes commandes sont utilisées aux lancements suivants

Quand je clique sur « Revenir aux commandes détectées »
Alors les commandes automatiques sont rétablies
```
Dépendances : US-34

---

## Epic E8 — Paramètres

### US-36 — Choisir le dossier de clonage · **M**
**En tant qu'** utilisateur
**Je veux** choisir le dossier où mes projets sont clonés
**Afin de** les ranger où je veux sur mon disque

```gherkin
Étant donné que je n'ai rien configuré
Alors le dossier de clonage est %USERPROFILE%\RepoLaunch\projets

Quand je choisis un autre dossier dans les paramètres
Alors les prochains clones y sont créés
Et les projets déjà clonés restent reconnus à leur emplacement
```
Dépendances : aucune

### US-37 — Activer ou désactiver les notifications · **S**
**En tant qu'** utilisateur
**Je veux** activer ou désactiver les notifications Windows
**Afin de** ne pas être dérangé si je n'en veux pas

```gherkin
Étant donné que je désactive les notifications
Quand une vérification trouve des nouveautés
Alors aucune notification n'apparaît, mais les badges sont à jour
```
Dépendances : US-32

---

## Won't have (cette version)
- **W-01** Lancer des projets Angular, Spring Boot ou Python : version ultérieure, via de nouvelles recettes.
- **W-02** Fonctionner sur macOS et Linux.
- **W-03** Pousser, créer un dépôt, gérer des issues ou des PR.
- **W-04** Mise à jour automatique (pull) sans action de l'utilisateur.
- **W-05** Dépôts d'organisations et dépôts en favoris ; plusieurs comptes.

---

## Périmètre MVP proposé

**Must (18) :** US-01, 02, 03, 07, 08, 12, 13, 14, 15, 17, 18, 22, 23, 24, 27, 30, 31, 36
**Should retenues (6) :** US-25 (Voxtrait + Docker), US-28 (avertissement installations lourdes, nécessaire pour Docker), US-32 (notification), US-33 (mise à jour), US-34 (commandes personnalisées), US-19 (plusieurs projets)

Avec ce MVP, **9 dépôts sur 10** (tous sauf PixTech/Unity) se lancent en un clic, et le statut de mise à jour et la notification sont en place.

**Hors MVP, à faire juste après :**
- Should : US-04 (déconnexion), US-05 (jeton de secours), US-09 (recherche/filtres), US-16 (préparation incrémentale), US-20 (arrêt à la fermeture), US-37 (réglage des notifications).
- Could : US-06, 10, 11, 21, 26 (Unity / PixTech), 29 (FFmpeg déclaratif), 35.

**Ordre de réalisation proposé :**
1. Socle : US-36, 01, 02, 03, 07
2. Lancement : US-12, 13, 14, 15, 17, 18
3. Recettes Node : US-22, 23, 24, puis US-27
4. Statut : US-30, 31, 32, 33
5. Docker : US-28, 25
6. Fin du MVP : US-19, 34
