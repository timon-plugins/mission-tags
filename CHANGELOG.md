# Changelog

Notable changes to the mission-tags plugin. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Right-click menu on a mission** (also the keyboard's menu key or Shift+F10): the actions of
  Timon's own Missions list. Open here or in an island on the right or left, **Tags…** (tag the
  mission by hand), Rename, Fork, Copy ID, Copy CLI session ID, Pin / Unpin, Archive / Restore,
  Delete (once stopped, owner only) and Stop (while it runs). The widget calls the routes that list
  calls, with the signed-in person's session, so Timon checks the rights.
- **New mission** button next to the views' **+**, as in Timon's Missions list: a list of agents by
  project (orchestrator first), searched by name, that opens a blank conversation with the one picked.
- **Search inside conversations**: the search field also finds missions by what was said in them,
  older ones included, and shows the matching passage in grey under the title.
- **Grouped by main chat**: a mission launched from another one (a delegation, or a Kanban task an
  orchestrator created) is folded under the conversation that launched it, with a count that unfolds it.
- **Agent filter**: a multi-select **Agents** dropdown next to **Tags**, combined with the tags, the
  search and the archives, and kept in saved views.
- **Name search in the dropdowns**: each filter dropdown opens on a focused search field (any case,
  any accent; Enter ticks the first match).
- **Foldable search block**: views, tabs, search and filters stay on top while the list scrolls; an
  arrow folds them into a one-line summary of the current search and filters.
- `GET /missions` returns `parent_id`, `session_id`, the `agents` the picker offers and, for a match
  inside a conversation, `match`; it accepts `agents=a,b`. View filters store `agents`.
- The mission on screen, and the one whose right-click menu is open, have their own background;
  a click shows at once.
- A running mission shows a pulsing dot, like Timon's Missions list.
- **Open in the cockpit chat card**: on the cockpit, a mission clicked in the widget (a row,
  the right-click menu's **Open here**, or a task that has a mission) shows in the agent-chat
  card, in place, instead of the chat page. A setting in the gear panel turns it off (on by
  default). Needs Timon with client API 22 (the `openChat` export of `@timon/ui`); on an older
  Timon, or when no visible chat card takes the mission, the click goes to the chat page as before.

### Changed

- Filters are two multi-select dropdowns, **Tags** and **Agents**, shown by default and hidden by
  the filter icon. Picked values show as pills; a click on a pill removes it. The tag pill bar is gone.
- Archives, refresh and settings sit right of the views (**All**, **+**). The widget has no header
  line of its own any more.
- **Archive** in the right-click menu archives in the widget and in Timon's Missions list at once.
  The selection bar and the chat's button still archive in the widget only.
- The widget remembers in the browser whether the filter dropdowns and the search block are shown.

### Fixed
- Opening a mission from the widget while on a chat no longer reloads the page: only the
  conversation changes, the islands and the widget (scroll, filters) stay as they are.
- The widget keeps its filter (tab, search, tags, agents, archives) for the browser tab: opening
  a mission in another project's workspace no longer resets it.

### Security

- New permission **`missions:transcript`**, used only by the search inside conversations. Nothing
  read through it is stored. Without it, the search falls back to titles, agents and tags.

## [0.1.0]

First version.

### Added

- Coloured tags on missions and Kanban tasks, stored per account in the plugin's own database.
- Automatic tags from rules (project prefix of the title, agent, a feature tag set by the agent
  through the `mission-tags-feature` skill), and tags a Kanban task passes to the mission it launches.
- Archive, separate from the tags and reversible.
- Cockpit widget: Missions and Tasks tabs, tag filter (all / any), search, archives toggle.
- Saved views: save, apply, rename, reorder and delete.
- **Tag** and **Archive** buttons under the agent's messages in the chat.
- Bulk actions: pick rows, then tag, untag or archive them at once.
- Settings panel: rule switches and colours, tag management (rename, recolour, merge, delete), and
  export or import of an account's data as JSON.

[Unreleased]: https://github.com/timon-plugins/mission-tags/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/timon-plugins/mission-tags/releases/tag/v0.1.0
