# Mission tags — a Timon plugin

Coloured tags, archiving, filters and saved views for your Timon missions.

> Status: early version. The host routes and storage are in place; the full
> widget, the buttons under chat messages and the automatic tags come next.

## What it does

- **Tags** per account: a name and a colour, created on the fly, renamed, recoloured, deleted.
- **Archive** a mission: it leaves the plugin's list (not Timon's own mission list) and can be restored.
- **Filter** missions by tags (all of them, or any), by text (title, agent, tag name), with or without archives.
- **Views**: a named, saved filter.
- **Rules** (colours and switches of the automatic tags) stored per account.

Every account on the installation has its own tags, archives, views and rules; no account ever sees
another's.

## Permissions

| Permission | Why |
| --- | --- |
| `storage:sql` | The plugin's own SQLite database (tags, archives, views, rules). |
| `missions:read` | Read the title, agent and status of the caller's missions, and check a mission is the caller's before tagging or archiving it. The plugin never reads, stores or shows a mission's prompt, summary or conversation. |

No outbound network, no program run on the host, no secret.

## Routes

Mounted by Timon under `/api/plugins/mission-tags/`, for the signed-in account only.

| Method and path | Body / query | Answer |
| --- | --- | --- |
| `GET /tags` | | `{ tags: [{ id, name, color, kind, created_at, mission_count, task_count }] }` |
| `POST /tags` | `{ name, color: "#rrggbb", kind? }` | `201 { tag }`; `409` if the name exists (case-insensitive) |
| `PATCH /tags/:id` | `{ name?, color? }` | `{ tag }` |
| `DELETE /tags/:id` | | `204`; the tag leaves every mission |
| `GET /missions` | `?tags=id1,id2&match=all\|any&q=text&archived=hide\|show\|only&view=id&limit=n` | `{ missions: [{ id, title, agent, status, started_at, ended_at, archived, archived_at, tags }], filter, window }` |
| `PUT /missions/:id/tags` | `{ tagIds: [...] }` | Replaces the tags you set by hand; automatic tags stay. `{ mission_id, tags }` |
| `POST /missions/:id/archive`, `DELETE /missions/:id/archive` | | `{ mission_id, archived, archived_at }` |
| `GET /views`, `POST /views`, `PATCH /views/:id`, `DELETE /views/:id` | `{ name, filter: { tags, match, q, archived }, position? }` | `{ views }` / `{ view }` / `204` |
| `GET /rules`, `PATCH /rules/:kind` | `kind`: `project`, `agent`, `feature`; `{ color?, enabled? }` | `{ rules }` / `{ rule }` |

A mission that is not yours, or no longer exists, answers `404`. A request without a signed-in account
answers `401`.

Without a tag or archive filter, `GET /missions` reads your most recent missions (200 by default,
`limit` up to 1000; `window.truncated` says when older ones were left out). With a tag filter or
`archived=only`, it finds every matching mission whatever its age.

## Development

Tests run on Node's own test runner and SQLite, with no dependency to install:

```bash
node --test "test/*.test.mjs"
```

`scripts/dev-instance.sh` prepares and runs a separate Timon instance (its own data folder and port)
to install the plugin without touching your main one.
