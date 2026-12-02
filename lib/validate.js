// Input checks shared by the routes. Pure functions: no I/O, no Timon API.

export const TAG_KINDS = ['manual', 'project', 'agent', 'feature']
export const RULE_KINDS = ['project', 'agent', 'feature']
export const NAME_MAX = 48
export const VIEW_NAME_MAX = 64
export const ARCHIVED_MODES = ['hide', 'show', 'only']
export const MATCH_MODES = ['all', 'any']

/** Neutral default colours of the auto-tagging rules (editable per account). */
export const RULE_DEFAULTS = {
  project: { color: '#3b82f6', enabled: true },
  agent: { color: '#22c55e', enabled: true },
  feature: { color: '#ec4899', enabled: true },
}

export class InputError extends Error {
  constructor(message, status = 400, code = 'invalid') {
    super(message)
    this.status = status
    this.code = code
  }
}

const COLOR_RE = /^#[0-9a-f]{6}$/

/** `#RRGGBB` (any case) → `#rrggbb`; anything else is refused. */
export function parseColor(raw) {
  if (typeof raw !== 'string') throw new InputError('`color` must be a #rrggbb string')
  const color = raw.trim().toLowerCase()
  if (!COLOR_RE.test(color)) throw new InputError('`color` must be a #rrggbb string')
  return color
}

/** Trimmed, inner whitespace collapsed, 1..max characters, no control characters. */
export function parseName(raw, max = NAME_MAX, field = 'name') {
  if (typeof raw !== 'string') throw new InputError(`\`${field}\` must be a string`)
  const name = raw.replace(/\s+/g, ' ').trim()
  if (!name) throw new InputError(`\`${field}\` must not be empty`)
  if ([...name].length > max) throw new InputError(`\`${field}\` must be at most ${max} characters`)
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new InputError(`\`${field}\` must not contain control characters`)
  return name
}

export function parseTagKind(raw) {
  if (raw === undefined) return 'manual'
  if (!TAG_KINDS.includes(raw)) throw new InputError(`\`kind\` must be one of ${TAG_KINDS.join(', ')}`)
  return raw
}

/** Most missions or tasks one bulk request may touch. */
export const BULK_MAX = 500

/** A list of ids, deduplicated, order kept. */
export function parseIdList(raw, field = 'tagIds', max = 100) {
  if (!Array.isArray(raw)) throw new InputError(`\`${field}\` must be an array of ids`)
  if (raw.length > max) throw new InputError(`\`${field}\` holds at most ${max} ids`)
  const out = []
  for (const id of raw) {
    if (typeof id !== 'string' || !id.trim()) throw new InputError(`\`${field}\` must be an array of ids`)
    if (!out.includes(id)) out.push(id)
  }
  return out
}

/** `a,b,c` (query string) or an array → id list; empty / absent → []. */
export function parseIdQuery(raw) {
  if (raw === undefined || raw === null || raw === '') return []
  const parts = Array.isArray(raw) ? raw.flatMap((r) => String(r).split(',')) : String(raw).split(',')
  return parseIdList(parts.map((p) => p.trim()).filter(Boolean))
}

export function parseBoolean(raw, field) {
  if (typeof raw !== 'boolean') throw new InputError(`\`${field}\` must be a boolean`)
  return raw
}

/** Query `archived`: hide (default) | show | only. `true`/`false` read as show/hide. */
export function parseArchivedMode(raw) {
  if (raw === undefined || raw === '') return 'hide'
  if (raw === 'true' || raw === true || raw === '1') return 'show'
  if (raw === 'false' || raw === false || raw === '0') return 'hide'
  if (!ARCHIVED_MODES.includes(raw)) throw new InputError(`\`archived\` must be one of ${ARCHIVED_MODES.join(', ')}`)
  return raw
}

export function parseMatchMode(raw) {
  if (raw === undefined || raw === '') return 'all'
  if (!MATCH_MODES.includes(raw)) throw new InputError(`\`match\` must be one of ${MATCH_MODES.join(', ')}`)
  return raw
}

/** Most agents one filter may name, and the longest agent name accepted. */
export const AGENTS_MAX = 50
const AGENT_NAME_MAX = 200

/** Agent names of a filter (array, or `a,b` in a query string): trimmed, deduplicated, order kept. */
export function parseAgentList(raw, field = 'agents') {
  if (raw === undefined || raw === null || raw === '') return []
  const parts = Array.isArray(raw) ? raw : String(raw).split(',')
  if (parts.length > AGENTS_MAX) throw new InputError(`\`${field}\` holds at most ${AGENTS_MAX} agents`)
  const out = []
  for (const part of parts) {
    if (typeof part !== 'string') throw new InputError(`\`${field}\` must be a list of agent names`)
    const name = part.trim()
    if (!name) continue
    if (name.length > AGENT_NAME_MAX || /[\u0000-\u001f\u007f]/.test(name)) throw new InputError(`\`${field}\` holds an invalid agent name`)
    if (!out.includes(name)) out.push(name)
  }
  return out
}

export function parseQueryText(raw) {
  if (raw === undefined || raw === null) return ''
  const q = String(raw).trim()
  if (q.length > 200) throw new InputError('`q` must be at most 200 characters')
  return q
}

/**
 * Saved filter of a view. Only known keys are kept, so a stored view never
 * carries anything the routes would not understand.
 */
export function parseViewFilter(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new InputError('`filter` must be an object')
  }
  return {
    tags: raw.tags === undefined ? [] : parseIdList(raw.tags, 'filter.tags'),
    match: parseMatchMode(raw.match),
    q: parseQueryText(raw.q),
    archived: parseArchivedMode(raw.archived),
    agents: parseAgentList(raw.agents, 'filter.agents'),
  }
}

export function parsePosition(raw) {
  if (!Number.isInteger(raw) || raw < 0 || raw > 10_000) throw new InputError('`position` must be an integer between 0 and 10000')
  return raw
}

export function parseRuleKind(raw) {
  if (!RULE_KINDS.includes(raw)) throw new InputError(`unknown rule kind (expected ${RULE_KINDS.join(', ')})`, 404, 'not_found')
  return raw
}

/** Request body as an object (absent body → {}). */
export function bodyOf(req) {
  const body = req.body
  if (body === undefined || body === null || body === '') return {}
  if (typeof body !== 'object' || Array.isArray(body)) throw new InputError('the body must be a JSON object')
  return body
}
