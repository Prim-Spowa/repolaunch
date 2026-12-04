# 12 — Évolution v0.7 : jeux Godot

Demande du 04/12/2026. Version **0.7.0**.

**US-49 — Lancer un jeu Godot en un clic**
```gherkin
Étant donné un dépôt qui contient project.godot (Godot 4, GDScript)
Quand je clique sur « Lancer » et confirme le plan
Alors RepoLaunch installe la bonne version de Godot si besoin, importe les ressources et ouvre le jeu
Et le bouton Stop ferme le jeu
```

## Fonctionnement
- Recette `godot`, prioritaire sur les recettes Node.
- Version : fichier `.godot-version` (ex. `4.7.2`), sinon `config/features` de `project.godot` (dernière version stable de la série).
- `GodotInstaller` télécharge l'édition standard depuis les publications officielles `godotengine/godot-builds`,
  vérifie l'empreinte SHA-512 publiée et conserve Godot dans le dossier de données de RepoLaunch.
- Hors périmètre : Godot 3, C# (.NET), mise à jour de Godot depuis le panneau Outils, filtre de type « jeu ».

## À vérifier sur le PC Windows
Décompression par `tar.exe`, ouverture visible de la fenêtre du jeu, bouton Stop.
