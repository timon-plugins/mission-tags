// Pure helpers of the widget (no React, no Timon import): tested on their own.
// `scripts/build.mjs` inlines this file into `lib/client.js`.

export const RULE_KINDS = ['project', 'agent', 'feature']

/** Query string of `GET /missions` or `GET /tasks`. Archives only concern missions. */
export function buildListPath(tab, { tags = [], match = 'all', q = '', archives = false } = {}) {
  const params = []
  if (tags.length) {
    params.push(`tags=${encodeURIComponent(tags.join(','))}`)
    params.push(`match=${match === 'any' ? 'any' : 'all'}`)
  }
  const text = String(q).trim()
  if (text) params.push(`q=${encodeURIComponent(text)}`)
  if (tab === 'missions') params.push(`archived=${archives ? 'show' : 'hide'}`)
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

/** Where a click on a row goes: the chat of a mission, or the task's mission, or the board. */
export function targetPath(tab, item) {
  if (tab === 'missions') return `/chat?mission=${encodeURIComponent(item.id)}`
  if (item.mission_id) return `/chat?mission=${encodeURIComponent(item.mission_id)}`
  return '/kanban'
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
export function viewFilterOf({ tags = [], match = 'all', q = '', archives = false } = {}) {
  return { tags: [...tags], match: match === 'any' ? 'any' : 'all', q: String(q).trim(), archived: archives ? 'show' : 'hide' }
}

/** Widget state from a stored view filter (`archived: 'only'` shows archives too). */
export function stateOfView(filter = {}) {
  return {
    selected: Array.isArray(filter.tags) ? [...filter.tags] : [],
    match: filter.match === 'any' ? 'any' : 'all',
    text: typeof filter.q === 'string' ? filter.q : '',
    archives: filter.archived === 'show' || filter.archived === 'only',
  }
}

/** True when the current filter is exactly the one the view stores (tags compared as a set). */
export function sameFilter(a, b) {
  const norm = (f) => {
    const s = stateOfView(f)
    return viewFilterOf({ tags: s.selected, match: s.match, q: s.text, archives: s.archives })
  }
  const x = norm(a)
  const y = norm(b)
  return x.match === y.match && x.q === y.q && x.archived === y.archived && x.tags.length === y.tags.length && x.tags.every((id) => y.tags.includes(id))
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
