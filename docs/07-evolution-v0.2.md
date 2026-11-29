# 07 — Évolution v0.2 : portfolio, dossiers par projet, garde-fou

Demande du 30/11/2026 (après une recette réussie de la v0.1.1 sur le PC d'Ali), précisée par 4 réponses :

| Point | Décision |
|---|---|
| Mise à jour du portfolio | RepoLaunch **écrit le fichier** des projets dans le clone local du Portfolio. **Ali relit, commite et pousse.** L'accès GitHub reste en lecture seule. |
| Projets inclus | **Case à cocher par projet** « Afficher dans le portfolio », mémorisée |
| Dossiers | **Les deux** : emplacement du clone **et** sous-dossier de lancement, par projet |
| RepoLaunch dans la liste | Projet visible, bouton **Lancer désactivé** avec une explication |

---

## 1. User stories

### Epic E9 — Portfolio

**US-38 — Choisir les projets du portfolio · M**
En tant qu'utilisateur, je veux cocher « Afficher dans le portfolio » sur un projet, afin de choisir ce qui apparaît sur mon site.

```gherkin
Étant donné que j'ouvre le détail de FlakeRadar
Quand je coche « Afficher dans le portfolio »
Alors le choix est mémorisé et la carte du projet porte un repère « Portfolio »
```

**US-39 — Mettre à jour le fichier du portfolio · M**
En tant qu'utilisateur, je veux un bouton « Mettre à jour le portfolio », afin que mon site liste mes projets cochés sans saisie manuelle.

```gherkin
Étant donné que le dépôt Portfolio est cloné et que 6 projets sont cochés
Quand je clique sur « Mettre à jour le portfolio »
Alors un aperçu liste les projets ajoutés, modifiés et retirés
Et après confirmation, le fichier des projets du Portfolio est réécrit avec les 6 projets
Et les informations que j'ai ajoutées à la main dans ce fichier pour un projet existant sont conservées
Et le Portfolio apparaît en « Modifications locales », prêt à être commité et poussé

Étant donné que le dépôt Portfolio n'est pas cloné
Quand je clique sur « Mettre à jour le portfolio »
Alors l'application me propose de le cloner d'abord
```

**US-40 — Désigner le dépôt et le fichier du portfolio · S**
En tant qu'utilisateur, je veux indiquer dans les paramètres quel dépôt est mon portfolio et quel fichier contient les projets, afin que ça marche même si je les renomme.

```gherkin
Étant donné que j'ai un dépôt nommé « Portfolio »
Alors il est choisi par défaut, et le fichier des projets est détecté automatiquement
Quand je choisis un autre dépôt ou un autre fichier dans les paramètres
Alors la mise à jour utilise ces choix
```

### Epic E10 — Dossiers par projet

**US-41 — Choisir l'emplacement du clone d'un projet · M**
En tant qu'utilisateur, je veux choisir où un projet sera cloné, afin de le ranger ailleurs que dans le dossier commun.

```gherkin
Étant donné qu'un projet n'est pas encore cloné
Quand je clique sur « Emplacement… » et choisis D:\Dev\Voxtrait (vide ou inexistant)
Alors le prochain lancement le clone à cet endroit

Étant donné que je choisis un dossier qui contient déjà un clone de ce dépôt
Alors RepoLaunch l'utilise tel quel, sans recloner

Étant donné que je choisis un dossier non vide qui n'est pas ce dépôt
Alors le choix est refusé avec une explication
```

**US-42 — Choisir le sous-dossier de lancement · M**
En tant qu'utilisateur, je veux choisir le dossier du projet depuis lequel il est préparé et lancé, afin de gérer les dépôts dont l'application est dans un sous-dossier (ex. `frontend/`).

```gherkin
Étant donné qu'un projet est cloné
Quand je choisis le sous-dossier « frontend »
Alors la détection du type, les dépendances, le build et le lancement se font dans « frontend »
Et le plan est de nouveau soumis à confirmation au prochain lancement
Et Git (statut, mise à jour) continue de porter sur tout le dépôt

Quand je choisis un dossier situé hors du projet
Alors le choix est refusé
```

### Epic E11 — Garde-fou

**US-43 — Ne pas lancer RepoLaunch depuis RepoLaunch · M**
En tant qu'utilisateur, je veux que RepoLaunch ne puisse pas se lancer lui-même, afin d'éviter une seconde instance qui se bat avec la première.

```gherkin
Étant donné que le dépôt RepoLaunch apparaît dans la liste
Alors le bouton Lancer est grisé, avec l'explication « C'est l'application en cours d'utilisation »
Et la vérification et la mise à jour restent possibles

Étant donné qu'un dépôt renommé contient RepoLaunch
Quand je tente de le lancer
Alors le lancement s'arrête à la détection avec le même message
```

---

## 2. Stories techniques

**ST-13 — Garde-fou d'auto-lancement (US-43) · 0,5 j**
- `ProjectView.isSelf` = le nom du dépôt est `RepoLaunch` (insensible à la casse), ou le `package.json` du clone a le même `name` que l'application.
- `LaunchPipeline` : après la détection, si le contexte est RepoLaunch, erreur `SELF_LAUNCH`.
- UI : bouton Lancer désactivé avec info-bulle.
- Tests : dépôt nommé RepoLaunch, et dépôt renommé contenant le `package.json` de RepoLaunch.

**ST-14 — Emplacement du clone et sous-dossier de lancement (US-41, US-42) · 1,5 j**
- `ProjectState.workdir` (chemin relatif au clone).
- `ProjectService.setClonePath(id, dir)` :
  - accepte un dossier absent ou vide, ou un clone dont l'`origin` est ce dépôt (`sameRepoUrl`) ;
  - refuse si le projet est déjà cloné ailleurs (le déplacement est hors périmètre).
- `ProjectService.setWorkdir(id, dir)` :
  - le chemin choisi doit être dans le clone, après résolution des liens symboliques, et exister ;
  - il est stocké en relatif (`''` = racine) ;
  - toute modification efface `planHash`.
- Pipeline et liste : la détection et les commandes utilisent `join(localPath, workdir)`. Git reste sur `localPath`.
- IPC : `projects.pickClonePath`, `projects.pickWorkdir`, `projects.resetWorkdir` (sélecteur de dossier natif ouvert sur le bon emplacement).
- UI : ligne « Emplacement / Lancé depuis » dans le détail, avec les boutons.
- Tests : validations (hors projet, `..`, lien symbolique sortant, dossier non vide étranger, clone existant), pipeline exécuté dans le sous-dossier, plan reconfirmé.

**ST-15 — Mise à jour du portfolio (US-38, US-39, US-40) · 2 j**
- `RepoSummary` reçoit aussi `homepage` et `topics` de l'API GitHub (déjà présents dans `/user/repos`, aucune permission en plus).
- `ProjectState.inPortfolio`, `Settings.portfolioRepo` (défaut : dépôt nommé « Portfolio ») et `Settings.portfolioFile` (défaut : détection automatique).
- `core/portfolio/` :
  1. lecture du fichier existant ;
  2. construction des entrées des projets cochés ;
  3. **fusion** : les champs ajoutés à la main sont conservés, le Portfolio est exclu de sa propre liste ;
  4. calcul de l'aperçu (ajoutés, modifiés, retirés) ;
  5. écriture atomique en gardant l'indentation du fichier.
- Le Portfolio n'est jamais commité ni poussé par RepoLaunch.
- IPC : `portfolio.preview`, `portfolio.write`, `projects.setInPortfolio`.
- UI : case dans le détail, bouton dans la barre du haut, boîte de dialogue d'aperçu, réglages dans les Paramètres.
- Format confirmé le 30/11/2026 en lisant `D:\Portfolio` : `src/data/projects.json` est une liste `{ id, titre, description?, technologies?, lien?, categorie? }`, indentée par tabulations, avec des fins de ligne CRLF. Un test vérifie que la réécriture du fichier réel, sans changement, est identique à l'octet près.

**Ordre :** ST-13 → ST-14 → ST-15.
**DoD :** identique au MVP. Tests verts, typecheck, aucune régression des 182 tests existants, docs et `PROJET.md` à jour.
