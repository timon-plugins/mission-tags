# Plugin Timon « mission-tags » — handoff

Objectif : sortir les missions du vrac de la liste de gauche. Tags colorés, archivage, widget de tri et de
filtre, vues sauvegardées, et tags posés automatiquement (règles + agents eux-mêmes).

Le plugin est **pour toute l'instance Timon**, pas pour un agent : il doit être installable tel quel sur une
autre machine (voir « Distribution »).

---

## 1. Périmètre

### Dans le périmètre
1. **Tags** par compte : nom + couleur, créés à la volée, renommables, recolorables, supprimables.
2. **Bouton « Tag »** sous les messages d'une conversation : poser / retirer des tags sur la mission ouverte,
   créer un tag avec choix de couleur.
3. **Bouton « Archiver »** à côté : état dédié, distinct des tags. Réversible.
4. **Widget** : liste des missions (et des tâches Kanban, onglet séparé) filtrable par tags, recherche
   texte, archives masquées par défaut avec un interrupteur « Voir les archives ».
5. **Vues** (bonus) : un jeu de filtres nommé, sauvegardé, rappelable depuis le widget.
6. **Auto-tagging** des missions et des tâches Kanban (règles de la section 3).
7. **Héritage** : les tags d'une tâche Kanban passent à la mission qu'elle lance.
8. **Langues** : interface en anglais par défaut, traduction `locales/fr.json`.

### Hors périmètre (décidé)
- Le menu clic droit de la liste native : aucun slot documenté. Abandonné.
- La liste native de gauche **reste en vrac** : un plugin ne peut pas la filtrer. L'archivage ne masque une
  mission que dans le widget. C'est la limite principale du projet : la redire à l'utilisateur si elle
  le surprend.
- Les tags sur les cartes Kanban natives (slot `kanban.card` à occupant unique, trop invasif).

---

## 2. Surfaces Timon (vérifiées dans la doc locale, 2026-11-24)

| Besoin | Mécanisme | Doc |
| --- | --- | --- |
| Boutons sous les messages | slot `chat.message.action` ; `useChatMessage()` → `missionId` ; dessiner avec `MessageActionButton` | /plugins/slots |
| Popover du bouton | `AnchoredPopover` du UI kit | /plugins/widget, /plugins/ui-kit |
| Widget | `kind: "widget"`, slot `cockpit.widget`, `frame: 'none'` (filtres dans l'en-tête) ; colonnes du chat 240–800 px, mise en page fluide | /plugins/widget |
| Client → host | `ctx.api` côté navigateur (porte la session de l'utilisateur) | /plugins/screen-and-chat |
| Stockage | `storage:sql` → `ctx.sql` (SQLite propre), migrations `migrations/NNN-nom.sql`, API 15 | /plugins/manifest |
| Lire les missions | `missions:read` → `ctx.missions.list({status, agents, limit})` (50 par défaut), `get(id)` | /plugins/missions-control |
| Nouvelles missions | `events:subscribe` + `missions:read` → `mission_started` (`agent`, `origin`), `mission_title_changed` | /plugins/events |
| Tâches Kanban | `kanban:read` → `task_created`, `task_updated` (host seulement) | /plugins/events, /plugins/kanban-sync |
| Skill pour les agents | `skills:write` → `ctx.skills.put(id, md)` ; **l'attacher à un agent reste un geste de l'utilisateur** | /plugins/agents |
| Ouvrir une mission depuis le widget | `navigate` du module `@timon/navigate` (navigateur) | /plugins/screen-and-chat |
| Traductions | `createTranslator`, `locales/<tag>.json`, dates via `Intl` + `getLocale()` | /plugins/ui-kit |

Manifeste visé : `apiVersion: 15`, `kind: ["widget"]` (+ ce que `chat.message.action` impose),
`client.slots: ["cockpit.widget", "chat.message.action"]`, `migrations: "migrations"`.
Permissions : `storage:sql`, `missions:read`, `events:subscribe`, `kanban:read`, `skills:write`.
**Ne pas** demander `missions:transcript` : on n'a pas besoin du contenu des conversations.

---

## 3. Règles d'auto-tagging (validées avec l'utilisateur)

| Tag | Couleur par défaut | Source | Règle |
| --- | --- | --- | --- |
| Projet | bleu | titre | Préfixe **entier** entre crochets, en capitales : `[TSS-BACKEND] …` → `TSS-BACKEND`, `[TSS-WEBSITE] …` → `TSS-WEBSITE` |
| Agent | vert | `agent_name` de la mission | Partie après le dernier point, en CamelCase : `tss-website.coder` → `Coder` |
| Feature | rose | **l'agent lui-même** | Résumé de la tâche en 3 mots, posé par l'agent via une route du plugin (skill fournie) |

Exemples de référence (à mettre tels quels dans les tests) :

| Titre | Agent | Tags attendus |
| --- | --- | --- |
| `[TSS-BACKEND] Add MCP endpoint to checkin a guest` | coder | TSS-BACKEND (bleu), Coder (vert), « MCP for check-in » (rose, posé par l'agent) |
| `[TSS-WEBSITE] website booking form final check` | reviewer | TSS-WEBSITE (bleu), Reviewer (vert), « Final booking checking » (rose, posé par l'agent) |

Note : dans sa première réponse, l'utilisateur donnait `TSS` pour `[TSS-WEBSITE]` ; il a ensuite tranché
pour le préfixe entier. Le tableau ci-dessus fait foi.

- Pas de préfixe `[…]` dans le titre → pas de tag projet, sans erreur.
- Couleurs **modifiables** : stockées par compte dans `rules`, éditables depuis le widget (ou les réglages
  du plugin). Valeurs par défaut neutres dans le code, aucune donnée personnelle.
- Les règles sont de la donnée (`rules`), pas du code en dur : un autre utilisateur doit pouvoir les changer.

### Tag feature posé par l'agent
- Le plugin installe une skill (ex. `mission-tags-feature`) qui dit à l'agent : en début de mission,
  résume ta tâche en 3 mots et pose-la comme tag feature via la route du plugin.
- L'utilisateur attache la skill aux agents voulus (le plugin ne peut pas le faire). Le widget ou la page
  de réglages explique ce geste.
- La route accepte au plus un tag feature par mission (le dernier remplace le précédent).

---

## 4. Modèle de données (migration 001)

Toutes les tables portent `user_id TEXT NOT NULL` (issu de `ctx.user()`, jamais d'id de repli).

```
tags          (id, user_id, name, color, kind ['manual'|'project'|'agent'|'feature'], created_at)
              UNIQUE(user_id, name)
mission_tags  (user_id, mission_id, tag_id, source ['user'|'rule'|'agent'|'inherited'], created_at)
              PK(user_id, mission_id, tag_id)
task_tags     (user_id, task_id, tag_id, source, created_at)  PK(user_id, task_id, tag_id)
archives      (user_id, mission_id, archived_at)  PK(user_id, mission_id)
views         (id, user_id, name, filter_json, position, created_at)  UNIQUE(user_id, name)
rules         (user_id, kind ['project'|'agent'|'feature'], color, enabled)  PK(user_id, kind)
```

`source` sert à ne pas écraser un tag posé à la main quand une règle repasse.

## 5. Routes (sous `/api/plugins/mission-tags/`)

```
GET    /tags                     POST /tags            PATCH /tags/:id     DELETE /tags/:id
GET    /missions?tags=&q=&archived=&view=              (missions de ctx.missions.list + tags + archive)
PUT    /missions/:id/tags        (remplace le jeu manuel)  POST/DELETE /missions/:id/archive
POST   /missions/:id/feature     (route appelée par l'agent : { label })
GET    /tasks?tags=              PUT /tasks/:id/tags
GET    /views  POST /views  PATCH /views/:id  DELETE /views/:id
GET    /rules  PATCH /rules/:kind
```

Chaque route vérifie que la mission ou la tâche est visible du compte appelant (`ctx.missions.get` →
`undefined` = 404) avant d'écrire.

---

## 6. Points à vérifier au début de la phase où ils servent (non confirmés par la doc)

1. **Phase 1** — Identité d'un agent qui appelle une route du plugin (via l'outil MCP `timon_http_call`
   ou autre) : la route voit-elle `ctx.user()` = propriétaire de la mission ? Si non, revoir le mécanisme
   du tag feature AVANT de bâtir la phase 2. Faire un spike de 15 min.
2. **Phase 1** — Pagination de `ctx.missions.list` au-delà de 50 (paramètre `limit` max ? curseur ?).
   Le widget doit couvrir tout l'historique ; sinon, stocker le titre/agent localement à `mission_started`.
3. **Phase 2** — Lien tâche → mission (champ `mission_id` sur la tâche Kanban ?) pour l'héritage.
4. **Phase 2** — Les missions lancées par un agent (sub-agents, origin `agent`) déclenchent-elles bien
   `mission_started` pour le plugin, dans l'identité de l'utilisateur ?
5. **Phase 3** — `kind` exigé par le slot `chat.message.action` (widget suffit-il ?).
6. **Question ouverte utilisateur** — sur la règle « agent », l'utilisateur a ajouté une remarque qui est
   arrivée illisible (compressée par un outil). La lui redemander au début de la phase 2.

---

## 7. Exécution autonome (décidé 2026-11-24)

L'utilisateur veut un projet **100 % autonome** : on ne le contacte qu'à la fin, pour la recette.

- **Une phase = une tâche Kanban = une mission neuve.** Ça respecte la règle « une phase par session ».
  Chaque tâche dépend de la précédente. Le modèle est imposé par phase (tableau ci-dessous).
- **Aucune question à l'utilisateur.** Un doute se tranche seul : retenir l'option la plus prudente et la
  plus réversible, puis la consigner dans le « Journal des décisions » (fin de ce fichier) avec sa
  justification. L'utilisateur valide ou corrige tout ça à la recette.
- **Pipeline `full`** (code → relecture → merge), choisi par l'utilisateur. **Garde-fou en début de
  phase N ≥ 2** : vérifier que le travail de la phase N-1 est mergé dans `main` (son commit est dans
  `git log main` et « Progression » la marque faite). Sinon, ne rien coder : `kanban_mark_as_failed`
  avec la raison « phase N-1 pas encore mergée dans main » et `timon notify alert`.
- **En fin de phase**, la mission : met à jour « Progression » (fait, hashes de commit, décisions, points
  restants) ; ajoute ses étapes au « Cahier de recette » ; commit ; clôt sa tâche avec `kanban_mark_as_done`.
- **Blocage réel** (licence absente, action hors des droits de l'agent, vérification 6.1 qui invalide
  le design au point qu'aucune alternative ne tient) : consigner, puis `kanban_mark_as_failed` avec la
  raison et `timon notify alert --urgent`. Ne pas contourner : pas d'autre profil, pas de config de prod.
- **La dernière phase** envoie `timon notify report` : le plugin est prêt à tester, voir le cahier de recette.
- **Instance de dev séparée** (`TIMON_HOME` dédié, autre port), créée en phase 1. L'agent y active
  `developer.unsignedPlugins: true` (accord de l'utilisateur). **Ne jamais installer le plugin ni toucher
  la config de la Timon principale** (port 3010, `~/.timon`).
- Git : `git init` local en phase 1, une branche `main`, commits par phase. **Aucun push, aucun remote.**
- Remarque de l'utilisateur sur la règle « agent » : illisible (compressée). Appliquer la règle validée
  (section 3) et la signaler dans le cahier de recette comme point à confirmer.

| Phase | Modèle | Pourquoi |
| --- | --- | --- |
| 1. Squelette, stockage, routes, vérifications | **Opus** | vérifications non documentées (6.1, 6.2), isolation entre comptes, choix qui structurent la suite |
| 2. Auto-tagging | **Opus** | événements, héritage tâche → mission, vérifications 6.3 et 6.4 |
| 3. Widget | **Sonnet** | interface cadrée par ce document |
| 4. Boutons du chat | **Sonnet** | idem |
| 5. Vues | **Sonnet** | CRUD simple |
| 6. Prêt à distribuer + recette | **Sonnet** | checklist mécanique, rapport final |

Une phase Sonnet bloquée par un comportement de Timon que la doc n'explique pas : la marquer en échec avec
la raison « à relancer sur Opus », sans bricoler.

## 8. Phases

### Phase 1 — squelette, stockage, routes
- Partir de `examples/plugin-widget` (Timon) ; `package.json` avec `files` allow-list, `type: module`.
- Instance de dev séparée (`TIMON_HOME` dédié, autre port) + `developer.unsignedPlugins: true` (licence requise).
- Migration 001, routes de la section 5 (sauf `/tasks` et `/missions/:id/feature`, phase 2).
- Spikes des points 6.1 et 6.2, consignés ici.
- Tests : CRUD tags, vues, archive ; **un compte B ne voit ni ne modifie les tags du compte A** ;
  mission invisible → 404.
- `timon plugin check . --deny <nom> --deny <domaine>` propre.

### Phase 2 — auto-tagging
- Moteur pur `titleToTags(title, agentName)` testé sur les exemples de la section 3.
- Handlers `mission_started`, `mission_title_changed`, `task_created`, `task_updated` ; ignorer
  `origin.kind === 'plugin' && origin.id === ctx.id`.
- Héritage tâche → mission. Route `/missions/:id/feature` + skill `ctx.skills.put`.
- Tests : règles, héritage, tag manuel non écrasé par une règle.

### Phase 3 — widget
- Liste missions / tâches, filtre multi-tags, recherche, pastilles colorées, interrupteur archives,
  clic → ouvre la mission. Édition des couleurs des règles.
- Testé en clair/sombre, clavier, colonne de 240 px.

### Phase 4 — boutons du chat
- `chat.message.action` : « Tag » (popover : tags existants, création + couleur) et « Archiver ».
- Afficher les boutons sur les messages de l'agent uniquement, pour ne pas les doubler.

### Phase 5 — vues (bonus)
- Sauvegarder, rappeler, renommer, réordonner, supprimer une vue.

### Phase 6 — prêt à distribuer + recette
- `locales/fr.json` complet, README (permissions, attacher la skill), pré-ship check de
  /plugins/distribution sur une instance vierge, disable/enable sans redémarrage.
- Finaliser le cahier de recette : comment lancer l'instance de dev, les comptes (login et mot de passe
  créés pour l'instance de dev), comment installer le plugin sur la Timon principale si l'utilisateur
  valide, étapes numérotées avec le résultat attendu, ce que les tests automatiques prouvent déjà.
- `timon notify report` à l'utilisateur.

---

## 9. Critères de réussite

- Sur une instance vierge, le `.tgz` s'installe, le widget s'affiche et dit quoi configurer.
- Une nouvelle mission `[TSS-BACKEND] …` lancée par un coder apparaît dans le widget avec les tags
  TSS-BACKEND (bleu) et Coder (vert) sans action manuelle ; avec la skill attachée, le tag feature arrive.
- Filtrer sur un tag + masquer les archives donne une liste courte et juste.
- Deux comptes ne voient jamais les tags l'un de l'autre.

## 10. Règles de projet

- Chaque bug corrigé reçoit un test de régression (voir `~/.claude/CLAUDE.md`).
- Commits Conventional Commits, sans attribution Claude.
- Aucun chemin absolu, nom, email, agent ou slug de projet dans le package (ex. les tests utilisent
  des agents fictifs `acme.coder`, pas les vrais).

---

## Progression

- **Phase 0 (faite, 2026-11-24)** : faisabilité vérifiée dans la doc, décisions prises avec l'utilisateur,
  ce document. Aucun code, aucun commit ; le dossier n'est pas encore un dépôt git (à `git init` en phase 1).
- **Phase 1** : à faire.

## Journal des décisions

Chaque décision prise sans l'utilisateur : date, phase, décision, alternatives écartées, justification.

- (vide)

## Cahier de recette

Rempli phase après phase, finalisé en phase 6. C'est ce que l'utilisateur lit à la fin.

- (vide)

## Brief d'une tâche de phase

> Plugin Timon `mission-tags`. Lis `~/Workspace/timon-plugins/mission-tags/HANDOFF.md` en entier
> (sections 7 et 8 surtout) et exécute la phase N uniquement, en mode autonome.
