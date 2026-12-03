// Pure helpers of the widget (no React, no Timon import): tested on their own.
// `scripts/build.mjs` inlines this file into `lib/client.js`.

export const RULE_KINDS = ['project', 'agent', 'feature']

/** Query string of `GET /missions` or `GET /tasks`. Archives and agents only concern missions. */
export function buildListPath(tab, { tags = [], match = 'all', q = '', archives = false, agents = [] } = {}) {
  const params = []
  if (tags.length) {
    params.push(`tags=${encodeURIComponent(tags.join(','))}`)
    params.push(`match=${match === 'any' ? 'any' : 'all'}`)
  }
  const text = String(q).trim()
  if (text) params.push(`q=${encodeURIComponent(text)}`)
  if (tab === 'missions') params.push(`archived=${archives ? 'show' : 'hide'}`)
  if (tab === 'missions' && agents.length) params.push(`agents=${encodeURIComponent(agents.join(','))}`)
  return `${tab === 'tasks' ? 'tasks' : 'missions'}${params.length ? `?${params.join('&')}` : ''}`
}

/** Adds or removes `id`, keeping the order of selection. */
export function toggleId(list, id) {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
}

/** Drops ids that no longer exist (a tag deleted elsewhere must not keep filtering). */
export function pruneIds(selected, tags) {
  const known = new Set(tags.map((t) => t.id))
  const kept = selected.filter((id) => known.has(id))
  return kept.length === selected.length ? selected : kept
}

/** Black or white, whichever reads better on `#rrggbb`. */
export function readableOn(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex))
  if (!m) return '#ffffff'
  const n = parseInt(m[1], 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111111' : '#ffffff'
}

/**
 * Where a click on a row goes: the chat of a mission, or the task's mission, or the board.
 * The agent rides along when known: Timon's chat page without one shows a bare "Loading"
 * line while it looks the owner up, which would drop the islands for a moment.
 */
export function targetPath(tab, item) {
  const id = tab === 'missions' ? item.id : item.mission_id
  if (!id) return '/kanban'
  const agent = typeof item.agent === 'string' && item.agent ? `agent=${encodeURIComponent(item.agent)}&` : ''
  return `/chat?${agent}mission=${encodeURIComponent(id)}`
}

/**
 * Where a click on a row shows its mission: `chat-card` when the setting is on, the host
 * has `openChat` (client API 22) and the row names both an agent and a mission (the
 * cockpit's agent-chat card shows it in place); `href` (the chat page) otherwise.
 */
export function openMode({ setting, available, tab, item }) {
  const missionId = tab === 'missions' ? item?.id : item?.mission_id
  if (!setting || !available || !missionId) return 'href'
  return typeof item.agent === 'string' && item.agent ? 'chat-card' : 'href'
}

/**
 * How `href` is reached from the page at `current` (Timon's `chatNavigationMode`):
 * `none` when it is already on screen, `history` from a chat to another chat that names
 * its agent (a `pushState` switches the conversation in place), `reload` otherwise.
 */
export function chatNavigationMode(href, current) {
  let from
  let to
  try {
    from = new URL(current)
    to = new URL(href, from)
  } catch {
    return 'reload'
  }
  if (to.origin !== from.origin || to.pathname !== '/chat' || from.pathname !== '/chat') return 'reload'
  const rel = (u) => `${u.pathname}${u.search}${u.hash}`
  if (rel(to) === rel(from)) return 'none'
  return to.searchParams.get('agent') ? 'history' : 'reload'
}

// ---- tag management and data (D17) --------------------------------------

/** Name of the export file: `mission-tags-YYYY-MM-DD.json`, in local time. */
export function exportFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `mission-tags-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`
}

/** Tags a tag can be merged into: every other one, by name. */
export function mergeTargets(tags, id) {
  return tags.filter((x) => x.id !== id).sort((a, b) => a.name.localeCompare(b.name))
}

/** The JSON object of an export file, or null when the text is not one. */
export function readExport(text) {
  try {
    const data = JSON.parse(String(text))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null
  } catch {
    return null
  }
}

/** Sorts the tag bar: most used first, then by name. */
export function sortTags(tags, tab) {
  const count = (t) => (tab === 'tasks' ? t.task_count : t.mission_count) ?? 0
  return [...tags].sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name))
}

export const DEFAULT_NEW_COLOR = '#6366f1'

/** Checks the name typed in the "new tag" field against the account's tags (names are unique, any case). */
export function validNewTag(raw, tags) {
  const name = String(raw).trim().replace(/\s+/g, ' ')
  if (!name) return { error: 'empty' }
  if (name.length > 48) return { error: 'long' }
  if (tags.some((x) => x.name.toLowerCase() === name.toLowerCase())) return { error: 'exists' }
  return { name }
}

/** The filter a view stores, from the widget's state. */
export function viewFilterOf({ tags = [], match = 'all', q = '', archives = false, agents = [] } = {}) {
  return { tags: [...tags], match: match === 'any' ? 'any' : 'all', q: String(q).trim(), archived: archives ? 'show' : 'hide', agents: [...agents] }
}

/** Widget state from a stored view filter (`archived: 'only'` shows archives too). */
export function stateOfView(filter = {}) {
  return {
    selected: Array.isArray(filter.tags) ? [...filter.tags] : [],
    match: filter.match === 'any' ? 'any' : 'all',
    text: typeof filter.q === 'string' ? filter.q : '',
    archives: filter.archived === 'show' || filter.archived === 'only',
    agents: Array.isArray(filter.agents) ? filter.agents.filter((a) => typeof a === 'string') : [],
  }
}

/** True when the current filter is exactly the one the view stores (tags compared as a set). */
export function sameFilter(a, b) {
  const norm = (f) => {
    const s = stateOfView(f)
    return viewFilterOf({ tags: s.selected, match: s.match, q: s.text, archives: s.archives, agents: s.agents })
  }
  const x = norm(a)
  const y = norm(b)
  const sameSet = (p, q) => p.length === q.length && p.every((v) => q.includes(v))
  return x.match === y.match && x.q === y.q && x.archived === y.archived && sameSet(x.tags, y.tags) && sameSet(x.agents, y.agents)
}

// ---- agents filter and grouping by main chat ---------------------------------

/** Agents the picker offers: those the list answer names, plus the picked ones it no longer does. */
export function agentOptions(available, picked) {
  const all = new Set([...(available ?? []), ...(picked ?? [])].filter((a) => typeof a === 'string' && a))
  return [...all].sort((a, b) => a.localeCompare(b))
}

/**
 * Missions grouped under the main chat that launched them: each listed mission climbs its
 * `parent_id` chain through the listed missions, and the highest one it reaches heads the
 * group. A mission whose parent is not listed (filtered out, or too old) heads its own group.
 * Heads keep the list order; `children` too.
 */
export function groupByMainChat(items) {
  const byId = new Map(items.map((item) => [item.id, item]))
  const headOf = (item) => {
    let cur = item
    const seen = new Set([cur.id])
    while (cur.parent_id && byId.has(cur.parent_id) && !seen.has(cur.parent_id)) {
      cur = byId.get(cur.parent_id)
      seen.add(cur.id)
    }
    return cur.id
  }
  const climbed = new Map(items.map((item) => [item.id, headOf(item)]))
  // A chain that loops has no top: each of its missions heads its own group.
  const top = (item) => {
    const head = climbed.get(item.id)
    return climbed.get(head) === head ? head : item.id
  }
  const groups = new Map()
  const heads = []
  for (const item of items) {
    const head = top(item)
    if (!groups.has(head)) groups.set(head, [])
    if (head === item.id) heads.push(item)
    else groups.get(head).push(item)
  }
  return heads.map((item) => ({ item, children: groups.get(item.id) }))
}

/** The rows on screen, in order: each head, then its children when its group is expanded. */
export function visibleRows(groups, expanded) {
  const out = []
  for (const g of groups) {
    out.push({ item: g.item, depth: 0, count: g.children.length })
    if (g.children.length && expanded.includes(g.item.id)) for (const child of g.children) out.push({ item: child, depth: 1, count: 0 })
  }
  return out
}

/** Checks a view name against the account's views (unique, any case); `exceptId` is the view being renamed. */
export function validViewName(raw, views, exceptId) {
  const name = String(raw).trim().replace(/\s+/g, ' ')
  if (!name) return { error: 'empty' }
  if ([...name].length > 64) return { error: 'long' }
  if (views.some((v) => v.id !== exceptId && v.name.toLowerCase() === name.toLowerCase())) return { error: 'exists' }
  return { name }
}

/** Moves `id` one step (-1 up, +1 down) in a list of ids. Out of range: unchanged. */
export function moveId(ids, id, step) {
  const from = ids.indexOf(id)
  const to = from + step
  if (from < 0 || to < 0 || to >= ids.length) return ids
  const out = [...ids]
  out.splice(from, 1)
  out.splice(to, 0, id)
  return out
}

/** The eight colours offered for tags and rules. The three rule defaults are among them. */
export const PALETTE = [
  { name: 'blue', hex: '#3b82f6' },
  { name: 'green', hex: '#22c55e' },
  { name: 'pink', hex: '#ec4899' },
  { name: 'indigo', hex: '#6366f1' },
  { name: 'amber', hex: '#f59e0b' },
  { name: 'red', hex: '#ef4444' },
  { name: 'teal', hex: '#14b8a6' },
  { name: 'slate', hex: '#64748b' },
]

/** `#rrggbb` (lower case) from what a person types (`#abc`, `ABCDEF`, ` #AbCdEf `), or null. */
export function normalizeHex(raw) {
  const s = String(raw ?? '').trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{3}$/.test(s)) return `#${[...s].map((c) => c + c).join('')}`
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`
  return null
}

/**
 * What a palette shows for `value`: the colour as `#rrggbb` (null when unreadable) and the
 * preset it matches, any case (`#3B82F6` is blue), or null for a colour outside the palette.
 */
export function paletteState(value) {
  const current = normalizeHex(value)
  return { current, preset: PALETTE.find((p) => p.hex === current)?.name ?? null }
}

/** Light tint of a tag colour, drawn behind its name: `rgba()` at `alpha`. */
export function tint(hex, alpha) {
  const n = normalizeHex(hex)
  if (!n) return 'hsl(var(--muted))'
  const v = parseInt(n.slice(1), 16)
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`
}

/** The first `max` items, and how many are left over for a "+N" chip. */
export function splitOverflow(list, max) {
  const n = Math.max(0, Math.floor(max))
  if (list.length <= n) return { shown: list, rest: 0 }
  return { shown: list.slice(0, n), rest: list.length - n }
}

/** Estimated width in px of a filter pill: 11 px text plus dot and padding, capped like the pill. */
export function pillWidth(name, { charWidth = 6.5, chrome = 22, max = 140 } = {}) {
  return Math.min(max, Math.ceil([...String(name ?? '')].length * charWidth + chrome))
}

/**
 * How many pills, in order, fit on `lines` rows of `width` px. When they do not all fit,
 * room is kept on the last row for a "+N" chip `moreWidth` px wide. An unknown width shows all.
 */
export function fitPills(widths, width, { lines = 2, gap = 4, moreWidth = 30 } = {}) {
  if (!(width > 0)) return widths.length
  const fits = (count, reserve) => {
    let line = 1
    let x = 0
    const put = (w) => {
      const need = x === 0 ? w : x + gap + w
      if (need <= width) x = need
      else {
        line++
        x = w
      }
      return line <= lines
    }
    for (let i = 0; i < count; i++) if (!put(Math.min(widths[i], width))) return false
    return reserve ? put(reserve) : true
  }
  if (fits(widths.length, 0)) return widths.length
  let k = widths.length - 1
  while (k > 0 && !fits(k, moreWidth)) k--
  return k
}

/** Bulk selection of the widget's rows: nothing picked, no Shift+click anchor. */
export const NO_SELECTION = { ids: [], anchor: null }

/**
 * Picked ids after a click on the box of `id`. With Shift and an anchor still listed, every
 * row from the anchor to `id` (in `order`, the rows on screen) takes the new state of `id`.
 */
export function pickRange(order, picked, anchor, id, shift) {
  const on = !picked.includes(id)
  const from = shift && anchor != null ? order.indexOf(anchor) : -1
  const to = order.indexOf(id)
  if (from < 0 || to < 0) return toggleId(picked, id)
  const range = order.slice(Math.min(from, to), Math.max(from, to) + 1)
  if (!on) return picked.filter((x) => !range.includes(x))
  return [...picked, ...range.filter((x) => !picked.includes(x))]
}

/** State of a box over several ids: `true` (every one picked), `'mixed'` (some) or `false`. */
export function visibleState(order, picked) {
  const n = order.filter((id) => picked.includes(id)).length
  if (n === 0) return false
  return n === order.length ? true : 'mixed'
}

/** The "every visible row" box: unpicks them all when all are picked, else picks them all. */
export function toggleVisible(order, picked) {
  if (visibleState(order, picked) === true) return picked.filter((id) => !order.includes(id))
  return [...picked, ...order.filter((id) => !picked.includes(id))]
}

/** A tag over the picked rows: `true` on every one, `'mixed'` on some, `false` on none. */
export function tagState(items, tagId) {
  const n = items.filter((item) => (item.tags ?? []).some((x) => x.id === tagId)).length
  if (n === 0) return false
  return n === items.length ? true : 'mixed'
}

/** Body of a bulk request for a click on a tag: on every row → removed from all, else added to all. */
export function bulkTagBody(ids, state, tagId) {
  return state === true ? { ids: [...ids], removeTagIds: [tagId] } : { ids: [...ids], addTagIds: [tagId] }
}

/** True to archive the picked missions, false to unarchive them (only when every one is archived). */
export function bulkArchiveTo(items) {
  return !(items.length > 0 && items.every((item) => item.archived))
}

/**
 * The list after a bulk answer: rows of `updated` take their new tags and archive state;
 * with archives hidden, a row that is now archived leaves the list, as a reload would do.
 */
export function applyBulk(items, updated, { hideArchived = false } = {}) {
  const byId = new Map(updated.map((u) => [u.id, u]))
  const out = []
  for (const item of items) {
    const u = byId.get(item.id)
    if (!u) {
      out.push(item)
      continue
    }
    const next = { ...item, tags: Array.isArray(u.tags) ? u.tags : item.tags }
    if (typeof u.archived === 'boolean') next.archived = u.archived
    if (hideArchived && next.archived) continue
    out.push(next)
  }
  return out
}

/** The selection restricted to the rows still listed (a filter change or an archive removes some). */
export function keepListed(selection, items) {
  const ids = pruneIds(selection.ids, items)
  if (ids === selection.ids) return selection
  return { ids, anchor: ids.includes(selection.anchor) ? selection.anchor : null }
}

// ---- filter dropdowns and the folded summary (2026-12-02) ---------------------

/** Lower case without accents, to compare names the way a person types them. */
const fold = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()

/** Options whose name holds every word typed (any case, any accent), in their order. */
export function matchOptions(options, query) {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return options
  return options.filter((o) => {
    const name = fold(o.name)
    return words.every((w) => name.includes(w))
  })
}

/**
 * The one-line summary of the folded search block: the tab, then what narrows the list
 * (the search in quotes, tags with all / any, agents, archives shown). Labels come translated.
 */
export function filterSummary({ tab, q = '', tags = [], agents = [], archives = null, match = null } = {}) {
  const out = [tab]
  const text = String(q).trim()
  if (text) out.push(`“${text}”`)
  if (tags.length) out.push(match ? `${tags.join(', ')} (${match})` : tags.join(', '))
  if (agents.length) out.push(agents.join(', '))
  if (archives) out.push(archives)
  return out.filter(Boolean)
}

// ---- new mission (2026-12-02) -------------------------------------------------

/** Role order of Timon's own "New mission with" list, after the orchestrator. */
const ROLE_ORDER = ['coder', 'reviewer', 'merger', 'ops', 'librarian', 'research']
const roleRank = (a) => {
  const i = ROLE_ORDER.indexOf(String(a.role ?? '').toLowerCase())
  return i === -1 ? ROLE_ORDER.length : i
}

/**
 * Agents a new mission can start with, by project as Timon's Missions list offers them: in each
 * project its orchestrator first, then by role (coder, reviewer, merger, ops, librarian,
 * research, others) and name. Temporary agents are left out. Projects by name, no project last.
 */
export function newMissionChoices(agents) {
  const byProject = new Map()
  for (const a of Array.isArray(agents) ? agents : []) {
    if (!a || typeof a.name !== 'string' || !a.name || a.ephemeral === true) continue
    const project = typeof a.project === 'string' && a.project ? a.project : ''
    if (!byProject.has(project)) byProject.set(project, [])
    byProject.get(project).push(a)
  }
  const head = (list) => list.find((a) => a.role === 'orchestrator') ?? list.find((a) => a.orchestrator === true) ?? null
  return [...byProject.entries()]
    .sort(([a], [b]) => (a === '') - (b === '') || a.localeCompare(b))
    .map(([project, list]) => {
      const lead = head(list)
      const rest = list.filter((a) => a !== lead).sort((a, b) => roleRank(a) - roleRank(b) || a.name.localeCompare(b.name))
      return { project: project || null, agents: (lead ? [lead, ...rest] : rest).map((a) => ({ name: a.name, role: typeof a.role === 'string' ? a.role : null })) }
    })
}

/** The page Timon opens for a blank conversation with `agent`. */
export function newMissionPath(agent) {
  return `/chat?agent=${encodeURIComponent(agent)}&fresh=1`
}
