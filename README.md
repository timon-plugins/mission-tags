# Mission tags — Timon plugin

Coloured tags, archiving, filters and saved views for your Timon missions and Kanban tasks.

> Status: early version. The host routes, the storage, the automatic tags and the cockpit widget are in
> place, and so are the **Tag** and **Archive** buttons under the agent's chat messages and the saved
> views of the widget (apply, save, update, rename, reorder, delete).

## Buttons under chat messages

Under each message of an agent (not yours), two buttons join Timon's own **Copy** / **Reply**:

- **Tag** opens a panel listing your tags with a checkbox each, and a field with a colour picker to create
  a new one. Ticking or unticking saves at once.
- **Archive** / **Unarchive** (pressed when the mission is archived). Archiving only hides the mission in
  the widget; Timon's own list on the left stays as it is.

Removing a tag that was put automatically (project, agent, feature, inherited from a task) is final: no rule,
agent or later event puts it back on that mission or task. Ticking it again lifts that.

## The widget

Add **Mission tags** to the cockpit (or a chat column, 240 px and up). It lists your missions and, in a
second tab, your Kanban tasks, newest first.

- Click a coloured tag to filter; several tags combine with **All tags** or **Any tag**. A search box
  matches the title, the agent and the tag names. Archived missions are hidden until you switch on
  **Show archives**.
- Click a row to open the mission (a task opens the mission it launched, or the Kanban board).
- **Settings** edits the colour and on/off switch of the three automatic tags and explains how to
  attach the `mission-tags-feature` skill to an agent.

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
| `kanban:read` | Read the caller's Kanban tasks (title, agent, status, the mission they launched). Never a task's description, comments or reasons. |
| `skills:write` (sensitive) | Install the `mission-tags-feature` skill. It never attaches it to an agent and never pre-authorises a tool. |
| `http:public` (sensitive) | Open the single route an agent calls without a session, `POST /agent/feature`. Timon limits it to 60 requests a minute per address and 64 KB per body, and refuses cross-site calls. |

No outbound network, no program run on the host, no secret.

## Routes

Mounted by Timon under `/api/plugins/mission-tags/`, for a signed-in account only (except
`POST /agent/feature`).

| Method and path | Body / query | Answer |
| --- | --- | --- |
| `GET /tags` | | `{ tags: [{ id, name, color, kind, created_at, mission_count, task_count }] }` |
| `POST /tags` | `{ name, color: "#rrggbb", kind? }` | `201 { tag }`; `409` if the name exists (case-insensitive) |
| `PATCH /tags/:id` | `{ name?, color? }` | `{ tag }` |
| `DELETE /tags/:id` | | `204`; the tag leaves every mission and task |
| `GET /missions` | `?tags=id1,id2&match=all\|any&q=text&archived=hide\|show\|only&view=id&limit=n` | `{ missions: [{ id, title, agent, status, started_at, ended_at, archived, archived_at, tags }], filter, window }` |
| `GET /missions/:id` | | `{ mission_id, archived, archived_at, tags }` |
| `PUT /missions/:id/tags` | `{ tagIds: [...] }` | Replaces the whole set. An automatic tag you leave out is removed and never put back; one you keep becomes yours. `{ mission_id, tags }` |
| `POST /missions/:id/archive`, `DELETE /missions/:id/archive` | | `{ mission_id, archived, archived_at }` |
| `POST /missions/:id/feature` | `{ label }` | Sets the mission's feature tag as yours. `{ mission_id, feature, tags }` |
| `POST /agent/feature` (no session) | `{ missionId, label }` | `{ mission_id, feature }`; `404` mission not tracked, ended or too old; `409` feature chosen by the user or rule off |
| `GET /tasks` | `?tags=id1,id2&match=all\|any&q=text&limit=n` | `{ tasks: [{ id, title, agent, status, type, project, mission_id, created_at, updated_at, tags }], filter, window }` |
| `PUT /tasks/:id/tags` | `{ tagIds: [...] }` | Replaces the whole set, same rule as for missions. `{ task_id, tags }` |
| `GET /views`, `POST /views`, `PATCH /views/:id`, `DELETE /views/:id` | `{ name, filter: { tags, match, q, archived }, position? }` | `{ views }` / `{ view }` / `204` |
| `PUT /views/order` | `{ ids: [...] }` | Listed views first, in that order; unknown ids ignored, the others follow. `{ views }` |
| `GET /rules`, `PATCH /rules/:kind` | `kind`: `project`, `agent`, `feature`; `{ color?, enabled? }` | `{ rules }` / `{ rule }` |

A mission or task that is not yours, or no longer exists, answers `404`. A request without a
signed-in account answers `401`.

Without a tag or archive filter, `GET /missions` reads the most recent missions (200 by default,
`limit` up to 1000; `window.truncated` says older ones were left out). With a tag filter or
`archived=only`, it finds every matching mission whatever its age. `GET /tasks` works the same way.

A rule's colour applies to the tags it creates from then on; a tag that already exists keeps its own
colour (recolour it with `PATCH /tags/:id`).

## Install

```bash
npm pack                              # builds timon-plugin-mission-tags-<version>.tgz
timon plugin add ./timon-plugin-mission-tags-<version>.tgz
timon plugin list                     # mission-tags must be `active`
```

An unsigned package only loads where `developer.unsignedPlugins` is on in the operator's
`timon.config.json`; a signed one (from the distributor) loads anywhere. The install sheet lists the
two sensitive permissions (`skills:write`, `http:public`) for the operator to accept.

First run: add **Mission tags** to the cockpit. The widget works at once; its **Settings** panel shows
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
