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
