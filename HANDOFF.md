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
~~**Ne pas** demander `missions:transcript`~~ : levé le 2026-12-02 à la demande de l'utilisateur, pour la recherche
dans le contenu des conversations (`ctx.missions.search`), et pour elle seule.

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

### Résultats des spikes de la phase 1 (2026-11-24, lus dans le code du daemon 0.1.7 installé)

**6.1 — un agent qui appelle une route du plugin : NON, il reçoit 404.**
- Une mission porte `TIMON_API_TOKEN` (et `TIMON_MISSION_ID`, `TIMON_API` dans son environnement :
  `dist/agent.js`). Ce jeton s'authentifie (`plugins-bundled/http/auth.js`) avec `user` = propriétaire de la
  mission, mais ses permissions = `MISSION_TOKEN_PERMISSIONS ∩ droits du compte` (`dist/users/permissions.js`) :
  `kanban:*`, `missions:read`, `agents:manage`, `skills:manage`… **jamais `plugin:<id>`**.
- Le routeur d'un plugin (`dist/plugins/context.js`, `router()`) répond `404 plugin_unknown` si
  `thirdPartyPluginVisible(viewer, id)` est faux, c.-à-d. sans `plugin:<id>` ni `*`. Donc l'appel d'un agent
  ne touche jamais le handler.
- Seule exception : un compte « développeur » (superadmin + licence `planId: internal`) reçoit `*`. Pas un
  cas général : on ne s'appuie pas dessus.
- `timon_http_call` ne sert pas : il appelle un hôte externe sous un secret du coffre, pas le daemon.
- Si la requête passait, `ctx.user()` serait bien le propriétaire de la mission (`dist/plugins/als.js`).
- **Conséquence pour la phase 2** : le mécanisme « l'agent appelle `POST /missions/:id/feature` avec sa
  session » ne marche pas. Voir la décision D3 du journal pour le mécanisme de remplacement.

**6.2 — `ctx.missions.list` au-delà de 50 : pas de plafond, pas de curseur.**
- `host.missions.list` → `scopedDb(viewer).listMissions(opts.limit ?? 50, agents, status)` : `limit` passe tel
  quel au SQL (`LIMIT ?`), aucun maximum ; ni `offset` ni curseur ; ordre « plus récentes d'abord ».
- `ctx.missions.get(id)` retrouve n'importe quelle mission du compte, quel que soit son âge.
- **Choix (D2)** : sans filtre de tag ni `archived=only`, `GET /missions` lit les N plus récentes (200 par
  défaut, `limit` ≤ 1000, `window.truncated` le signale). Avec un filtre de tag ou `archived=only`, il part
  des tables locales (`mission_tags`, `archives`) et lit chaque mission par `get(id)` (≤ 500) : un tag sur une
  vieille mission la retrouve. Pas de copie locale du titre/agent tant que ça suffit.

### Résultats des vérifications de la phase 2 (2026-11-24, lus dans le code du daemon 0.1.7 installé)

**6.3 — lien tâche → mission : OUI, `task.mission_id`.**
- Le dispatcher pose `status = 'IN_PROGRESS'` et `mission_id` dans la même requête (`dist/db.js`,
  `assignTaskMissionStmt`). `mission_id` n'est pas une colonne surveillée, mais le passage de statut l'est :
  l'événement `task_updated` (`changed` contient `status`) arrive avec un instantané de la tâche lu juste après
  l'écriture (`dist/plugins/task-events.js`, `toPluginTask` = la ligne entière), donc `task.mission_id` y est.
- La mission d'une tâche est créée avec `ownerUserId = task.owner_user_id` (`dist/dispatcher.js`) : même compte.
- Son titre est posé après le départ (`mission_title_changed`, source `preset`/`generated`) : à `mission_started`,
  `title` est le plus souvent `null` (`dist/db.js`, `createMission` n'écrit pas de titre).

**6.4 — missions lancées par un agent : OUI, dans l'identité du propriétaire.**
- `POST /api/missions` (`handleSpawn`, `dist/http-helpers.js`) prend `ownerUserId = req.auth.user.id` ; un appel
  avec le jeton de mission s'authentifie comme le propriétaire de la mission (6.1). La sous-mission a donc le
  même propriétaire, et `mission_started` lui est livré dans son identité (`dist/plugins/mission-events.js`,
  `todoEventAudience` → `integrationRequestIdentity`). `origin` = `{ kind: <canal>, id: null }`.
- Une mission sans propriétaire (`owner_user_id` nul) n'est livrée à personne : rien à tagger, sans erreur.
- Les gestionnaires `mission_*` / `task_*` tournent un à la fois par plugin, dans l'ordre, avec `ctx.user()` =
  propriétaire ; `mission_complete` (signal) arrive pour tous les comptes, hors identité.

**Route publique (D3) vérifiée dans le code** : `dist/plugins/public-paths.js` + `context.js` (`router()`) : un
appel **sans** en-tête `Authorization` passe (viewer anonyme) ; un appel avec le jeton de mission reçoit 404
(`plugin_unknown`). La skill le dit à l'agent. `TIMON_API` = `http://localhost:<port>` sans `/api`
(`dist/api-url.js`). **Pas encore vérifié en vrai** : voir recette R5.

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
  **Revu après le spike 6.1** : l'agent passe par la route publique `POST /agent/feature` (décision D3).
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
- **Phase 1 (faite, 2026-11-24, branche `timon/task/c37f2821-…`, commit `451eaea` + ce commit de doc)** :
  - Le dépôt git existait déjà (worktree Timon) : pas de `git init`.
  - `package.json` : `type: module`, `files` = `lib/`, `migrations/`, `README.md` ; manifeste `apiVersion: 15`,
    `kind: ["widget"]`, slot `cockpit.widget`, permissions `storage:sql` + `missions:read` seulement
    (`events:subscribe`, `kanban:read`, `skills:write` arrivent en phase 2 avec le code qui s'en sert).
  - `migrations/001-init.sql` : les 6 tables de la section 4 (noms de tag/vue uniques sans casse).
  - `lib/validate.js` (entrées), `lib/store.js` (SQL, tout filtré par `user_id`), `lib/routes.js` (handlers,
    `ctx.user()` lu à chaque requête, 401 sans compte, 404 mission invisible), `lib/index.js` (`apply`),
    `lib/client.js` (carte provisoire : compte les tags ; le vrai widget = phase 3).
  - Routes faites : toutes celles de la section 5 sauf `/tasks*` et `/missions/:id/feature`.
    `GET /missions` accepte `tags`, `match=all|any`, `q`, `archived=hide|show|only`, `view`, `limit`.
    `PUT /missions/:id/tags` remplace les tags `source='user'` et laisse ceux des règles (un tag de règle
    listé par l'utilisateur devient `user`).
  - Tests : `test/*.test.mjs` (node:test + node:sqlite à la place de `ctx.sql`, migrations réelles appliquées).
    Lancer : `<node ≥ 22.13> --test "test/*.test.mjs"` (pas de Node sur le PATH ici : celui de Timon,
    `<Timon.app>/Contents/Resources/node/node`). **23/23 verts** sur la première série (tags, vues, règles,
    archives, isolation A/B, 401, 404). `test/entry.test.mjs` (câblage de `apply(ctx)` + manifeste) a été ajouté
    ensuite et **n'a pas pu être exécuté** : le garde de permissions de la mission non surveillée a refusé
    toute nouvelle exécution de `node`. À lancer au début de la phase 2.
  - `timon plugin check . --deny <nom> --deny <domaine> --deny tss` : **0 erreur**, 2 avertissements attendus
    (`unsigned` ; `npm-missing` : pas de npm sur la machine, la liste des fichiers vient de `files`).
  - Spikes 6.1 et 6.2 : faits, résultats en section 6.
  - **Instance de dev : PAS créée** (voir D1). `scripts/dev-instance.sh` (non livré) la prépare.
- **Restes pour la phase 2** : lancer `test/entry.test.mjs` ; appliquer D3 (mécanisme du tag feature) ;
  créer l'instance de dev si la mission le peut (D1) ; ajouter `events:subscribe`, `kanban:read`, `skills:write`.
  → Tous faits en phase 2 sauf l'instance de dev (toujours D1).
- **Phase 2 (faite, 2026-11-24, branche `timon/task/a816bacf-…`, commit de code `546ed78` + ce commit de doc)** :
  - Garde-fou : phase 1 (`451eaea`, `c60fa0b`) bien dans `main` au départ.
  - `lib/rules.js` : moteur pur `titleToTags(title, agentName)` (+ `projectFromTitle`, `agentFromName`).
  - `migrations/002-auto-tagging.sql` : `seen_missions` (missions vues démarrer, propriétaire, fin) et
    `task_missions` (paires tâche → mission déjà héritées).
  - `lib/store.js` : helpers de tags communs missions/tâches (`taggings`), `ensureTag` (réutilise un tag du même
    nom, toute casse), `applyMissionRules` / `applyTaskRules`, `setMissionFeature`, `recordMissionStart`,
    `markMissionEnded`, `openMission`, `inheritTaskTags`.
  - `lib/auto.js` : gestionnaires `mission_started`, `mission_title_changed`, `mission_complete`, `task_created`,
    `task_updated` ; écho du plugin ignoré ; erreurs journalisées, jamais levées.
  - `lib/skill.js` : skill `mission-tags-feature` écrite à chaque chargement (`ctx.skills.put`).
  - Routes ajoutées : `POST /missions/:id/feature`, `POST /agent/feature` (publique, D3), `GET /tasks`,
    `PUT /tasks/:id/tags`.
  - Manifeste : permissions + `events:subscribe`, `kanban:read`, `skills:write`, `http:public` ;
    `routes.publicPaths: [POST /agent/feature]`. README réécrit (permissions, skill à attacher, routes).
  - Tests : **65/65 verts** (`<Timon.app>/Contents/Resources/node/node --test "test/*.test.mjs"`), dont
    `entry.test.mjs` (resté à lancer en phase 1). Nouveaux : `rules`, `auto`, `tasks`, `feature`. Le test
    phase 1 « 401 sur toutes les routes » exclut désormais exactement les `publicPaths` du manifeste.
  - `timon plugin check . --deny <nom> --deny <nom2> --deny tss` : **0 erreur**, 2 avertissements attendus
    (`unsigned`, `npm-missing`). Il a attrapé un `TSS` dans un commentaire de `lib/rules.js` : corrigé.
  - Vérifications 6.3 et 6.4 : faites (section 6).
- **Restes pour la phase 3** : le widget lit `GET /missions` et `GET /tasks` ; il doit expliquer le geste
  « attacher la skill `mission-tags-feature` » ; éditer couleur/interrupteur des règles via `PATCH /rules/:kind`.
  Point ouvert D8 (retirer un tag automatique à la main) à trancher en phase 3 ou 4. Instance de dev toujours
  absente (D1).

- **Phase 3 (faite, 2026-11-24, branche `timon/task/ce6b2336-…`, commit de code + commit de doc)** :
  - Garde-fou : phase 2 (`546ed78`, `c520152`) bien dans `main` au départ.
  - Widget `cockpit.widget`, `frame: 'none'` dans un `Tile` : onglets Missions / Tâches (clavier : flèches),
    recherche (250 ms), pastilles de tags cliquables (`aria-pressed`, triées par usage), « Tous / Un des tags »,
    interrupteur « Voir les archives » (missions seulement), « Effacer les filtres », compteur, avertissement
    si `window.truncated`, clic = `ctx.navigate('/chat?mission=<id>')` (tâche : sa mission, sinon `/kanban`).
    Panneau **Réglages** : case + sélecteur de couleur des 3 règles (`PATCH /rules/:kind`) et le geste « attacher
    la skill `mission-tags-feature` ».
  - Source dans `src/client.js` + `src/logic.js` (pur, testé) + `locales/{en,fr}.json` ; `scripts/build.mjs`
    (sans dépendance) les inline dans `lib/client.js`, seul fichier servi (D10). `locales/` et `src/` hors `files`.
  - `fr.json` déjà complet pour ce qui existe (la phase 6 le re-vérifie).
  - Tests : **74/74 verts** (`test/widget.test.mjs` : build à jour, pas d'import relatif, clés en/fr, logique
    pure). `timon plugin check . --deny tss --deny <nom>` : 0 erreur, 2 avertissements attendus.
  - **Non vérifié** (pas d'instance de dev, D1 ; pas de React/navigateur ici) : le rendu réel, clair/sombre,
    colonne de 240 px, `formatRelativeTime` sur le format de date des missions, `ctx.navigate('/chat?mission=…')`
    → à valider à la recette R8-R10. Aucune mise en page testée au pixel.
- **Restes pour la phase 4 (traités en phase 4)** : D8 (retirer un tag automatique à la main) toujours ouvert ; les boutons du chat
  réutilisent `PUT /missions/:id/tags`, `POST/DELETE /missions/:id/archive`, `POST /tags`. Les vues (phase 5)
  s'ajouteront au widget : `GET/POST/PATCH/DELETE /views` existent déjà.

- **Phase 4 (faite, 2026-11-24, branche `timon/task/82ae117e-…`, commits de code + commit de doc)** :
  - Garde-fou : phase 3 (`71711d0`, `36cbd4c`) bien dans `main` au départ.
  - **D8 implémentée** à la demande de l'utilisateur (voir le journal) : migration `003-tag-exclusions.sql`,
    `PUT` remplace tout le jeu, exclusions respectées par règles, héritage et tag feature de l'agent.
    `test/exclusions.test.mjs` ; 3 tests de phases 1-2 réécrits pour la nouvelle sémantique du `PUT`.
  - Boutons **Tag** (popover : cases, création + couleur) et **Archiver / Désarchiver** sous les messages de
    l'agent uniquement ; route `GET /missions/:id` ; `src/client.js`, `src/logic.js` (`validNewTag`),
    `locales/{en,fr}.json` (`chat.*`), manifeste (`chat.message.action`), README. `lib/client.js` rebâti.
  - Itération 2 (revue : `createMissionStates`, `TagControl`, `ArchiveControl` étaient appelés sans être définis → `ReferenceError`
  dans `activate`) : les trois sont maintenant dans `src/client.js` (état par mission via `GET /missions/:id`, popover
  `AnchoredPopover` + création, bouton Archiver), imports inutiles retirés, `lib/client.js` rebâti.
  `test/client-load.test.mjs` charge `lib/client.js` et `src/client.js` avec des doublures de `react` / `@timon/*`, appelle
  `apply(ctx)` et vérifie `cockpit.widget` + 2 × `chat.message.action` ; échoue sur `d96a580`, passe ensuite. À garder.
- Tests : **82/82 verts** (80 avant l'itération 2). `timon plugin check . --deny tss` : 0 erreur, 2 avertissements attendus.
  - **Non vérifié** (pas d'instance de dev, D1 ; pas de React ici) : rendu réel des boutons et du popover,
    `kind: ["widget"]` suffisant pour le slot, props exactes de `MessageActionButton` / `AnchoredPopover`
    (lues dans la doc, jamais exécutées) → recette R15-R18.
- **Restes pour la phase 5** : les vues s'ajoutent au widget (`GET/POST/PATCH/DELETE /views` existent).
  Le widget ne rafraîchit pas tout seul après un changement fait depuis le chat (bouton « Actualiser »).

- **Phase 5 (faite, 2026-11-24, branche `timon/task/169f0f62-…`, commit de code + commit de doc)** :
  - Garde-fou : phase 4 (`d96a580`, `943bd8d`) bien dans `main` au départ.
  - Route `PUT /views/order` (`{ ids }`, transaction, ids inconnus ignorés, non listées à la suite, par compte) ;
    `store.reorderViews`. Le reste du CRUD des vues existait (phase 1).
  - Panneau **Vues** en haut du widget (`Views` dans `src/client.js`) : appliquer (filtres, mode, texte, archives ;
    onglet Missions), enregistrer les filtres actuels sous un nom, mettre à jour (↻), renommer (✎), monter/descendre
    (↑ ↓), supprimer (✕, `window.confirm`). La vue dont le filtre égale le filtre courant est marquée (`aria-pressed`).
    Logique pure dans `src/logic.js` (`viewFilterOf`, `stateOfView`, `sameFilter`, `moveId`, `validViewName`),
    `locales/{en,fr}.json` (`views.*`), README. `lib/client.js` rebâti.
  - Tests : **84/84 verts** (82 avant). Nouveaux : ordre des vues (+ isolation A/B, 401), logique pure des vues.
    `timon plugin check` non relancé (pas de changement de manifeste ni de dépendance).
  - **Non vérifié** (pas d'instance, D1 ; pas de React ici) : le rendu du panneau → recette R21-R24.
- **Restes pour la phase 6** : `fr.json` à re-vérifier, README (permissions, skill), pré-ship check, recette finale,
  `timon notify report`. Le widget ne se rafraîchit toujours pas seul après un changement fait depuis le chat.

- **Phase 6 (faite, 2026-11-24, branche `timon/task/22357cff-…`, commit de code + commit de doc)** :
  - Garde-fou : phase 5 (`44600d5`) bien dans `main` au départ.
  - `locales/fr.json` : 70 clés = celles de `en.json` (vérifié) ; nouveau test « fr traduit toute clé de en ».
  - README : section « Install » (`npm pack`, `timon plugin add`, premier lancement, disable/enable).
  - Pré-ship : `timon plugin check . --deny tss --deny <nom>` → seuls `unsigned` et `npm-missing` (attendus,
    erreurs sous `--strict` uniquement) ; grep des motifs de chemins/identités sur `lib/ migrations/ README.md
    package.json` : rien. Archive de test construite à la main (`tar` des 13 fichiers de `files`, sans npm)
    et revérifiée : mêmes 2 avertissements.
  - Tests : **85/85 verts**.
  - **NON fait** (D14) : installation du `.tgz` sur une instance vierge, disable/enable en vrai, rendu réel.
    Les comptes de l'instance de dev n'existent pas : ils se créent à la recette R1.
- **Reste après la phase 6** : tout ce qui est « à vérifier à la main » du cahier de recette ; le widget ne se
  rafraîchit pas seul après un changement fait depuis le chat (bouton « Actualiser »).
- **Première tentative de recette (2026-11-24, orchestrateur)** : instance de dev démarrée par l'utilisateur
  (3210), plugin installé (`timon plugin add`, via les shims asdf pour `npm`) mais **ignoré par le daemon :
  non signé sur une instance sans licence**. Recette suspendue. Script corrigé (ports 3210/3220, refus de
  3010 et 3110) ; prérequis ajoutés en tête du cahier de recette. **Prochaine étape, décision de
  l'utilisateur** : licence payante (puis reprendre à R1.2) ou signature du package par l'éditeur de Timon.
  Tests sur `main` : 85/85.
- **Recette réelle (2026-11-24, Timon 0.1.9, instance de dev 3210/3220)** : le plugin non signé se charge sans
  licence (`[plugins] mission-tags@0.1.0 actif`) ; l'interface a demandé `app.enabled: true`. **Tout fonctionne** :
  - **R5 et D3 validés en vrai** : des agents (modèle haiku) avec la skill `mission-tags-feature` ont posé leur tag
    feature par la route publique `POST /agent/feature`.
  - Auto-tags projet (`[PRÉFIXE]`) et agent OK ; un titre sans préfixe ne donne pas de tag projet, sans erreur.
  - Widget et boutons du chat OK. **Retour de l'utilisateur sur l'interface** : « affreuse » — la gestion des
    tags prend toute la place, il faut du léger ; il faut un petit « + » pour créer une vue ; le champ de
    recherche est beaucoup trop large ; « on dirait que le CSS est cassé ». Cause : styles en ligne faits main
    (D11, D12) au lieu des composants du kit. → tâche « Refonte UI légère » ci-dessous.
- **Refonte UI légère (faite, 2026-11-24, branche `timon/task/d689be6d-…`, commits `c8c826c` (code),
  `9b9057e` (script + prérequis), + ce commit de doc)** :
  - `src/client.js` réécrit sur le kit (`Button`, `Input`, `Switch`, `Separator`, `DropdownMenu*`, `Tooltip*`,
    `AnchoredPopover`, `confirmAction`), tokens de thème en ligne, icônes SVG 12-16 px dessinées par le plugin,
    aucune classe Tailwind. Une petite feuille `<style id="mission-tags-styles">` (classes `mtg-*`) porte ce que
    le style en ligne ne sait pas dire (survol, focus visible, « … » visible au survol) ; retirée au déchargement.
    Détail des choix : D15.
  - `src/logic.js` : `PALETTE` (8 couleurs), `normalizeHex`, `tint`, `splitOverflow`, `pillWidth`, `fitPills`.
  - `locales/{en,fr}.json` : clés revues (palette, vues, filtre) ; clés devenues inutiles retirées des deux ;
    fr complet. README : sections « Buttons under chat messages » et « The widget » réécrites.
  - `scripts/dev-instance.sh init` écrit `app.enabled: true` (avertit si une config gardée ne l'a pas).
  - Tests : **93/93 verts** (`export PATH="$HOME/.asdf/shims:$PATH"; node --test test/*.test.mjs`). Nouveaux :
    palette, hex, teinte, débordement « +N », placement des pastilles sur 2 lignes ; `client-load` rend désormais
    chaque composant enregistré à travers les doublures du kit (vérifié : échoue si un composant utilisé n'est
    pas défini, passe ensuite).
  - Commits **non signés** : le trousseau `~/.gnupg` est illisible pour la mission (« Permission denied », même
    hors bac à sable) ; `git -c commit.gpgsign=false`. Les re-signer si besoin.
  - `timon plugin check` non relancé : ni manifeste ni dépendance changés ; aucun nom propre ajouté au paquet.
  - **Non vérifié** (pas de navigateur pour la mission) : le rendu réel → recette R29-R34.
- **`dev-instance.sh approve` (fait, 2026-11-27, branche `timon/task/74be86dd-…`, un commit script + test, un
  commit de doc)** : après Timon 0.1.9 → 0.1.10, `start` mourait sur `PackagedCliUpdatePendingError`, dont le conseil
  (`timon update apply` / `approve`) vise la Timon principale.
  - Nouvelle sous-commande `approve` ; `start` contrôle l'approbation avant le daemon (code 75, rien d'écrit). La
    logique reprend `updateNeedsApproval` / `approveDataUpdate` de `dist/data-version.js` (lu dans le paquet 0.1.10
    installé), exécutée par le Node de Timon. Aucun appel à `timon update …`. Détail : D18.
  - Garde du dossier renforcé : chemin physique (liens résolus, même pour un dossier pas encore créé) et `..` refusé.
  - Tests : **100/100 verts** ; nouveau `test/dev-instance.test.mjs` (7 cas) qui lance le script avec un faux paquet
    Timon (`cli/timon` qui échoue s'il est appelé, Node réel, `package.json` 0.1.10, faux daemon) et un faux `HOME`.
    Vérifié en échec sans le contrôle de `start` (3 cas) et sans le garde par chemin physique (1 cas).
  - Vérifié aussi avec le vrai runtime 0.1.10 et un dossier jetable sous `/tmp` (`data-version` 0.1.0, `timon.db`
    vide) : `start` → 75 et le message ; `approve` → fichier écrit, mode 600. `start` après approbation **non lancé**
    avec le vrai runtime (il démarrerait un daemon) : prouvé avec le faux daemon du test. Le `$TMPDIR` d'une mission
    est sous `~/.timon` : le script le refuse, à raison.

- **Actions groupées (faite, 2026-11-27, branche `timon/task/a64adc46-…`, commits `80f7ae6` (routes), `a3dc1e9`
  (widget), + ce commit de doc)** :
  - Routes `POST /missions/bulk` (`{ ids, addTagIds?, removeTagIds?, archive? }`) et `POST /tasks/bulk` (sans
    archive) : une transaction (`store.bulkMissions` / `bulkTasks`, `editTags` par cible), ids d'un autre compte ou
    inconnus rendus dans `skipped`, 400 (vide, > 500 ids, recoupement add/remove, tag d'un autre compte, rien à
    faire, `archive` sur les tâches). `parseIdList` prend un maximum (`BULK_MAX = 500`). Détail : D16.
  - Widget : case par ligne (survol/focus), Maj+clic = plage, case « tout le visible » devant le compteur, barre de
    sélection à la place de la ligne onglets + recherche, panneau Tag partagé avec le chat (`TagPanel`, tri-état),
    archiver/désarchiver la sélection, Échap / ✕ / onglet / vue vident la sélection, résultat appliqué sans
    recharger, note « N missions ignorées ». Logique pure dans `src/logic.js` (`pickRange`, `visibleState`,
    `toggleVisible`, `tagState`, `bulkTagBody`, `bulkArchiveTo`, `applyBulk`, `keepListed`). Clés `bulk.*` en/fr.
  - Tests : **112/112 verts** (93 au départ) : `test/bulk.test.mjs` (9 : tags, archives, ids ignorés, isolation A/B,
    D8, promotion d'une règle, tâches, 400/401, transaction annulée sur échec), logique pure (6), rendu de la barre et
    des cases à travers les doublures (4, `client-load` collecte désormais les `aria-label`).
  - Manifeste inchangé (aucune permission). `timon plugin check` non relancé : ni manifeste ni dépendance changés.
  - Une autre tâche (gestion des tags + export/import) touchait en parallèle `src/client.js`, `lib/routes.js` et les
    locales : ajouts groupés (section « bulk edits » des routes, groupe `bulk` des locales placé après `list`). En cas
    de conflit sur `lib/client.js` : `node scripts/build.mjs`, ne pas fusionner à la main.
  - Commits non signés (`commit.gpgsign=false`, même raison que la refonte UI).
  - **Non vérifié** (pas de navigateur) : le rendu réel, le survol, Maj+clic, Échap → recette R35-R40.
- **Gestion des tags + export/import (faite, 2026-11-27, branche `timon/task/f00e168b-…`, commits `dc7b8a3`
  (serveur), `e98ce58` (interface), + ce commit de doc)** :
  - Migration **`004-tag-aliases.sql`** (`tag_aliases(user_id, name_lower, tag_id, created_at)`). La tâche
    parallèle « actions groupées » (branche `timon/task/a64adc46-…`) n'ajoute pas de migration : 004 est libre.
  - `lib/transfer.js` (nouveau, appelé par `createStore`) : `mergeTag`, `exportData`, `importData`, plus
    `parseExport` / `importTargets` (purs). `lib/store.js` : `findTagId` (nom, sinon alias), `ensureTag` passe
    par lui (une règle réutilise la cible d'un alias), `listTags` renvoie `aliases`, `createTag`/`updateTag`
    reprennent un nom à un alias, `deleteTag` supprime les alias du tag.
  - Routes : `POST /tags/:id/merge`, `GET /export`, `POST /import` (`lib/routes.js`, bloc groupé après
    `deleteTag`). Aucune nouvelle permission.
  - Interface (`src/client.js`, composants `TagManager` et `DataLine` groupés avant « chat buttons ») : section
    « Tags » et ligne « Données » dans le popover de l'engrenage, sous les règles. `src/logic.js` :
    `exportFileName`, `mergeTargets`, `readExport`. Clés `manage.*` et `data.*` en/fr. `lib/client.js` rebâti.
  - Limite de taille : lue dans le daemon 0.1.9 (`dist/kernel/body-parser.js`, `plugins/route-body-limit.js`) :
    25 MB pour une route de plugin avec session, 64 KB seulement pour les `publicPaths`. Import en une requête,
    documenté dans le README ; plafonds propres : 5 000 tags/vues, 100 000 lignes par liste.
  - Tests : **112/112 verts** (`npm test`, PATH asdf). Nouveaux : `test/merge.test.mjs` (affectations, priorité des
    sources, vues, exclusions, alias réutilisé par une règle et suivi d'une 2ᵉ fusion, alias rendu par un vrai tag,
    erreurs 400/404, isolation A/B), `test/transfer.test.mjs` (contenu de l'export, export → import sur un compte vide
    = même état, import rejoué = idempotent, couleur locale gardée, missions inconnues/d'un autre compte ignorées,
    exclusion locale respectée, formats refusés sans écriture), `test/manage-ui.test.mjs` (helpers purs, clés en/fr),
    `client-load` rend le gestionnaire dans chacun de ses modes (renommer, couleur, fusion).
  - Commits non signés (`-c commit.gpgsign=false`, même raison qu'à la refonte UI).
  - **Conflits attendus au merge avec la tâche « actions groupées »** : `src/client.js`, `lib/client.js`, `lib/routes.js`
    (tableau `table`), `locales/*.json` (fin de fichier), `test/entry.test.mjs` (liste des routes),
    `test/client-load.test.mjs` (fin de fichier). Ajouts groupés de part et d'autre : garder les deux côtés, puis
    `npm run build` pour `lib/client.js`.
  - **Non vérifié** (pas de navigateur) : le rendu réel, le téléchargement du fichier, le sélecteur de fichier,
    le dialogue `confirmAction` sans bouton « destructive » pour la fusion → recette R41-R45 (renumérotée : R35-R39
    étaient déjà prises par « Actions groupées »).
- **Correctif du « … » des tags + bulle de couleur (fait, 2026-11-27, branche `timon/task/83ab3732-…`, commits
  `c2d99c1` (correctif), `06b8da4` (palette), + ce commit de doc)** :
  - **Bug signalé à la recette** : engrenage → « Tags » → « … » d'un tag : rien ne se passait. Cause (D19) : un
    `DropdownMenu` dans l'`AnchoredPopover` de l'engrenage. « … » ouvre désormais une rangée d'actions dans le panneau
    (Renommer…, Couleur, Fusionner dans…, Supprimer en rouge), `aria-expanded`, une rangée à la fois ; Échap ferme la
    rangée sans fermer le popover. Clé `manage.actions` en/fr. Revue du reste de `src/client.js` : aucun autre
    `DropdownMenu` ni `AnchoredPopover` dans un `AnchoredPopover` (le menu des vues et les popovers de la barre de
    tags, des vues et du panneau Tag sont dans le widget, pas dans un popover).
  - **Test de non-régression** `test/settings-popover.test.mjs` (6 cas, src et lib) : une doublure de React **avec
    état** (useState/useRef/useEffect, re-rendu, démontage ; un `AnchoredPopover` fermé ne rend rien) pilote le widget :
    engrenage, « … », puis (a) aucun `DropdownMenu`/`DropdownMenuContent`/`AnchoredPopover` sous un `AnchoredPopover`,
    (b) les 4 actions dans le sous-arbre du popover et cliquables, Renommer fait apparaître le champ ; une rangée à la
    fois, « … » referme, Échap (rangée et champ) s'arrête à la rangée ; fusion et suppression confirmées après la
    fermeture du popover vont jusqu'au serveur puis rechargent tags et liste.
    **Avant le correctif** (code de `0207c18`, même test) : `# pass 0 / # fail 6`, dont « DropdownMenu is drawn inside
    the AnchoredPopover "rules.title"… » (src et lib) et « menus(...)[0].props.onClick is not a function ».
    **Après** : `# pass 6 / # fail 0`.
  - **Second retour de recette** (palette) : bulle « couleur actuelle » 18 px devant les pastilles (aussi pour un hex
    libre), coche blanche ou noire (`readableOn`) sur la pastille choisie ; `paletteState` (pure) ; clé
    `palette.current` en/fr. Tests : `paletteState` (casse, hors palette) et rendu bulle + coche dans `client-load`.
  - Tests : **147/147 verts** (138 au départ). README (« The widget ») mis à jour. Commits non signés
    (`gpg: signing failed: Pas d'agent en cours d'exécution`, `-c commit.gpgsign=false` comme les tâches précédentes).
  - **Non vérifié** (pas de navigateur) : le rendu réel, Échap dans un vrai `AnchoredPopover` (le code de Timon n'a
    pas pu être relu : seul le bundle est installé ; la doc dit « Escape closes it ») → recette R41-R46.

- **Direct iterations** (retours de l'utilisateur en direct, branche `main`) :
  - 2026-12-02 · Onglet Missions : missions lancées depuis une autre (délégation, tâche Kanban) repliées sous leur
    chat principal (compteur + flèche) ; filtre par agent multi-choix à côté des tags, combiné aux tags, à la
    recherche et aux archives, gardé dans les vues. Serveur : `parent_id` (lu de `parent_mission_id` de Timon) et
    `agents` (choix offerts) dans `GET /missions`, `?agents=a,b`, `filter.agents` des vues. Tests :
    `test/agents-grouping.test.mjs` ; double React partagé déplacé dans `test/react-double.mjs`. 160/160 verts.
  - 2026-12-02 · Recherche dans le contenu des conversations : `GET /missions?q=` interroge aussi l'index plein texte de
    Timon (`ctx.missions.search`, permission **`missions:transcript` ajoutée**, la section 2 l'excluait), ramène les
    conversations hors de la fenêtre récente, et renvoie `match` (extrait) affiché en gris sous le titre. Sans la
    permission, repli sur titres/agents/tags. Test de non-régression `test/content-search.test.mjs` (« programmation »).
  - 2026-12-02 · En-tête : les onglets Missions/Tâches prennent la place du titre du `Tile` (`aria-label` garde le nom
    du widget), l'icône Archives rejoint Actualiser et Réglages. Test `test/widget-layout.test.mjs` ; aide de montage
    du widget partagée (`mountWidget` dans `test/react-double.mjs`).
  - 2026-12-02 · Filtres repliés par défaut (icône entonnoir à côté de la recherche) ; une liste déroulante multi-choix
    pour les tags et une pour les agents (`FilterMenu`, lignes dans l'`AnchoredPopover`, D19) ; les valeurs choisies
    restent visibles en pastilles (`FilterPill`), un clic retire la valeur. `TagBar`, `AgentFilter` et `useWidth`
    supprimés (`fitPills`/`pillWidth` restent dans `logic.js`, testés, plus utilisés). Test dans `widget-layout`.
  - 2026-12-02 · Menu clic droit d'une mission (et touche menu / Maj+F10) : les entrées du menu de la liste Missions de
    Timon (lues dans son bundle 0.1.13, aucun slot n'expose cette liste ni son menu) via ses propres routes
    `/api/ui/missions/:id/{title,fork,pin,unpin,archive,unarchive,purge}` et `DELETE /api/ui/missions/:id` (arrêt),
    appelées par `fetch` avec la session de la personne (même origine) ; état épinglé lu par
    `GET /api/ui/missions?limit=1&pinned=1` ; îlot = `openInIsland({ type: '@timon/missions:chat', … })`.
    **Décision** : « Archiver » du menu archive dans le widget ET dans Timon (une seule notion d'archive pour la
    personne) ; le bouton groupé et le bouton du chat gardent l'archive du widget seule. `session_id` ajouté à
    `GET /missions`. Pas de « popup » (le bord `float` n'est pas offert aux plugins). Test `test/mission-menu.test.mjs`.
    **Non vérifié en vrai** : ces routes `/api/ui/*` ne sont pas une API de plugin documentée ; si une version de
    Timon les change, l'entrée échoue avec son message.
  - 2026-12-02 · Disposition : plus de ligne d'en-tête du `Tile` (ni titre ni actions ; `bodyClassName: 'p-0'`) ;
    Archives, Actualiser, Réglages (et la poignée de l'îlot) à droite de « Tout » « + » (`Views` prend `trailing`).
    Vues + onglets + recherche + filtres dans un bloc collant (`S.sticky`), repliable par une flèche en une ligne de
    résumé (`filterSummary`). Listes Tags et Agents visibles par défaut (l'entonnoir les masque) ; recherche par nom
    en tête de chaque liste, focus à l'ouverture, Entrée coche le premier (`matchOptions`, sans casse ni accents).
    État replié / filtres masqués gardé dans `localStorage` (`usePref`, clés `mission-tags:*`). Tests `widget-layout`.
  - 2026-12-02 · Clic droit → **Tags…** : le `TagPanel` du chat, ancré au point du clic, pour cette seule mission ; écrit
    par `POST /missions/bulk` (`ids: [id]`, source `user`), la ligne et les coches suivent. Test dans `mission-menu`.
  - 2026-12-02 · `CHANGELOG.md` créé (Keep a Changelog) : section « Unreleased » pour les itérations directes, 0.1.0 pour
    l'existant. Hors de `files` du paquet (le test du manifeste fige cette liste) ; pas de tag git `v0.1.0` encore.
  - 2026-12-02 · Bouton **Nouvelle mission** (crayon) juste après « + » des vues, calqué sur celui de la liste Missions de
    Timon (bundle 0.1.13 : `chatPage.newMissionWith`, ordre orchestrateur puis rôles coder/reviewer/merger/ops/
    librarian/research, agents temporaires exclus, un seul agent → ouverture directe, page `/chat?agent=…&fresh=1`).
    Agents lus par `GET /api/ui/agents` (session de la personne). Différence : le widget n'a pas d'agent courant, la
    liste couvre donc tous les projets, groupés. `newMissionChoices` / `newMissionPath` ; test `new-mission`.
  - 2026-12-02 · Ouvrir une mission ne recharge plus la page : `openHref` reprend `chatNavigationMode` de Timon
    (`app/src/lib/chat-navigation.ts`) — de `/chat` à `/chat`, `history.pushState` (seule la conversation change,
    îlots et widget restent montés) ; même adresse, rien ; sinon `ctx.navigate`. `targetPath` porte `agent=` (sans
    lui, `ChatRoute` n'affiche qu'une ligne « Chargement » le temps de résoudre l'agent : rechargement gardé dans ce cas).
  - 2026-12-02 · Le filtre (onglet, recherche, tags, ET/OU, agents, archives, groupes dépliés) est gardé en
    `sessionStorage` (`usePref(…, 'sessionStorage')`) : Timon remonte le widget quand la mission ouverte vit dans le
    workspace d'un autre projet, ou recharge la page. Ligne de la mission à l'écran (et celle du menu clic droit)
    sur fond `primary / 0.12`, `:active` plus marqué ; suivie par `popstate`, un événement après `pushState` et un
    relevé chaque seconde (les liens de Timon ne préviennent pas). Mission `running` : point `--warning` avec halo
    `ping`, comme `WorkingDot` du rail Missions de Timon. Test `keep-state`.

- **Ouvrir une mission dans la carte de chat du cockpit** (tâche Kanban, 2026-12-03) : un clic sur une ligne de
  mission, « Ouvrir ici » du menu clic droit ou une tâche qui a une mission appelle `openChat({ agent, missionId })`
  de `@timon/ui` (**API client 22**, branche `feat/sdk-open-chat` de timon-core, pas encore publiée) ; `true` → rien
  d'autre (la ligne passe en surbrillance), `false` / absent / exception → `openHref(targetPath(...))` comme avant.
  Îlots gauche/droite, Nouvelle mission et fork inchangés. Décision pure `openMode` dans `logic.js`. Réglage dans le
  popover de l'engrenage (D20). `apiVersion` reste 15. Tests : `openMode` + 5 cas de clic (src et lib) dans
  `test/widget.test.mjs` ; double `openChat` piloté par `globalThis.__mtOpenChat` et lignes de tâches dans
  `mountWidget` (`test/react-double.mjs`). 205/205 verts. README (section widget) et CHANGELOG [Unreleased].
  **Non vérifié en vrai** : aucune instance ne sert encore l'API 22 → recette R47 sur un Timon qui l'a.

## Journal des décisions

Chaque décision prise sans l'utilisateur : date, phase, décision, alternatives écartées, justification.

- **D1 — 2026-11-24, phase 1 — instance de dev non démarrée, tests sur doublures.** Une mission non
  surveillée ne peut pas lancer un daemon qui ne s'arrête pas (règle du runtime), l'écriture de
  `~/.timon-dev/…` a été refusée par le garde de permissions, et l'instance demande sa propre licence
  (`timon license activate`, geste de l'utilisateur qui engage un poste). Écarté : démarrer le daemon en tâche
  de fond (interdit), installer sur la Timon principale (interdit). Retenu : tests automatiques sur doublures
  fidèles (vraie migration SQLite, routeur Express minimal, `ctx.missions` bornée par compte comme le daemon)
  + `scripts/dev-instance.sh init|start|install|check` pour l'utilisateur ou une phase qui le pourra. Le test
  « via le vrai chargeur » reste à faire (cahier de recette R1).
- **D2 — 2026-11-24, phase 1 — liste des missions sans copie locale.** Voir 6.2. Écarté : stocker
  titre/agent à `mission_started` dès maintenant (doublon de données, à garder si la phase 3 montre un besoin
  de tri/recherche sur tout l'historique sans filtre de tag). Réversible : une migration 002 suffit.
- **D3 — 2026-11-24, phase 1 — tag feature : l'agent ne peut pas appeler la route avec sa session (6.1).**
  Mécanisme retenu pour la phase 2, le plus étroit qui marche pour tout compte :
  - garder `POST /missions/:id/feature` pour un utilisateur connecté (widget, CLI) ;
  - ajouter UNE route publique `POST /agent/feature` (manifeste `routes.publicPaths`, permission sensible
    `http:public`), corps `{ missionId, label }` : l'agent l'appelle avec `TIMON_API` et `TIMON_MISSION_ID` de
    son environnement (curl, consigne de la skill) ;
  - la route n'accepte qu'une mission **enregistrée par le plugin à `mission_started`** (table `seen_missions`
    `(mission_id, user_id, ended)`, remplie dans l'identité du propriétaire) et **pas encore terminée**
    (`mission_complete`) ; le tag est écrit pour ce propriétaire ; label validé (≤ 48 car.), un seul tag feature
    par mission. Timon borne déjà la route : 60 req/min/adresse, 64 Ko, POST cross-site refusé.
  - Risque accepté : un processus local qui connaît l'UUID d'une mission en cours peut changer son tag
    feature (effet cosmétique, compte du propriétaire uniquement).
  - Écartés : agent « boîte aux lettres » créé par le plugin + `messages:read` (crée un agent visible chez
    l'utilisateur, deux permissions sensibles, pas d'événement → sondage) ; lire la réponse de l'agent
    (`missions:transcript`, exclu par la section 2) ; dépendre du compte développeur.
  - **À confirmer par l'utilisateur à la recette** (ajout d'une permission sensible `http:public`). Si refusé :
    retirer la route publique, le tag feature reste posable à la main.
- **D4 — 2026-11-24, phase 2 — moteur de règles.** Projet = préfixe `[…]` entier, en tête de titre (espaces
  initiaux tolérés), **mis en capitales** (`[acme-web]` → `ACME-WEB` : les noms de tags sont uniques sans casse,
  autant afficher une seule forme), 48 car. max sinon ignoré. Agent = partie après le dernier point, mots séparés
  par tout caractère non alphanumérique (`-`, `_`), chacun capitalisé et collés (`code-reviewer` → `CodeReviewer`).
  Un tag du même nom existant (toute casse, posé à la main ou non) est **réutilisé** tel quel (couleur et kind
  gardés) : jamais de doublon. Écarté : forcer la couleur de la règle sur un tag existant (écraserait le choix
  de l'utilisateur). Réversible : une ligne dans `lib/rules.js`.
- **D5 — 2026-11-24, phase 2 — sources et priorités.** `user` > `agent` > `inherited` > `rule`. Une passe de
  règles (départ, changement de titre de la mission ; création, changement de titre ou d'agent de la tâche)
  rend les tags `rule` exactement égaux à ce que les règles donnent : un titre qui perd son préfixe perd son tag
  projet ; elle ne touche jamais un tag d'une autre source. Une règle désactivée n'ajoute plus rien et retire
  ses tags à la prochaine passe de la cible concernée (pas de nettoyage global). La couleur d'une règle vaut pour
  les tags qu'elle **crée** ensuite ; les tags existants gardent la leur (README le dit). Écarté : recolorer tous
  les tags d'un kind (perdrait un recoloriage individuel) — la phase 3 peut ajouter « appliquer aux existants ».
- **D6 — 2026-11-24, phase 2 — héritage tâche → mission.** Déclenché par `task_updated`/`task_created` dont
  l'instantané porte un `mission_id` (6.3) ; **une fois par paire** (table `task_missions`), donc un tag ajouté à
  la tâche pendant l'exécution n'est pas repoussé, mais une nouvelle mission (re-dispatch) reçoit le jeu courant.
  Un tag déjà sur la mission en `rule` passe en `inherited` (sinon un changement de titre de la mission retirerait
  un tag que la tâche portait). Écarté : propager en continu les changements de tags de la tâche (surprenant,
  écrit sur une mission en cours).
- **D7 — 2026-11-24, phase 2 — tag feature.** Une seule « case feature » par mission = les tags de kind
  `feature` + tout ce qu'un agent a posé ; un nouvel appel la remplace (les anciens tags restent dans le compte).
  Route utilisateur `POST /missions/:id/feature` → source `user`, gagne toujours ; route agent
  `POST /agent/feature` → 409 `feature_set_by_user` si l'utilisateur a choisi, 409 `feature_rule_disabled` si la
  règle feature est coupée, 404 si la mission n'est pas dans `seen_missions`, est terminée (`mission_complete`)
  ou a démarré il y a plus de **24 h** (borne ajoutée pour une fin manquée, ex. redémarrage du daemon). Sa
  réponse ne contient que `{ mission_id, feature }` (rien du compte). La skill est réécrite à chaque chargement
  sans lecture préalable : `skills:read` n'est pas demandé. Exemples de la skill neutres (pas ceux de la section 3).
- **D8 — 2026-11-24, phase 2 ouverte, tranchée par l'utilisateur le 2026-11-24 (implémentée en phase 4).** Quand
  l'utilisateur retire à la main un tag posé automatiquement (règle projet/agent, héritage, agent), sa décision
  l'emporte : aucune règle ne le remet, ni au prochain `mission_title_changed`, ni au `task_updated`, ni à
  l'héritage, ni l'agent avec le même libellé. Mise en œuvre : `PUT /missions/:id/tags` et `PUT /tasks/:id/tags`
  remplacent désormais **tout** le jeu ; un tag non `user` laissé de côté est supprimé et mémorisé dans
  `tag_exclusions` (migration 003, clé user_id + mission|task + id + tag). `addAuto` (règles, héritage) et
  `setMissionFeature` source `agent` ignorent un tag exclu. Remettre le tag à la main (PUT, ou
  `POST /missions/:id/feature` du même libellé) lève l'exclusion ; supprimer le tag du compte efface ses
  exclusions. Une exclusion vise un tag précis : un autre libellé de feature posé par l'agent passe toujours.
  Tests : `test/exclusions.test.mjs` (retiré → événement rejoué → reste absent ; vérifié en échec sans le
  correctif).
- **D9 — 2026-11-24, phase 2 — exemples de référence dans les tests.** Les titres de la section 3 sont repris
  tels quels dans `test/rules.test.mjs` et `test/feature.test.mjs` (demandé par la section 3) avec des agents
  fictifs `acme-*.coder` (section 10). Les tests sont hors de `files` : `--deny tss` reste propre.

- **D10 — 2026-11-24, phase 3 — pas de bundler.** Timon ne sert que `lib/client.js` et l'exemple i18n utilise
  esbuild, absent ici (et on n'installe rien). Retenu : `scripts/build.mjs` (≈40 lignes, Node seul) inline
  `src/logic.js` et les JSON ; `lib/client.js` est commité et un test échoue s'il est périmé. Écarté : `lib/client.js`
  écrit à la main avec les chaînes en dur (traductions non maintenables) ; ajouter esbuild en devDependency.
- **D11 — 2026-11-24, phase 3 — choix d'interface.** Éléments natifs (`button`, `input`, `select`, checkbox
  `role=switch`, `input type=color`) plutôt que les composants `@timon/ui` dont les props ne sont documentées qu'en
  gros : moins de risque de rendu cassé sans instance pour l'essayer. Seuls `Tile`, `createTranslator`,
  `formatRelativeTime` viennent de `@timon/ui`. Les réglages sont un panneau dans le widget (pas de page de
  réglages). Couleur de règle : enregistrée à la perte de focus du sélecteur. Les tags à 0 mission (ou 0 tâche
  dans l'onglet Tâches) ne s'affichent pas dans la barre, sauf s'ils sont sélectionnés. Les archives n'existent
  que pour les missions : l'interrupteur disparaît dans l'onglet Tâches.
  Pas de « appliquer la couleur aux tags existants » (D5) : le panneau le dit.

- **D12 — 2026-11-24, phase 4 — boutons du chat.** Slot `chat.message.action` déclaré dans `client.slots` ;
  `kind` reste `["widget"]` (point 5 de la section 6 : rien dans la doc n'exige un autre `kind` ; **non vérifié
  sans instance**, à confirmer à la recette R15). Deux enregistrements dans le slot (Tag, Archiver) qui renvoient
  `null` si `useChatMessage().role !== 'agent'` ou sans `missionId`. Un état par mission (tags + archive) partagé
  par tous les boutons de la conversation, lu par la nouvelle route `GET /missions/:id` (le widget n'a pas de
  route « une mission » ; 404 hors compte, 401 sans compte). Popover = `AnchoredPopover` (`sheet`, 280 px),
  cases natives, création = nom + sélecteur de couleur (`#6366f1` par défaut), nom refusé côté client si vide, long
  ou doublon (toute casse), 409 serveur affiché. Le `PUT` envoie toujours le jeu complet (D8). Écarté : composants
  `@timon/ui` autres que `MessageActionButton` et `AnchoredPopover` (même raisonnement que D11).

- **D13 — 2026-11-24, phase 5 — vues.** Une vue stocke `{ tags, match, q, archived }` (déjà le format du serveur).
  Appliquer une vue remplace tout le filtre du widget et ouvre l'onglet Missions (les vues ne portent pas d'onglet) ;
  les tags supprimés depuis sont écartés à l'application. `archived: 'only'` (posable par l'API) s'affiche comme
  « voir les archives ». Réordonner = flèches ↑ ↓ + une route `PUT /views/order` atomique (écarté : glisser-déposer,
  invérifiable sans navigateur ; écarté : `PATCH position` un par un, états intermédiaires en doublon). Suppression
  confirmée par `window.confirm`. Pas de vue « par défaut » appliquée au chargement (surprenant, réversible plus tard).

- **D14 — 2026-11-24, phase 6 — pas d'instance vierge, pas de comptes créés.** Même blocage que D1 (daemon qui ne
  s'arrête pas interdit à une mission non surveillée, licence = geste de l'utilisateur, `~/.timon-dev` hors des
  droits). Le pré-ship a donc été fait sur le dossier et sur une archive assemblée à la main ; l'installation
  réelle, disable/enable et le rendu sont des étapes de la recette (R1, R25-R28). Aucun identifiant ni mot de
  passe n'a été inventé : l'utilisateur choisit les siens à R1.3. Écarté : écrire des comptes fictifs dans le
  dépôt (donnée de sécurité sans objet, et paquet sans identité).

- **D15 — 2026-11-24, refonte UI (retour de recette) — interface légère sur le kit.** Remplace D11 et la partie
  interface de D12 : la recette réelle a montré que les éléments natifs stylés à la main donnaient une interface
  « cassée ». Choix, tous réversibles dans `src/client.js` :
  - **Kit** : `Button` (ghost, icône 24 px) dans un `Tooltip` pour Actualiser / Réglages / Archives (le tooltip
    reprend le nom accessible), `Input` 26 px, `Switch` pour les règles, `DropdownMenu` pour gérer une vue,
    `AnchoredPopover` pour tout panneau, `confirmAction` (dialogue de Timon) au lieu de `window.confirm`. Onglets,
    pastilles et chips restent des `button` natifs stylés par tokens : le kit n'a ni onglets ni chips.
  - **Feuille de style minimale** (`mtg-*`, injectée une fois, retirée au déchargement) : seul moyen d'avoir survol,
    focus visible et le « … » qui n'apparaît qu'au survol/focus sans classe Tailwind arbitraire. Sur écran tactile
    (`hover: none`) le « … » reste visible. Écarté : tout en `onMouseEnter` (pas de focus clavier, plus de code).
  - **Vues** : chip « Tout » (= aucun filtre, remplace « Effacer les filtres ») puis les vues, puis « + ». Le « + »
    ouvre un popover à un champ, Entrée enregistre. « Renommer… » rouvre ce même popover ancré sur la chip.
    Monter/descendre deviennent « Déplacer à gauche/droite » (les chips sont en ligne). Une vue n'est marquée
    active que si « Tout » ne l'est pas (une vue vide égale « Tout »).
  - **Recherche** : sur la ligne des onglets (avec l'icône archives), base 90 px, min 72 px ; à 240 px elle passe
    sous les onglets (la ligne wrap) mais garde 26 px de haut. Échap vide le champ, une croix aussi.
  - **Filtre par tags** : pastilles 18 px / 11 px, point de couleur + nom sur fond teinté (`rgba` 13 %, 30 % et
    liseré quand choisie) ; le nombre qui tient sur 2 lignes est calculé (`fitPills`) d'après la largeur mesurée
    (`ResizeObserver`) et une largeur estimée par caractère ; le reste derrière « +N », qui ouvre la liste
    complète (cliquable). « +N » est mis en évidence si un tag caché est choisi. Toggle « Tags : tous / un des »
    en texte souligné pointillé, seulement à partir de 2 tags choisis. Écarté : mesurer chaque pastille dans le
    DOM (deux rendus, saut visuel) ; l'estimation peut laisser un peu de place libre, jamais une 3ᵉ ligne
    sauf pastille plus large que la barre (bornée à 140 px).
  - **Palette** : 8 couleurs (bleu, vert, rose = défauts des règles ; indigo = défaut d'un nouveau tag ; ambre,
    rouge, sarcelle, ardoise). Réglages : palette + champ hex facultatif (Entrée ou perte de focus, `#abc` accepté).
    Panneau Tag du chat : la palette seule, dans un mini panneau sous le champ (pas un 2ᵉ popover empilé, qui se
    fermerait avec le premier au clic extérieur).
  - **Lignes** : un seul bouton par ligne (toute la ligne ouvre la mission), titre tronqué, méta grise
    « agent · âge · statut », 3 pastilles 16 px puis « +N » (nom des autres en infobulle).
  - **Panneau Tag** : 240 px, une ligne par tag (point, nom, coche, `aria-pressed`) ; un seul champ « Nouveau tag… »
    avec sa pastille de couleur ; Entrée crée et coche. Plus de bouton « Ajouter ».
  - `handle ?? poignee` rendu dans les actions de la `Tile` (API 17 / avant). `apiVersion` reste 15 : `handle` est
    simplement absent sur une Timon plus ancienne.

- **D16 — 2026-11-27, actions groupées.** Choix pris sans l'utilisateur, tous réversibles :
  - **Serveur.** La visibilité de chaque id est lue d'abord (`ctx.missions.get` / `ctx.kanban.get`, en parallèle,
    asynchrone), puis toutes les écritures se font dans **une** transaction synchrone (une transaction ne peut pas
    attendre une lecture asynchrone). Un tag ajouté devient `user` (inséré, ou promu s'il venait d'une règle) et son
    exclusion est levée ; un tag retiré non `user` est exclu (D8) ; un tag retiré absent de la cible ne crée pas
    d'exclusion (comme `PUT`) ; les tags non nommés ne bougent pas. `archive` absent = archives inchangées. Une
    requête qui ne change rien, ou `archive` sur `/tasks/bulk`, répond 400 (même règle que les `PATCH`). Tous les ids
    ignorés → 200 avec `updated: []`. Ids en double dédoublonnés. Écarté : 404 au premier id inconnu (une sélection
    peut contenir une mission supprimée entre-temps).
  - **Case à cocher dessinée** (`button role=checkbox`, `aria-checked` true/false/`mixed`, tokens) : le kit n'a pas de
    checkbox (doc /plugins/ui-kit). Invisible tant que la ligne n'est ni survolée ni focalisée, visible partout dès
    qu'une sélection existe et toujours sur écran tactile (`mtg-row` / `mtg-check` / `mtg-selecting` dans STYLES). Sa
    place est réservée (pas de saut de mise en page au survol) : 18 px pris au titre.
  - **Clic sur la ligne** = ouvrir la mission, même en mode sélection ; seule la case sélectionne (écarté : un clic
    de ligne qui sélectionne en mode sélection, surprenant). Maj+clic sur une case : la plage depuis la dernière case
    cliquée prend le nouvel état de la case cliquée. La case « tout le visible » devant le compteur coche tout ce qui
    est listé, ou décoche tout si tout l'est.
  - **Barre** : remplace toute la ligne onglets + recherche + archives (à 240 px, pas la place pour les deux).
    Conséquence : les onglets sont cachés pendant une sélection, on en sort d'abord (Échap, ✕) ; le changement
    d'onglet vide quand même la sélection dans le code (`changeTab`), au cas où un autre chemin y mènerait.
    À l'utilisateur de dire s'il préfère garder les onglets visibles dans la barre.
    Archiver devient Désarchiver seulement si **toutes** les missions choisies sont archivées.
  - **Panneau Tag** : extrait de `TagControl` en `TagPanel`, partagé avec le chat. Clic sur un tag coché partout →
    retiré de toutes les lignes ; partiel ou vide → ajouté à toutes. Créer un tag depuis la barre l'ajoute à toute la
    sélection.
  - **Vider la sélection** : Échap (dans le widget seulement : l'Échap d'un popover, dans un portail, le ferme sans
    vider), ✕, changer d'onglet, appliquer une vue ou « Tout ». Une ligne qui quitte la liste (filtre, archivage avec
    archives masquées) quitte la sélection : une action groupée ne touche jamais une ligne invisible.
  - **Après l'action** : la liste est corrigée en place (tags, archive ; une mission archivée disparaît si les archives
    sont masquées), seuls les tags sont relus (compteurs de la barre de filtre). Une ligne qui ne porte plus le tag
    filtré reste affichée jusqu'au prochain rechargement (moins déroutant que de la voir disparaître sous le curseur).
    `skipped` non vide → note « N missions ignorées » sous le compteur ; erreur réseau → « indisponible ».
- **D17 — 2026-11-27, gestion des tags — fusion, alias, export/import.** Tous réversibles.
  - **Fusion** `POST /tags/:id/merge { intoId }` : une affectation déplacée garde sa source ; quand les deux tags sont
    sur le même élément, la plus forte reste (D5 : user > agent > inherited > rule). Les vues remplacent l'id (sans
    doublon). Les exclusions D8 de la source passent sur la cible, **sauf** sur un élément qui porte désormais la cible
    (jamais une exclusion à côté du tag qu'elle exclut). La cible garde nom, couleur et kind. Le tout en une transaction.
  - **Alias** (migration 004) : le nom de la source (en minuscules) et les alias qu'elle avait déjà pointent vers la
    cible. `ensureTag` (règles projet/agent, feature de l'agent, héritage) les suit : une règle ne recrée pas le nom
    fusionné. Un vrai tag gagne toujours : créer ou renommer un tag avec ce nom supprime l'alias (écarté : refuser ce
    nom en 409, surprenant pour l'utilisateur qui ne voit pas les alias). Supprimer la cible supprime ses alias. Les
    alias sont visibles dans `GET /tags` (`aliases`) mais l'interface ne les montre pas encore (pas demandé).
  - **Export** : tags par nom (jamais d'id), ordre déterministe ; contient aussi `exclusions` (sinon un import
    remettrait des tags retirés à la main) et `rules` (seulement celles que le compte a modifiées).
  - **Import `mode: 'merge'`** (seul mode) : ajoute, ne supprime ni ne renomme jamais. Tag rapproché par nom sans casse
    (ou par alias local) → `merged`, couleur et kind locaux gardés ; sinon créé avec la couleur, le kind et la date de
    l'export → `created`. Affectations, archives et exclusions : seulement pour les missions/tâches que `ctx.missions.get`
    / `ctx.kanban.get` trouvent pour l'appelant (les autres, y compris celles d'un autre compte, sont comptées une fois
    par id distinct dans `skipped`). Une affectation déjà là prend la source la plus forte (jamais affaiblie) ; une
    affectation exclue ici (D8) n'est pas remise. `assigned` = affectations nouvelles. Vue de même nom (sans casse) :
    son filtre est remplacé ; nouvelle vue sinon. Règle : une règle déjà modifiée ici est gardée (écarté : écraser les
    réglages locaux). Alias : ajouté si le nom est libre ici. L'export entier est validé avant toute écriture (400
    `unsupported_format` pour un format/version inconnus, 400 `invalid` avec l'entrée fautive sinon). Rejouer donne le
    même état (test). Écarté : un mode `replace` (destructif, pas demandé).
  - **Taille** : 25 MB côté daemon pour une route avec session (64 KB = routes publiques seulement) → pas de découpage.
  - **Interface** : section « Tags » sous les règles dans le popover de l'engrenage (séparateur, pas d'onglet : moins de
    code, popover déjà sur 264 px) ; liste bornée à 220 px avec défilement, popover `maxHeight: 560`. Renommer = champ en
    place (Entrée, Échap), Couleur = palette sous la ligne, Fusionner = liste des autres tags sous la ligne puis
    `confirmAction` (non destructif : rien n'est perdu), Supprimer = rouge + `confirmAction` destructif. Les erreurs
    reprennent les messages du panneau Tag (`chat.error.*`). Après chaque geste, le widget recharge tags et liste.
    Import : la réponse 400 affiche « format non pris en charge », 413 « fichier trop volumineux ».
- **D18 — 2026-11-27, outillage — approbation de mise à jour de l'instance de dev.** `scripts/dev-instance.sh approve`
  écrit lui-même `update-approval.json` dans le dossier de dev ; `start` sort en 75 (le code de redémarrage de Timon,
  `RESTORE_EXIT_CODE`, et `EX_TEMPFAIL`) au lieu de laisser le daemon échouer. Choix :
  - **Règle copiée, pas importée** : ~40 lignes de JS dans le script reprennent `updateNeedsApproval` et
    `compareVersions` (semver, pré-versions). Écarté : importer `dist/data-version.js` (charge `better-sqlite3` et des
    modules internes, se casserait au moindre déplacement) ; `timon update approve` (vise `~/.timon` sans `TIMON_HOME`,
    et même avec, `apply` toucherait le service principal).
  - **`timon.db` présent sans `data-version`** : traité comme une version antérieure (c'est la règle de Timon, « legacy
    0.1.0 ») → `start` bloque, `approve` approuve. **Pas de `timon.db`** : rien à approuver, `start` continue.
  - **Version illisible** (ni semver d'un côté ni de l'autre) : `start` bloque comme Timon, mais `approve` refuse
    (code 65) plutôt que d'approuver à l'aveugle. Cas jamais vu ; à trancher à la main s'il arrive.
  - Une approbation qui nomme une autre version ne compte pas ; `approve` déjà fait ne réécrit pas le fichier.
  - `start` n'approuve jamais tout seul : l'approbation reste un geste explicite (elle déclenche copie + migration).
- **D19 — 2026-11-27, correctif du « … » des tags (retour de recette) + couleur actuelle des palettes.** Remplace, pour
  la gestion des tags, le `DropdownMenu` de D15/D17.
  - **Règle** : aucun composant du kit qui ouvre son propre portail (`DropdownMenu*`, un autre `AnchoredPopover`) à
    l'intérieur d'un `AnchoredPopover`. Son contenu s'ouvre sous le popover (`z-50` < `z-60`), et l'`AnchoredPopover`
    se ferme sur tout appui hors de son panneau, ce qui démonterait ce qu'on vient d'ouvrir. `Tooltip` n'est pas visé
    (on ne clique pas dedans). Écarté : monter le `z-index` du menu (le second point resterait cassé).
  - **Rangée d'actions** : « … » ouvre ou ferme, sous la ligne du tag, des boutons texte compacts Renommer…, Couleur,
    Fusionner dans… (grisé s'il n'y a qu'un tag), Supprimer (rouge). Le bouton de l'éditeur ouvert est enfoncé
    (`aria-pressed`) ; recliquer le replie. Une seule rangée ouverte. Le « … » reste visible tant que sa rangée est
    ouverte (`.mtg-more[aria-expanded=true]`). Échap n'importe où dans la rangée (actions, champ, palette, liste de
    fusion) : `preventDefault` + `stopPropagation`, rangée fermée, focus rendu au « … » ; sans rangée ouverte, Échap
    remonte au popover, qui se ferme.
  - **Confirmations** (`confirmAction`) : son dialogue est hors du panneau, donc **le popover se ferme dès qu'on clique
    dans le dialogue** (Annuler comme Confirmer). L'action confirmée va quand même au bout : après la réponse, le code
    n'utilise que `call` et `onChanged` (venus du widget, toujours monté), les `setState` restants sont sans effet une
    fois démonté. **Ce que voit l'utilisateur** : il confirme, le popover se ferme, le widget se recharge (tag fusionné
    ou supprimé disparu de la barre et des lignes). Rouvrir l'engrenage montre la liste à jour. Limite acceptée : une
    erreur serveur à ce moment-là n'est pas affichée (le message d'erreur vivait dans le popover fermé). Écarté :
    remonter l'action dans le widget (aucun gain visible tant que l'appel aboutit).
  - **Palette** (second retour de recette) : la couleur choisie n'était signalée que par un anneau fin. Chaque palette
    (règles, couleur d'un tag, mini-palette du panneau Tag) commence par une bulle 18 px remplie de la couleur
    courante, liseré `--border`, `title` + `aria-label` « Couleur actuelle : #… » (« — » et bulle vide pour une couleur illisible) ;
    la pastille correspondante (casse ignorée) porte en plus une coche blanche ou noire selon `readableOn` ; une
    couleur hors palette ne coche rien mais garde sa bulle. Le champ hex garde la valeur en placeholder et se vide
    après un enregistrement (déjà le cas). Infobulle = `title` natif (pas de `Tooltip` du kit dans un popover).
- **D20 — 2026-12-03, ouverture dans la carte de chat du cockpit (`openChat`, API client 22).**
  - **Détection sans relever `apiVersion`** : `import * as timonUi from '@timon/ui'` puis
    `typeof timonUi.openChat === 'function'`. Timon sert `@timon/ui` comme un vrai module ES de `export const …`
    (`app/src/lib/plugin-host/platform-modules.ts`) : un import nommé d'un export absent est une erreur de liaison qui
    empêcherait tout le plugin de charger sur un Timon < 22. `scripts/build.mjs` ne touche pas cet import. Relever
    `apiVersion` à 22 ferait refuser le plugin par le Timon.app actuel : écarté. Forme confirmée par timon-core.
  - **Réglage côté navigateur** (`usePref('openInChatCard', true)`, `localStorage`, clé `mission-tags:openInChatCard`) :
    les préférences d'affichage du widget (filtres montrés, bloc replié) vivent déjà là ; les seuls réglages serveur de
    l'engrenage sont les règles d'auto-tag, données du compte et non affichage. Pas de route ni de migration.
  - **Interrupteur toujours affiché**, même sur un Timon < 22 (la ligne d'aide dit qu'il faut l'API 22) : le masquer
    selon la version aurait caché le réglage sans explication. Sans `openChat`, il ne change rien de visible.
  - **Repli** : `openChat` qui renvoie autre chose que `true` ou qui lève → `openHref` comme avant (une carte dans une
    zone masquée renvoie `false`).
  - **Surbrillance** : la carte ne change pas l'adresse de la page ; le widget retient la mission prise par la carte
    pour la page du clic (`inCard`), oubliée dès qu'une adresse est ouverte (`openHref`).

## Cahier de recette

Rempli phase après phase, finalisé en phase 6. C'est ce que l'utilisateur lit à la fin.

### ⚠ Prérequis constatés à la première tentative de recette (2026-11-24, orchestrateur)

1. **Licence : seulement en Timon 0.1.7.** En **0.1.9** (version de la recette réelle du 2026-11-24), le plugin
   non signé se charge **sans licence** dès que `developer.unsignedPlugins: true` est dans la config de
   l'instance de dev : log `[plugins] mission-tags@0.1.0 actif`. En 0.1.7 seulement, une Timon sans licence
   (`licence=unlicensed:missing`) ignorait tout plugin non signé (`[plugins] mission-tags ignored (unsigned):
   SIGNATURE absent`) : R1.2 (licence) ne sert que sur cette version. La version gratuite ne permet qu'un
   compte : R1.6 et R7 (deux comptes) exigent toujours une licence pro.
2. **Ports.** La Timon principale occupe 3010 (daemon) **et 3110 (interface, `app.listen.port`)**.
   L'instance de dev utilise donc **3210 (daemon) et 3220 (interface)** ; le script refuse 3010 et 3110.
3. **`npm` introuvable** pour `timon plugin add` : Node vient d'asdf, dont les shims ne sont pas dans le PATH
   des shells non interactifs. Préfixer : `export PATH="$HOME/.asdf/shims:$PATH"`. Les tests se lancent avec
   `node --test test/*.test.mjs` une fois ce PATH posé.
4. **Interface web de l'instance de dev : `app.enabled: true`.** Sans lui, le log affiche
   `[web-app] disabled (app.enabled = false)` et rien ne répond sur 3220. `sh scripts/dev-instance.sh init`
   l'écrit désormais (`"app": { "enabled": true, "listen": { … 3220 } }`) ; une config déjà créée est gardée,
   le script avertit alors s'il n'y trouve pas `"enabled": true` (l'ajouter à la main dans `"app"`). L'interface
   s'ouvre ensuite sur **http://127.0.0.1:3220**. La Timon de dev charge le plugin par un lien symbolique vers
   ce dépôt : après un merge, recharger la page suffit.
5. Toutes les commandes `timon` vers l'instance de dev demandent les deux variables :
   `TIMON_HOME=~/.timon-dev/mission-tags TIMON_API=http://127.0.0.1:3210` (`sh scripts/dev-instance.sh env`
   les affiche).
6. **Après une mise à jour de Timon (constaté 0.1.9 → 0.1.10, 2026-11-27) : approuver les données de dev.**
   La nouvelle version n'ouvre pas des données écrites par l'ancienne sans approbation. `start` le détecte
   **avant** de lancer le daemon : il affiche les deux versions, la commande à lancer, et sort avec le code **75**
   sans rien écrire. Lancer alors `sh scripts/dev-instance.sh approve` : il affiche la version installée et
   celle de `~/.timon-dev/mission-tags/data-version`, et n'écrit `update-approval.json` dans ce dossier
   (`{ "version": "0.1.10", "approvedAt": <ms> }`) que si la version installée est plus récente. Puis relancer
   `start` : Timon copie les données dans `backups/pre-0.1.10/`, puis les migre. **Ne jamais lancer
   `timon update apply` ni `timon update approve`** (ce que propose le message d'erreur de Timon) : sans
   `TIMON_HOME`, ils visent la Timon principale, et `apply` relance son service. Le script refuse
   `~/.timon`, ce qui est dessous, un lien qui y mène et tout chemin contenant `..` (code 64).

### Phase 1 — ce que les tests automatiques prouvent déjà (pas à refaire à la main)
CRUD des tags (nom, couleur, doublon sans casse → 409), CRUD et ordre des vues, règles par défaut puis
modifiées, archive / désarchive / filtres `archived`, filtres par tags (`all`/`any`) et texte, un compte B ne
voit ni ne modifie rien du compte A, mission d'un autre compte ou inconnue → 404, requête sans compte → 401,
le prompt et le résumé d'une mission ne sortent jamais.

### Phase 1 — à vérifier à la main (instance de dev, pas la Timon principale)
- **R1. Installer le plugin sur une instance de dev.** Depuis le dossier du plugin :
  1. `sh scripts/dev-instance.sh init` → écrit `~/.timon-dev/mission-tags/timon.config.json` (daemon 3210, interface 3220
     activée par `app.enabled: true`, `developer.unsignedPlugins: true`).
  2. Timon 0.1.7 seulement : `TIMON_HOME=~/.timon-dev/mission-tags timon license activate <clé>`. En 0.1.9, rien à faire.
  3. Dans un terminal dédié : `sh scripts/dev-instance.sh start` → le daemon de dev écoute sur 3210 (Ctrl-C
     l'arrête). Créer le premier compte dans l'app sur `http://127.0.0.1:3210` (identifiants au choix,
     à noter ici en phase 6).
  4. `sh scripts/dev-instance.sh install` puis `TIMON_HOME=~/.timon-dev/mission-tags timon plugin list` →
     `mission-tags` est `active` (pas `skipped:migration`).
  5. Ouvrir le cockpit, ajouter la carte « Mission tags » → elle affiche « 0 tags ».
  6. Donner le rôle d'un second compte avec `plugin:mission-tags`, créer un tag avec le premier, vérifier que
     la carte du second affiche toujours « 0 tags ».
- **R2. Point à confirmer (D3)** : accepter la permission sensible `http:public` pour que les agents posent le
  tag feature eux-mêmes.
- **R3. Point à confirmer (section 7)** : la remarque illisible sur la règle « agent ». Règle appliquée en
  phase 2 : partie après le dernier point, en CamelCase (`acme-web.coder` → `Coder`,
  `acme.code-reviewer` → `CodeReviewer`). Dire si la remarque visait autre chose.

### Phase 2 — ce que les tests automatiques prouvent déjà (pas à refaire à la main)
Les deux exemples de la section 3 (tags projet bleu, agent vert, feature rose posé par la route agent) ; pas de
préfixe → pas de tag projet sans erreur ; préfixe en minuscules mis en capitales ; changement de titre qui
déplace ou retire le tag projet ; tag manuel jamais écrasé ni retiré par une règle (même nom en autre casse
réutilisé, couleur gardée) ; règle désactivée / couleur modifiée ; écho du plugin ignoré ; sous-mission
(`origin` agent) taggée chez son propriétaire ; événements écrits dans le compte du propriétaire seulement ;
tags d'une tâche (règles + manuels) passés à sa mission, une fois par paire, et de nouveau à un re-dispatch ;
`GET /tasks` sans description ni commentaires, filtres tag/texte, isolation A/B, 404/400/401 ; route agent :
un seul tag feature, 404 mission inconnue / terminée / > 24 h, 409 choix utilisateur ou règle coupée, 400 entrée
invalide, réponse sans données du compte ; `apply(ctx)` branche routes, événements et skill, et survit à une
skill impossible à écrire.

### Phase 2 — à vérifier à la main (instance de dev de R1, pas la Timon principale)
Prérequis : R1 fait (instance sur le port 3210, plugin installé, compte créé). Les réponses JSON se lisent dans
le navigateur connecté à l'instance de dev, à l'adresse indiquée (le navigateur porte la session).
- **R4. Permissions sensibles à l'installation.** À l'étape R1.4, la fiche d'installation liste `skills:write`
  et `http:public` comme sensibles → les accepter (c'est R2). `TIMON_HOME=~/.timon-dev/mission-tags timon plugin list`
  → `mission-tags` `active`.
- **R5. Tags automatiques d'une mission + tag feature de l'agent (le vrai test de D3).**
  1. Dans l'app de dev, créer un agent `acme-web.coder` (n'importe quel backend), puis dans **Agents** lui
     attacher la skill `mission-tags-feature` → la skill apparaît dans la liste des skills (installée par le plugin).
  2. Lui lancer une mission dont le titre commence par `[ACME-WEB]` (ex. « [ACME-WEB] Add a contact form »,
     renommer la conversation si le titre généré n'a pas le préfixe).
  3. Ouvrir `http://127.0.0.1:3210/api/plugins/mission-tags/missions` → la mission porte `ACME-WEB`
     (`#3b82f6`, `source: rule`), `Coder` (`#22c55e`, `rule`) et, après la première réponse de l'agent, un tag de
     kind `feature` (`#ec4899`, `source: agent`) de ~3 mots.
  4. Si le tag feature manque : regarder dans la conversation la commande `curl` de l'agent et sa réponse
     (404 = mission non vue par le plugin ; 404 `plugin_unknown` = l'agent a envoyé un en-tête `Authorization`).
- **R6. Héritage tâche → mission.** Créer une tâche Kanban « [ACME-API] Demo task » assignée à `acme-web.coder`.
  1. `http://127.0.0.1:3210/api/plugins/mission-tags/tasks` → la tâche porte `ACME-API` et `Coder`.
  2. Quand le dispatcher l'a lancée (statut IN_PROGRESS), `…/missions` → sa mission porte `ACME-API` et `Coder`
     en `source: inherited`.
- **R7. Deux comptes.** Avec le second compte de R1.6, refaire R5.2 : ses tags n'apparaissent pas dans
  `…/missions` du premier compte, et inversement.

### Phase 3 — ce que les tests automatiques prouvent déjà
Le `lib/client.js` livré est bien le build de `src/` et `locales/` ; il n'importe que `react` et `@timon/*` ;
chaque clé de traduction lue existe en anglais et `fr.json` n'a pas de clé en trop ; construction de la requête
de liste (tags, mode, texte, archives), bascule et nettoyage de la sélection, couleur de texte lisible sur
chaque pastille, cible du clic, tri des tags. **Le rendu n'est pas testé automatiquement.**

### Phase 3 — à vérifier à la main (instance de dev de R1)
Prérequis : R1 fait, au moins quelques missions dont une `[ACME-WEB] …` (voir R5), et `sh scripts/build.mjs`
inutile (déjà commité).
- **R8. Afficher le widget.** Cockpit → ajouter la carte « Mission tags » → onglet Missions listé, chaque ligne
  avec agent, âge relatif, statut, pastilles colorées. Résultat attendu : pas d'erreur, âge lisible (si
  l'âge manque ou est faux, c'est le format de date : à signaler).
- **R9. Filtrer.** Cliquer `ACME-WEB` → seules ses missions restent, la pastille est cerclée. En cliquer une
  deuxième → le choix « Tous / Un des tags » apparaît et change le résultat. Taper une partie d'un titre →
  liste réduite. « Effacer les filtres » remet tout. Onglet Tâches : mêmes filtres, pas d'interrupteur d'archives.
- **R10. Ouvrir.** Cliquer le titre d'une mission → la conversation s'ouvre ; d'une tâche lancée → sa mission ;
  d'une tâche non lancée → le Kanban. Au clavier : Tab jusqu'au titre, Entrée ; flèches gauche/droite sur les onglets.
- **R11. Archives.** (Les boutons du chat viennent en phase 4.) Archiver via
  `POST /api/plugins/mission-tags/missions/<id>/archive` (outil de dev du navigateur ou curl avec la session) →
  la mission disparaît du widget ; « Voir les archives » la ramène, grisée « Archivée ».
- **R12. Couleurs des règles.** Réglages → changer la couleur de « Projet », fermer le sélecteur → lancer une
  mission `[NEWPROJ] …` → sa pastille a la nouvelle couleur ; `ACME-WEB` garde l'ancienne. Décocher
  « Feature » → plus de tag feature posé par les agents.
- **R13. Largeur et thème.** Placer le widget dans une colonne du chat à 240 px : rien ne déborde, les textes
  se replient. Tester le thème clair et le sombre : pastilles lisibles, bordures visibles.
- **R14. Langue.** Passer l'interface en français : titres, boutons, compteur (« 1 élément » / « 3 éléments »).

### Phase 4 — ce que les tests automatiques prouvent déjà
D8 : un tag de règle, d'héritage ou posé par l'agent, retiré à la main, ne revient ni par `mission_title_changed`,
ni par `task_updated`, ni par re-dispatch, ni par un nouvel appel de l'agent ; le remettre à la main lève
l'exclusion ; exclusions par compte, effacées avec le tag. `PUT` remplace tout le jeu. `GET /missions/:id`
(tags, archive, 404 autre compte, 401). Validation du nom d'un nouveau tag. Manifeste : slot déclaré, build à
jour. **Le rendu des boutons n'est pas testé automatiquement.**

### Phase 4 — à vérifier à la main (instance de dev de R1)
Prérequis : R1 fait, une conversation avec au moins une réponse d'agent.
- **R15. Boutons visibles.** Ouvrir la conversation → sous chaque réponse de l'agent, après Copier / Répondre,
  deux icônes : étiquette (Tag) et boîte (Archiver). Rien sous vos propres messages. Si les icônes manquent :
  ouvrir la console du navigateur, l'erreur dit quel slot ou `kind` est refusé (point 5 de la section 6).
- **R16. Poser et retirer un tag.** Cliquer Tag → le panneau liste vos tags ; cocher un tag → l'icône reste
  « active » ; recharger la page → le tag est toujours là, et dans le widget (bouton Actualiser). Décocher → disparu.
- **R17. Créer un tag.** Dans le panneau, taper un nom + choisir une couleur + Ajouter → le tag est créé, coché sur
  la mission, visible dans le widget avec cette couleur. Un nom déjà pris (autre casse) → message, rien créé.
- **R18. D8.** Sur une mission `[ACME-WEB] …`, décocher `ACME-WEB` (tag de règle) → le renommer dans la
  conversation (autre titre avec le même préfixe) → le tag ne revient pas. Le recocher → il revient, comme le vôtre.
- **R19. Archiver.** Cliquer Archiver → la mission disparaît du widget, « Voir les archives » la ramène ; le bouton
  est enfoncé, son libellé devient « Désarchiver » ; le recliquer la désarchive. La liste native de gauche ne change pas.
- **R20. Clavier et petit écran.** Tab jusqu'à Tag, Entrée ouvre le panneau, Échap le ferme et rend le focus ;
  sur un écran étroit le panneau s'ouvre en feuille.

### Phase 5 — ce que les tests automatiques prouvent déjà
CRUD des vues et leur ordre, `PUT /views/order` (ids inconnus, doublons, non listées, isolation A/B), une vue
appliquée à `GET /missions`, conversion filtre ↔ état du widget, comparaison de filtres, déplacement, validation du
nom. **Le rendu du panneau n'est pas testé automatiquement.**

### Phase 5 — à vérifier à la main (instance de dev de R1)
Prérequis : R1 fait, quelques missions taguées (R5, R16).
- **R21. Enregistrer.** Dans le widget, cliquer un tag, taper « Backend » dans le champ du panneau Vues, Enregistrer →
  la vue apparaît, marquée (filtre identique). Un nom déjà pris (autre casse) → message, rien créé.
- **R22. Rappeler.** « Effacer les filtres », puis cliquer la vue → le tag est re-sélectionné, la liste se filtre ;
  recharger la page, la vue est toujours là. Essayer avec recherche texte, « Un des tags » et « Voir les archives ».
- **R23. Modifier.** ↻ avec d'autres filtres → la vue les prend ; ✎ renomme (Entrée valide, Annuler ferme) ;
  ↑ ↓ changent l'ordre (conservé après rechargement, premier ↑ et dernier ↓ grisés) ; ✕ demande confirmation puis
  supprime sans toucher aux tags ni aux missions. Supprimer un tag utilisé par une vue, puis l'appliquer : pas d'erreur.
- **R24. Clavier et 240 px.** Tab parcourt les boutons de la vue, Entrée active ; en colonne étroite les boutons
  passent à la ligne sans déborder ; thèmes clair et sombre lisibles ; interface en français.

### Phase 6 — recette finale (à lire en premier)
**Ce que les tests automatiques prouvent déjà** : 85 tests (stockage, routes, isolation entre comptes, règles,
événements, héritage, tag feature de l'agent, exclusions D8, vues, chargement du client avec doublures, `fr.json`
complet, build à jour) et `timon plugin check` sans erreur autre que « non signé » / « npm absent ».
**Ce qu'aucun test ne prouve** : le rendu dans Timon, l'installation réelle, la vraie route de l'agent (R5).

- **R25. Installer l'archive sur une instance vierge.** Dans le dossier du plugin : `npm pack` (génère le `.tgz`),
  puis après R1.1-R1.3 : `TIMON_HOME=~/.timon-dev/mission-tags timon plugin add ./timon-plugin-mission-tags-0.1.0.tgz`
  → la fiche liste `skills:write` et `http:public` comme sensibles ; `timon plugin list` → `active`. Ouvrir le cockpit,
  ajouter « Mission tags » → le widget s'affiche, Réglages explique la skill à attacher.
- **R26. Disable / enable.** `TIMON_HOME=~/.timon-dev/mission-tags timon plugin disable mission-tags` → widget et
  boutons du chat disparaissent sans redémarrer ; `… enable mission-tags` → ils reviennent, tags et vues intacts.
- **R27. Français.** Interface en français : aucun texte anglais dans le widget, les boutons et le panneau de tag.
- **R28. Installer sur la Timon principale (seulement si R1-R26 vous satisfont).** Sans licence « développeur », il
  faut une archive **signée** par le distributeur (voir /plugins/publishing) ; un paquet non signé ne se charge que
  si `developer.unsignedPlugins` est ouvert dans la config. Puis `timon plugin add <archive>` et accepter les deux
  permissions sensibles. Rien de cela n'a été fait par les missions.
- **Comptes de l'instance de dev** : aucun n'a été créé (D14). À R1.3 vous créez le premier compte dans l'app
  sur `http://127.0.0.1:3210` avec l'identifiant et le mot de passe de votre choix ; pour R1.6 un second compte du
  même écran, avec le rôle `plugin:mission-tags`. Notez-les ici si vous voulez les retrouver.
- **Décisions à valider** : D3 (permission `http:public`, R2), la règle « agent » (R3), D8, D13, et la limite
  principale : la liste native de gauche reste en vrac.

### Refonte UI légère — à vérifier à la main (remplace la partie « interface » de R9, R12, R17, R21-R24)
**Ce que les tests prouvent déjà** : le build est à jour ; le widget, ses popovers et les deux boutons du chat se
rendent sans erreur à travers les doublures du kit ; palette, saisie hex, teinte, « +N » et placement des
pastilles sur deux lignes ; fr complet. **Le rendu réel n'est pas testé.**

Prérequis : instance de dev démarrée (`sh scripts/dev-instance.sh start`, interface sur http://127.0.0.1:3220,
compte créé à R1.3), le dépôt mergé dans `main` (lien symbolique) : **recharger la page**. Quelques missions
taguées (au moins 6 tags différents pour voir « +N »). Les étapes se font aussi en thème sombre.
- **R29. En-tête et densité.** Widget « Mission tags » dans une colonne du chat à 240 px. Attendu : en haut à
  droite deux petites icônes grises (flèches circulaires, engrenage) + la poignée de la carte ; survol → infobulle
  « Actualiser » / « Réglages ». Sous le titre : une rangée de chips « Tout » (grisée = active) puis un petit « + »
  rond. Puis une pilule « Missions | Tâches » (fond gris, onglet actif en relief), le champ de recherche de 26 px
  avec une loupe (à 240 px il passe sous les onglets), une icône boîte d'archive. Rien ne déborde, aucun gros
  bouton texte, aucun champ « Nom de la vue » visible en permanence.
- **R30. Filtre par tags.** Pastilles minuscules (point de couleur + nom, fond légèrement teinté), au plus 2
  lignes ; s'il y en a trop, un chip gris « +N » en fin de 2ᵉ ligne → clic : liste de tous les tags avec coche,
  chaque ligne cliquable ; Échap ferme. Cliquer une pastille → teinte plus forte + liseré, liste filtrée. Avec 2
  tags choisis → sous les pastilles « Tags : tous » ; cliquer « tous » → « un des », le résultat change.
- **R31. Vues.** Choisir un tag, cliquer « + » → petit panneau avec un seul champ « Nom de la vue » (focus dedans),
  taper « Backend », Entrée → chip « Backend » ajoutée, marquée active. Survoler la chip → « … » apparaît (au
  clavier : Tab jusqu'à la chip, le « … » apparaît aussi) → menu : Mettre à jour avec les filtres actuels,
  Renommer…, Déplacer à gauche/droite (grisé aux extrémités), Supprimer (en rouge) → dialogue de confirmation de
  Timon. « Renommer… » ouvre le petit panneau sous la chip, Entrée renomme. Cliquer « Tout » → tous les filtres
  (tags, recherche, archives) sont effacés.
- **R32. Réglages.** Engrenage → panneau flottant (pas dans le widget) : 3 lignes Projet / Agent / Fonctionnalité,
  chacune avec un interrupteur et 8 pastilles de couleur (la couleur courante est cerclée) + un petit champ hex.
  Cliquer une pastille → enregistrée tout de suite ; taper `#0ea5e9` + Entrée → aucune pastille cerclée, la
  couleur est enregistrée (rouvrir le panneau : le champ affiche `#0ea5e9` en indication). En bas : le rappel de
  la skill `mission-tags-feature`. Échap ferme et rend le focus à l'engrenage.
- **R33. Lignes.** Chaque mission sur 2 lignes serrées : titre tronqué « … » sur une ligne, puis en gris
  « agent · âge · statut » et au plus 3 pastilles, puis « +N » (survol : noms des autres tags). Survol de la ligne
  → fond gris léger ; clic n'importe où sur la ligne → la conversation s'ouvre. Icône archives → les archivées
  apparaissent, atténuées, « Archivée » dans la méta ; l'icône reste enfoncée.
- **R34. Panneau Tag du chat.** Sous une réponse de l'agent, icône étiquette → panneau étroit (~240 px) : une ligne
  par tag (point, nom, coche à droite), clic sur toute la ligne = cocher/décocher. En bas, une pastille de couleur
  + « Nouveau tag… » ; clic sur la pastille → 8 couleurs juste dessous ; taper un nom, Entrée → le tag est créé et
  coché ; un nom déjà pris → message rouge, rien créé. Pas de bordure lourde, pas de bouton « Créer ». L'icône
  Archiver à côté reste une icône seule (infobulle Archiver / Désarchiver).

### Actions groupées — à vérifier à la main (2026-11-27)
**Ce que les tests prouvent déjà** : routes `POST /missions/bulk` et `/tasks/bulk` (tags ajoutés en `user`, tags
automatiques retirés exclus pour de bon, archives, ids d'un autre compte ou inconnus ignorés sans rien écrire,
isolation A/B, 400 au-delà de 500 ids / liste vide / recoupement / tag d'un autre compte, 401, transaction annulée en
entier sur une erreur) ; logique de plage Maj+clic, case « tout », état tri-état, liste corrigée en place ; la barre,
les cases et le panneau se rendent à travers les doublures du kit ; en/fr complets. **Le rendu réel n'est pas testé.**

Prérequis : instance de dev démarrée (`sh scripts/dev-instance.sh start`, interface sur http://127.0.0.1:3220, compte
créé à R1.3), le dépôt mergé dans `main` : **recharger la page**. Au moins 5 missions et 2 tags. Thème clair puis sombre.
- **R35. Entrer en sélection.** Widget dans une colonne de 240 px, onglet Missions. Attendu : aucune case visible ;
  survoler une ligne → une petite case apparaît à gauche du titre, sans décaler le texte ; Tab jusqu'à la ligne → la
  case apparaît aussi. Cocher la case → la ligne prend un fond gris, toutes les cases deviennent visibles, une case
  apparaît devant le compteur (« 5 éléments »), et la ligne onglets + recherche est remplacée par une barre
  « 1 sélectionnée » + icône étiquette + icône boîte + ✕.
- **R36. Plage et « tout ».** Cocher la 1ʳᵉ ligne, puis Maj+clic sur la case de la 4ᵉ → les lignes 1 à 4 sont cochées
  (« 4 sélectionnées »), aucun texte surligné. Puis Maj+clic sur la case de la 2ᵉ (cochée) → les lignes 2 à 4 se
  décochent, la 1ʳᵉ reste cochée. La case du compteur : partielle (« – ») quand une partie est cochée ; un clic coche tout, un 2ᵉ clic
  décoche tout et la barre disparaît.
- **R37. Taguer d'un coup.** Cocher 3 missions dont une seule porte le tag `A`. Icône étiquette → le panneau du chat
  (même aspect que R34) : `A` montre un tiret « – », un tag absent rien. Cliquer `A` → il passe coché, les 3 lignes le
  portent sans rechargement. Recliquer `A` → retiré des 3. Taper un nouveau nom + Entrée → tag créé et posé sur les 3.
  Sur une mission `[ACME-WEB] …`, retirer ainsi `ACME-WEB` puis renommer la conversation avec le même préfixe → le tag
  ne revient pas (D8).
- **R38. Archiver d'un coup.** Archives masquées : cocher 2 missions, icône boîte (infobulle « Archiver la sélection »)
  → elles disparaissent, la barre aussi (sélection vide). Icône archives de la ligne de recherche → elles reviennent
  atténuées ; les cocher toutes les deux → l'icône de la barre est enfoncée, infobulle « Désarchiver la sélection » ;
  clic → désarchivées. Avec une archivée et une non archivée cochées → « Archiver ».
- **R39. Vider la sélection.** Avec des lignes cochées : Échap (focus dans le widget) → tout est décoché, la ligne
  onglets + recherche revient. Idem avec ✕, en cliquant une vue ou « Tout ». Dans le panneau Tag ouvert, Échap ferme
  le panneau seulement ; un 2ᵉ Échap vide la sélection. Onglet Tâches : cocher une tâche → barre sans icône boîte ;
  ✕, revenir à Missions puis à Tâches → rien n'est coché.
- **R40. Lignes ignorées.** Cocher 2 missions, supprimer l'une d'elles dans Timon (liste de gauche) sans actualiser le
  widget, puis taguer la sélection → la mission restante est taguée, une note grise « 1 mission ignorée » apparaît sous
  le compteur. En français : « 2 sélectionnées », « Taguer la sélection », « 1 mission ignorée ».

### Gestion des tags + export/import — à vérifier à la main (2026-11-27)
**Ce que les tests prouvent déjà** : la fusion (affectations sans doublon, priorité des sources, vues, exclusions, alias
réutilisé par une règle puis par une 2ᵉ fusion, alias effacé avec la cible, 400/404, isolation A/B) ; l'export (par nom,
rien d'un autre compte) ; export puis import sur un compte vide = même état ; import rejoué = même état ; couleur locale
gardée ; missions inconnues ou d'un autre compte ignorées et comptées ; exclusion locale respectée ; formats refusés sans
rien écrire ; le gestionnaire se rend dans ses 3 modes ; clés en/fr complètes. Depuis D19 (test
`settings-popover`) : « … » ouvre la rangée d'actions dans le popover (aucun menu à portail dedans), une rangée à la
fois, Échap s'arrête à la rangée, une fusion ou suppression confirmée va au bout après fermeture du popover ; la bulle de
couleur et la coche de la palette se rendent. **Le rendu réel n'est pas testé.**

Prérequis : instance de dev démarrée (`sh scripts/dev-instance.sh start`, interface sur http://127.0.0.1:3220, compte créé
à R1.3), le dépôt mergé dans `main` puis **page rechargée** (la migration 004 s'applique au rechargement du plugin :
`TIMON_HOME=~/.timon-dev/mission-tags TIMON_API=http://127.0.0.1:3210 timon plugin list` → `active`, pas
`skipped:migration`). Au moins 3 tags dont un tag projet `ACME-WEB` posé par une mission `[ACME-WEB] …` (R5).
- **R41. Liste des tags.** Engrenage → sous les 3 règles, un séparateur puis « Tags » : une ligne par tag (point de
  couleur, nom, `2·0` en gris = missions·tâches ; survol du compteur → « 2 missions, 0 tâche »). Survol d'une ligne →
  « … » apparaît (au clavier : Tab). Rien ne déborde à 240 px.
- **R42. Rangée d'actions, renommer, recolorer** (le bug du 2026-11-27 : « … » ne faisait rien). Cliquer « … » d'un
  tag → **dans le panneau même**, juste sous la ligne (fond gris), une rangée de petits boutons : « Renommer… »,
  « Couleur », « Fusionner dans… », « Supprimer » en rouge ; le panneau reste ouvert, rien ne s'ouvre par-dessus ni
  dessous. Recliquer « … » → la rangée se replie. Ouvrir « … » d'un autre tag → la première rangée se ferme. Au clavier :
  Tab jusqu'au « … », Entrée, Tab parcourt les 4 boutons ; Échap → la rangée se ferme, le focus revient au « … », le
  panneau reste ouvert ; un 2ᵉ Échap ferme le panneau. « Renommer… » → le nom devient un petit champ (focus dedans,
  « Renommer… » enfoncé), taper « Web », Entrée → le nom change partout (filtre, lignes du widget) ; Échap dans le champ
  annule et ferme la rangée, pas le panneau. Un nom déjà pris (autre casse) → message rouge, rien changé. « Couleur » →
  8 pastilles sous la rangée → clic → la couleur change aussitôt.
- **R43. Fusionner.** Sur `ACME-WEB` : « … » → « Fusionner dans… » → la liste des autres tags apparaît sous la rangée →
  cliquer « Web » → dialogue de Timon « Fusionner ACME-WEB dans Web ? — 1 mission et 0 tâche passeront à Web… » →
  Fusionner → **le panneau de l'engrenage se ferme** (attendu, D19 : un clic dans le dialogue est hors du panneau), le
  widget se recharge : `ACME-WEB` a disparu de la barre de filtre et des lignes ; rouvrir l'engrenage : `ACME-WEB` n'est
  plus listé, le compteur de Web a augmenté ; une vue qui filtrait sur `ACME-WEB` filtre maintenant sur Web.
  Annuler dans le dialogue ferme aussi le panneau, sans rien changer.
  Puis renommer une mission en « [ACME-WEB] autre chose » → elle reçoit **Web**, pas un nouveau `ACME-WEB` (alias).
  `http://127.0.0.1:3210/api/plugins/mission-tags/tags` → Web porte `"aliases": ["acme-web"]`.
- **R44. Supprimer.** « … » → « Supprimer » (en rouge) → dialogue destructif « Supprimer le tag X ? Il quitte N missions
  et M tâches… » → Supprimer → le panneau se ferme, le tag disparaît des missions et du filtre (rouvrir l'engrenage : il
  n'est plus listé).
- **R45. Exporter / importer.** Ligne « Données » → Exporter → le navigateur télécharge `mission-tags-2026-MM-JJ.json`
  (l'ouvrir : `"format": "mission-tags/v1"`, des noms de tags, aucun id de tag). Supprimer un tag, puis Importer… →
  choisir ce fichier → « Import : 1 tags créés, … rapprochés, … affectations ajoutées, 0 éléments inconnus ignorés » et
  le tag revient sur ses missions. Réimporter le même fichier → « 0 tags créés … 0 affectations ajoutées ». Importer un
  autre fichier JSON (ex. `package.json`) → « Ce format d'export n'est pas pris en charge. » ; un fichier texte →
  « Ce fichier n'est pas un export mission-tags. » Interface en français : aucun texte anglais.
- **R46. Couleur actuelle des palettes** (second retour du 2026-11-27). Engrenage → chaque règle : devant les 8 pastilles,
  une bulle un peu plus grande (18 px) remplie de la couleur de la règle, cerclée de gris ; survol → « Couleur actuelle :
  #3b82f6 ». La pastille de cette couleur porte une coche (noire sur le vert et l'ambre, blanche sur les 6 autres) en plus de
  l'anneau. Cliquer une autre pastille → la bulle et la coche suivent. Taper `#0EA5E9` dans le champ hex + Entrée → la
  bulle devient bleu ciel, **aucune** pastille cochée, le champ se vide et affiche `#0ea5e9` en gris. Même bulle dans
  « Couleur » d'un tag (R42) et dans la mini-palette du panneau Tag du chat (clic sur le point de couleur de « Nouveau
  tag… »). Thème sombre : la bulle reste visible (liseré). Interface en français : « Couleur actuelle : … ».
- **R47. Ouvrir dans la carte de chat du cockpit** (2026-12-03 ; étapes 1-6 sur un Timon avec l'API client 22
  seulement). Sur le cockpit, empiler le widget Mission tags et la carte de chat d'un agent (Ziggy) comme deux onglets
  d'un même cadre. 1. Engrenage → en tête du panneau, interrupteur « Ouvrir les missions dans la carte de chat du
  cockpit », **activé**, avec sa ligne d'aide. 2. Cliquer une mission d'un autre agent → l'onglet de la carte de chat
  passe devant, l'agent est ajouté en avatar s'il manquait, la mission s'affiche ; l'adresse reste celle du cockpit et
  la ligne du widget est en surbrillance. 3. Clic droit → « Ouvrir ici » → même chose ; « Ouvrir à droite / à gauche »
  ouvre toujours un îlot. 4. Onglet Tâches : une tâche en cours (qui a une mission) → la carte ; une tâche en attente →
  `/kanban`. 5. Désactiver l'interrupteur, cliquer une mission → page `/chat?agent=…&mission=…` comme avant ; recharger
  la page : l'interrupteur reste désactivé. 6. Réactiver ; masquer la zone de la carte → un clic va sur `/chat`
  (`openChat` renvoie `false`). 7. Sur le Timon.app actuel (API < 22) : le plugin charge, l'interrupteur est là, un
  clic va sur `/chat` dans les deux positions.

## Brief d'une tâche de phase

> Plugin Timon `mission-tags`. Lis `~/Workspace/timon-plugins/mission-tags/HANDOFF.md` en entier
> (sections 7 et 8 surtout) et exécute la phase N uniquement, en mode autonome.
