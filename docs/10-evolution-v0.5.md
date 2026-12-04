# 10 — Évolution v0.5 : dépôts privés et filtre de visibilité

Demande du 04/12/2026. Version **0.5.0**.

**US-50 — Voir et filtrer mes dépôts privés · M**
```gherkin
Quand j'utilise les pastilles « Tous · Publics · Privés »
Alors la liste se limite aux dépôts publics ou privés, avec leur nombre, en combinaison avec la recherche et le type
Étant donné qu'un dépôt privé n'apparaît pas
Alors un lien « Autoriser RepoLaunch sur mes dépôts » ouvre les réglages de la GitHub App (https://github.com/settings/installations)
Et si aucun dépôt privé n'est visible, l'indication est mise en évidence
```

## Décision / limite connue
Avec une GitHub App, GitHub ne renvoie que les dépôts où l'App est installée : RepoLaunch ne peut pas voir un dépôt privé
tant que l'utilisateur ne l'a pas autorisé (« All repositories » ou sélection). La demande `visibility=all` est explicite,
mais l'autorisation reste une action de l'utilisateur sur GitHub, puis « Actualiser la liste ».
