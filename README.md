# Mission tags — Timon plugin

Coloured tags, archiving, filters and saved views for your Timon missions and Kanban tasks.

> Status: early version. Host routes, storage, automatic tags, the cockpit widget with saved
> views, and the **Tag** and **Archive** buttons under the agent's chat messages are in place.

## Buttons under chat messages

Under each message of the agent (not yours), two icon buttons join Timon's own **Copy** / **Reply**:

- **Tag** opens a narrow panel: one line per tag (colour dot, name, check mark), the whole line
  toggles it and saves at once. Below, one **New tag…** field with a colour dot: click the dot to
  pick one of eight colours, type a name, press Enter — the tag is created and put on the mission.
- **Archive** / **Unarchive** (pressed when the mission is archived). Archiving only hides the mission
  in the widget; Timon's own list on the left stays as it is.

Removing a tag put automatically (project, agent, feature, inherited from a task) is final: no rule,
agent or later event puts it back on that mission or task. Ticking it again lifts that.

## The widget

Add **Mission tags** to the cockpit (or a chat column, 240 px and up). It lists missions and, in a
second tab, Kanban tasks, newest first. Everything is dense and drawn with Timon's own controls:

- **Views**: compact chips, **All** (no filter) then your saved views; the small **+** saves the
  current filters under a name (Enter). Next to **+**, the pen starts a **new mission**, as in Timon's own
  Missions list: **New mission with** lists the agents by project (orchestrator first, then by role), with
  a search by name (Enter opens the first match), and opens a blank conversation with the one picked; with a
  single agent it opens at once. Right of them: the archive icon (Missions tab only: shows or hides
  archived missions), refresh and settings (gear). Each view's **…** menu (shown on hover or focus) updates it with
  the current filters, renames it, moves it left or right, or deletes it (with a confirmation).
- **Search and filters**, under the views: the **Missions / Tasks** tabs, a compact search field (title,
  agent and tag names, and for missions what was said in the conversation, older ones included, with the
  matching passage in grey; Escape clears it), the filter icon and an arrow. Views, search and filters stay
  on top while the list scrolls. The arrow folds them into one line that sums up the tab, the search, the
  tags, the agents and the archives shown; a click on that line unfolds it.
- **Filters**: a **Tags** dropdown and, in the Missions tab, an **Agents** dropdown, shown by default (the
  filter icon hides them). Each opens on a search by name, already focused (any case, any accent; Enter
  ticks the first match, Escape empties the field), above the list to tick, several at once (the agents
  are those the other filters keep). They combine with the search and the archives, and a saved view keeps
  them. What you picked stays on screen as pills; a click on a pill removes it. With two tags or more, a
  small **all / any** switch sits next to the pills. The widget remembers in the browser whether the
  dropdowns and the block are shown.
- **Grouped by main chat** (Missions tab): a mission launched from another one (a delegation, or a
  Kanban task an orchestrator created) is folded under the conversation that launched it. That
  row shows a count and an arrow that unfold or fold its missions. A mission whose parent is not
  listed (filtered out, or too old) shows as a row of its own.
- **Right-click menu** (Missions tab; also the keyboard's menu key or Shift+F10 on a row): the same
  actions as Timon's own Missions list, through the same routes and your own rights. **Open** here, in an
  island on the right or on the left; **Tags…** opens the chat's tag panel for that mission (tick, untick,
  or type a new tag); **Rename** in place (Enter saves, Escape cancels); **Fork** (the copy
  opens on the right); **Copy ID** and **Copy CLI session ID**; **Pin** / **Unpin** in Timon's list;
  **Archive** / **Restore** (in this widget and in Timon's list at once); **Delete** for good after a
  confirmation (not while it runs, owner only); **Stop** a running mission after a confirmation. A refusal
  is said in the line above the list.
- **Bulk actions**: hover or focus a row and a small box appears at its left; tick it to start a
  selection, Shift+click another box to pick the whole range, or tick the box next to the count to
  pick every row listed. While rows are picked, a compact bar replaces the tabs and search line:
  **N selected**, a tag icon, an archive icon (Missions tab only) and **✕**. The tag icon opens the same
  panel as the chat's Tag button, over the whole selection: a tag on every picked row shows a check,
  on some of them a dash; a click removes a checked tag from all of them, otherwise puts it on all of
  them. The archive icon archives the selection, or unarchives it when every picked mission is
  archived. Escape, ✕, switching tab or applying a view clears the selection. The list updates in
  place; rows that could not be changed (deleted meanwhile) are counted in a short note.
- **Settings** (gear) opens a panel: the on/off switch and colour (eight presets, or a hex value) of
  the three automatic tags (a bubble in front of the swatches shows the current colour, even a custom
  one; the matching preset is checked), and how to attach the `mission-tags-feature` skill to an agent.
- **Tags** (in the same panel, under the rules): one line per tag with its colour dot, its name and
  its `missions·tasks` count in grey. Its **…** opens a row of actions under the line (one row at a
  time; **…** again or Escape closes it, a second Escape closes the panel): **Rename…** in place
  (Enter), **Colour** (the eight presets), **Merge into…** another tag (pick the target, then
  confirm "X missions and Y tasks will move to Z"), or **Delete** (in red, with a confirmation).
  Answering a confirmation closes the panel; the change is still applied and the widget reloads.
- **Data**: **Export** downloads `mission-tags-YYYY-MM-DD.json` (every tag, assignment, archive,
  exclusion, view and rule of your account); **Import…** picks such a file and merges it into your
  account, then shows what it created, matched, added and skipped.
- **Open in the cockpit chat card** (gear panel, on by default): on the cockpit, a mission clicked
  in the widget (a row, **Open here** in the right-click menu, or a task that has a mission) shows
  in the agent-chat card, in place, instead of the chat page. This needs Timon with client API 22
  (the `openChat` export of `@timon/ui`): on an older Timon the switch does nothing visible and
  the click goes to the chat page, as it does when no visible chat card takes the mission. The
  choice is kept in this browser.

Merging tag A into tag B moves every mission and task of A to B (no duplicate; where both were on one
item, the stronger origin stays: yours, then the agent's, then inherited, then a rule's), points the
views that used A at B, and deletes A. B keeps its colour and kind. A's name is remembered as an alias
of B: a rule that would create A again (a project prefix, an agent name) puts B instead. Deleting B
forgets that alias; creating or renaming a tag to A's name takes the name back.

Importing never deletes or renames anything and can be run twice with the same result. Tags are
matched by name (any case): an existing tag keeps its colour. Missions and tasks this installation
does not know for you are skipped; a view of the same name takes the imported filter; a rule you
already changed here is kept.

Timon's own mission list on the left cannot be filtered by a plugin: archiving only hides a mission here.

## What it does

- **Tags** per account: a name and a colour, created on the fly, renamed, recoloured, deleted.
- **Automatic tags** on every new mission and Kanban task:
  - **project** (blue by default): the whole `[…]` prefix of the title, in capitals.
    `[ACME-BACKEND] Add an endpoint` → `ACME-BACKEND`. No prefix, no project tag.
  - **agent** (green by default): the part of the agent name after the last dot, in CamelCase.
    `acme-web.coder` → `Coder`, `acme.code-reviewer` → `CodeReviewer`.
  - **feature** (pink by default): what the task is about in about three words, put by the agent
    itself when it has the `mission-tags-feature` skill (see below).
  - A mission launched by a Kanban task receives the task's tags.
  - A tag you put by hand is never removed or replaced by a rule, and a feature tag you chose wins
    over the agent's.
- **Archive** a mission: it leaves the plugin's list (not Timon's own mission list) and can be restored.
- **Filter** missions and tasks by tags (all of them, or any), by text (title, agent, tag name), with
  or without archives.
- **Views**: a named, saved filter.
- **Rules** (colour and on/off switch of each automatic tag) stored per account.

Every account on the installation has its own tags, archives, views and rules; no account ever sees
another's.

## Let your agents put their feature tag

The plugin installs a skill, `mission-tags-feature`. Timon leaves attaching a skill to an agent to
you: open the agent in **Agents**, add the `mission-tags-feature` skill, save. From its next mission
on, the agent summarises its task in about three words and tags the mission with it.

The agent calls one route of the plugin, `POST /api/plugins/mission-tags/agent/feature`, with no
session (a mission's own token never reaches a plugin route). That route only accepts a mission the
plugin saw start, not ended, and less than 24 hours old, and only sets that mission's feature tag in
its owner's account. Turn the **feature** rule off to refuse it.

## Permissions

| Permission | Why |
| --- | --- |
| `storage:sql` | The plugin's own SQLite database (tags, archives, views, rules, missions seen starting). |
| `missions:read` | Read the title, agent and status of the caller's missions, and check a mission is the caller's before tagging or archiving it. The plugin never reads, stores or shows a mission's prompt, summary or conversation. |
| `events:subscribe` | Hear missions start, change title and end, and Kanban tasks being created and updated, to put the automatic tags. |
| `missions:transcript` | Search inside the caller's conversations (Timon's full-text index), for the widget's search field only. Nothing is stored. |
| `kanban:read` | Read the caller's Kanban tasks (title, agent, status, the mission they launched). Never a task's description, comments or reasons. |
| `skills:write` (sensitive) | Install the `mission-tags-feature` skill. It never attaches it to an agent and never pre-authorises a tool. |
| `http:public` (sensitive) | Open the single route an agent calls without a session, `POST /agent/feature`. Timon limits it to 60 requests a minute per address and 64 KB per body, and refuses cross-site calls. |

No outbound network, no program run on the host, no secret.

## Routes

Mounted by Timon under `/api/plugins/mission-tags/`, for a signed-in account only (except
`POST /agent/feature`).

| Method and path | Body / query | Answer |
| --- | --- | --- |
| `GET /tags` | | `{ tags: [{ id, name, color, kind, created_at, mission_count, task_count, aliases: [names] }] }` |
| `POST /tags` | `{ name, color: "#rrggbb", kind? }` | `201 { tag }`; `409` if the name exists (case-insensitive) |
| `PATCH /tags/:id` | `{ name?, color? }` | `{ tag }` |
| `DELETE /tags/:id` | | `204`; the tag leaves every mission and task, its aliases go with it |
| `POST /tags/:id/merge` | `{ intoId }` | Moves every assignment of `:id` to `intoId`, rewrites views and exclusions, leaves `:id`'s name as an alias, deletes `:id`. `{ tag }` (the target, counts updated); `400` if `intoId` = `:id`; `404` if either tag is not yours |
| `GET /export` | | `{ format: "mission-tags/v1", exportedAt, tags, aliases, missionTags: [{ mission_id, tag, source }], taskTags, archives, exclusions, views, rules }`, tags named, never by id |
| `POST /import` | `{ data: <export>, mode: "merge" }` | Merges an export in, never deletes. `{ created, merged, assigned, skipped }`; `400` on an unknown format or version, or a malformed entry (nothing written) |
| `GET /missions` | `?tags=id1,id2&match=all\|any&q=text&archived=hide\|show\|only&agents=a,b&view=id&limit=n` | `{ missions: [{ id, title, agent, parent_id, session_id, status, started_at, ended_at, archived, archived_at, tags }], agents, filter, window }` |
| `GET /missions/:id` | | `{ mission_id, archived, archived_at, tags }` |
| `PUT /missions/:id/tags` | `{ tagIds: [...] }` | Replaces the whole set. An automatic tag you leave out is removed and never put back; one you keep becomes yours. `{ mission_id, tags }` |
| `POST /missions/:id/archive`, `DELETE /missions/:id/archive` | | `{ mission_id, archived, archived_at }` |
| `POST /missions/:id/feature` | `{ label }` | Sets the mission's feature tag as yours. `{ mission_id, feature, tags }` |
| `POST /agent/feature` (no session) | `{ missionId, label }` | `{ mission_id, feature }`; `404` mission not tracked, ended or too old; `409` feature chosen by the user or rule off |
| `GET /tasks` | `?tags=id1,id2&match=all\|any&q=text&limit=n` | `{ tasks: [{ id, title, agent, status, type, project, mission_id, created_at, updated_at, tags }], filter, window }` |
| `PUT /tasks/:id/tags` | `{ tagIds: [...] }` | Replaces the whole set, same rule as for missions. `{ task_id, tags }` |
| `POST /missions/bulk` | `{ ids: [...], addTagIds?: [...], removeTagIds?: [...], archive?: true\|false }` | One transaction. An added tag is yours; a removed automatic tag is never put back (as with `PUT`); tags not named stay. Ids that are not yours or no longer exist are skipped. `{ updated: [{ id, tags, archived }], skipped: [{ id, reason: "not_found" }] }` |
| `POST /tasks/bulk` | `{ ids: [...], addTagIds?: [...], removeTagIds?: [...] }` | Same for Kanban tasks, no archive. `{ updated: [{ id, tags }], skipped }` |
| `GET /views`, `POST /views`, `PATCH /views/:id`, `DELETE /views/:id` | `{ name, filter: { tags, match, q, archived }, position? }` | `{ views }` / `{ view }` / `204` |
| `PUT /views/order` | `{ ids: [...] }` | Listed views first, in that order; unknown ids ignored, the others follow. `{ views }` |
| `GET /rules`, `PATCH /rules/:kind` | `kind`: `project`, `agent`, `feature`; `{ color?, enabled? }` | `{ rules }` / `{ rule }` |

A mission or task that is not yours, or no longer exists, answers `404`. A request without a
signed-in account answers `401`. The bulk routes answer `400` for an empty `ids`, more than 500 ids,
a tag both added and removed, a tag that is not yours, or a request that changes nothing.

Without a tag or archive filter, `GET /missions` reads the most recent missions (200 by default,
`limit` up to 1000; `window.truncated` says older ones were left out). With a tag filter or
`archived=only`, it finds every matching mission whatever its age. `GET /tasks` works the same way.

A rule's colour applies to the tags it creates from then on; a tag that already exists keeps its own
colour (recolour it with `PATCH /tags/:id`).

Size of an import: Timon parses the body of a signed-in plugin route up to 25 MB (only the public
`POST /agent/feature` is held to 64 KB), so a whole export goes in one request — a few thousand
tagged missions weigh well under 1 MB. One import holds at most 5,000 tags and views and 100,000
assignments, archives or exclusions per list.

## Install

```bash
npm pack                              # builds timon-plugin-mission-tags-<version>.tgz
timon plugin add ./timon-plugin-mission-tags-<version>.tgz
timon plugin list                     # mission-tags must be `active`
```

An unsigned package only loads where `developer.unsignedPlugins` is on in the operator's
`timon.config.json`; a signed one (from the distributor) loads anywhere. The install sheet lists the
two sensitive permissions (`skills:write`, `http:public`) for the operator to accept.

First run: add **Mission tags** to the cockpit. The widget works at once; its **Settings** panel (gear icon) shows
the colour and switch of the three automatic tags and how to attach the `mission-tags-feature` skill to
the agents that should tag their own work. `timon plugin disable mission-tags` and
`timon plugin enable mission-tags` remove and bring back the widget and the chat buttons without a
restart; your tags, archives and views stay in the plugin's own database.

Languages: English by default, French in `locales/fr.json`; the interface follows Timon's language.

## Development

Tests run on Node's own test runner and SQLite, no dependency install:

```bash
node --test "test/*.test.mjs"
```

The browser half is written in `src/` (+ `locales/`) and built into `lib/client.js`, the only file Timon
serves. After editing either, run `node scripts/build.mjs`; a test fails when `lib/client.js` is stale.
Translations: `locales/en.json` is complete, `locales/fr.json` follows it.

`scripts/dev-instance.sh` prepares and runs a separate Timon instance (its own data folder and port)
to install the plugin without touching the main one.
