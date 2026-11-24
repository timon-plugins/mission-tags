// HTTP routes of the plugin, mounted by Timon under /api/plugins/mission-tags/.
// Every handler reads the caller with `user()` at request time and scopes
// every read and write to that account.

import {
  InputError,
  NAME_MAX,
  VIEW_NAME_MAX,
  bodyOf,
  parseArchivedMode,
  parseBoolean,
  parseColor,
  parseIdList,
  parseIdQuery,
  parseMatchMode,
  parseName,
  parsePosition,
  parseQueryText,
  parseRuleKind,
  parseTagKind,
  parseViewFilter,
} from './validate.js'

/** Most recent missions read when no tag or archive filter narrows the list. */
export const RECENT_DEFAULT = 200
export const RECENT_MAX = 1000
/** Ceiling of missions fetched one by one for a tag or archive filter. */
export const FETCH_MAX = 500

function notFound(what) {
  return new InputError(`${what} not found`, 404, 'not_found')
}

/** Fields of a Timon mission the plugin exposes. Never the prompt nor the summary. */
function publicMission(m) {
  return {
    id: String(m.id),
    title: typeof m.title === 'string' ? m.title : null,
    agent: typeof m.agent_name === 'string' ? m.agent_name : null,
    status: typeof m.status === 'string' ? m.status : null,
    started_at: m.started_at ?? null,
    ended_at: m.ended_at ?? null,
  }
}

function sortKey(value) {
  if (typeof value === 'number') return value
  const parsed = Date.parse(String(value ?? ''))
  return Number.isNaN(parsed) ? 0 : parsed
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./store.js').createStore>} deps.store
 * @param {() => ({ id: string } | undefined)} deps.user  ctx.user
 * @param {{ get(id: string): Promise<unknown>, list(o?: object): Promise<unknown[]> }} deps.missions  ctx.missions
 * @param {{ error(...a: unknown[]): void }} [deps.log]
 */
export function createHandlers({ store, user, missions, log }) {
  /** Account id of the caller; a request without one is refused, never defaulted. */
  function callerId() {
    const id = user()?.id
    if (typeof id !== 'string' || !id) throw new InputError('a signed-in account is required', 401, 'unauthenticated')
    return id
  }

  /** The mission as the caller sees it, or undefined (deleted or someone else's). */
  async function visibleMission(missionId) {
    try {
      const m = await missions.get(missionId)
      return m && typeof m === 'object' ? m : undefined
    } catch (err) {
      if (err && (err.code === 'not_found' || err.code === 'invalid')) return undefined
      throw err
    }
  }

  async function requireMission(missionId) {
    const m = await visibleMission(missionId)
    if (!m) throw notFound('mission')
    return m
  }

  function requireOwnTags(userId, tagIds) {
    const unknown = store.unknownTagIds(userId, tagIds)
    if (unknown.length) throw new InputError(`unknown tag id: ${unknown.join(', ')}`, 400, 'unknown_tag')
  }

  // ---- tags -------------------------------------------------------------

  const listTags = async () => ({ tags: store.listTags(callerId()) })

  async function createTag(req) {
    const userId = callerId()
    const body = bodyOf(req)
    const tag = store.createTag(userId, {
      name: parseName(body.name, NAME_MAX),
      color: parseColor(body.color),
      kind: parseTagKind(body.kind),
    })
    return { status: 201, body: { tag } }
  }

  async function updateTag(req) {
    const userId = callerId()
    const body = bodyOf(req)
    const patch = {}
    if (body.name !== undefined) patch.name = parseName(body.name, NAME_MAX)
    if (body.color !== undefined) patch.color = parseColor(body.color)
    if (Object.keys(patch).length === 0) throw new InputError('nothing to change: send `name` and/or `color`')
    const tag = store.updateTag(userId, req.params.id, patch)
    if (!tag) throw notFound('tag')
    return { tag }
  }

  async function deleteTag(req) {
    if (!store.deleteTag(callerId(), req.params.id)) throw notFound('tag')
    return { status: 204 }
  }

  // ---- missions ---------------------------------------------------------

  async function listMissions(req) {
    const userId = callerId()
    const query = req.query ?? {}
    let filter = {
      tags: parseIdQuery(query.tags),
      match: parseMatchMode(query.match),
      q: parseQueryText(query.q),
      archived: parseArchivedMode(query.archived),
    }
    if (query.view) {
      const view = store.getView(userId, String(query.view))
      if (!view) throw notFound('view')
      // The saved filter, overridden by what the request states explicitly.
      const saved = parseViewFilter(view.filter)
      filter = {
        tags: query.tags !== undefined ? filter.tags : saved.tags,
        match: query.match !== undefined ? filter.match : saved.match,
        q: query.q !== undefined ? filter.q : saved.q,
        archived: query.archived !== undefined ? filter.archived : saved.archived,
      }
    }
    let limit = RECENT_DEFAULT
    if (query.limit !== undefined) {
      limit = Number(query.limit)
      if (!Number.isInteger(limit) || limit < 1) throw new InputError('`limit` must be a positive integer')
      limit = Math.min(limit, RECENT_MAX)
    }

    // Candidates: missions the local tables point at when a filter narrows
    // the set (whatever their age), the most recent ones otherwise.
    let found = []
    let truncated = false
    let source
    if (filter.tags.length || filter.archived === 'only') {
      source = 'index'
      let ids = filter.tags.length
        ? store.missionIdsWithTags(userId, filter.tags, filter.match)
        : store.archivedMissionIds(userId)
      if (ids.length > FETCH_MAX) {
        truncated = true
        ids = ids.slice(0, FETCH_MAX)
      }
      const fetched = await Promise.all(ids.map((id) => visibleMission(id)))
      found = fetched.filter(Boolean)
    } else {
      source = 'recent'
      const list = await missions.list({ limit })
      found = Array.isArray(list) ? list.filter((m) => m && typeof m === 'object' && m.id !== undefined) : []
      truncated = found.length >= limit
    }

    let rows = found.map(publicMission)
    const ids = rows.map((m) => m.id)
    const archived = store.archivedAt(userId, ids)
    if (filter.archived === 'hide') rows = rows.filter((m) => !archived.has(m.id))
    if (filter.archived === 'only') rows = rows.filter((m) => archived.has(m.id))
    const tags = store.tagsForMissions(userId, rows.map((m) => m.id))
    if (filter.q) {
      const needle = filter.q.toLocaleLowerCase()
      rows = rows.filter((m) =>
        [m.title, m.agent, ...(tags.get(m.id) ?? []).map((t) => t.name)].some(
          (s) => typeof s === 'string' && s.toLocaleLowerCase().includes(needle),
        ),
      )
    }
    rows.sort((a, b) => sortKey(b.started_at) - sortKey(a.started_at))
    return {
      missions: rows.map((m) => ({
        ...m,
        archived: archived.has(m.id),
        archived_at: archived.get(m.id) ?? null,
        tags: tags.get(m.id) ?? [],
      })),
      filter,
      window: { source, limit: source === 'recent' ? limit : FETCH_MAX, truncated },
    }
  }

  async function setMissionTags(req) {
    const userId = callerId()
    const body = bodyOf(req)
    const tagIds = parseIdList(body.tagIds)
    await requireMission(req.params.id)
    requireOwnTags(userId, tagIds)
    return { mission_id: req.params.id, tags: store.setManualMissionTags(userId, req.params.id, tagIds) }
  }

  async function archiveMission(req) {
    const userId = callerId()
    await requireMission(req.params.id)
    return { mission_id: req.params.id, archived: true, archived_at: store.archive(userId, req.params.id) }
  }

  async function unarchiveMission(req) {
    const userId = callerId()
    await requireMission(req.params.id)
    store.unarchive(userId, req.params.id)
    return { mission_id: req.params.id, archived: false, archived_at: null }
  }

  // ---- views ------------------------------------------------------------

  const listViews = async () => ({ views: store.listViews(callerId()) })

  async function createView(req) {
    const userId = callerId()
    const body = bodyOf(req)
    const name = parseName(body.name, VIEW_NAME_MAX)
    const filter = parseViewFilter(body.filter ?? {})
    const position = body.position === undefined ? undefined : parsePosition(body.position)
    return { status: 201, body: { view: store.createView(userId, { name, filter, position }) } }
  }

  async function updateView(req) {
    const userId = callerId()
    const body = bodyOf(req)
    const patch = {}
    if (body.name !== undefined) patch.name = parseName(body.name, VIEW_NAME_MAX)
    if (body.filter !== undefined) patch.filter = parseViewFilter(body.filter)
    if (body.position !== undefined) patch.position = parsePosition(body.position)
    if (Object.keys(patch).length === 0) throw new InputError('nothing to change: send `name`, `filter` and/or `position`')
    const view = store.updateView(userId, req.params.id, patch)
    if (!view) throw notFound('view')
    return { view }
  }

  async function deleteView(req) {
    if (!store.deleteView(callerId(), req.params.id)) throw notFound('view')
    return { status: 204 }
  }

  // ---- rules ------------------------------------------------------------

  const listRules = async () => ({ rules: store.listRules(callerId()) })

  async function updateRule(req) {
    const userId = callerId()
    const kind = parseRuleKind(req.params.kind)
    const body = bodyOf(req)
    const patch = {}
    if (body.color !== undefined) patch.color = parseColor(body.color)
    if (body.enabled !== undefined) patch.enabled = parseBoolean(body.enabled, 'enabled')
    if (Object.keys(patch).length === 0) throw new InputError('nothing to change: send `color` and/or `enabled`')
    return { rule: store.updateRule(userId, kind, patch) }
  }

  const table = [
    ['get', '/tags', listTags],
    ['post', '/tags', createTag],
    ['patch', '/tags/:id', updateTag],
    ['delete', '/tags/:id', deleteTag],
    ['get', '/missions', listMissions],
    ['put', '/missions/:id/tags', setMissionTags],
    ['post', '/missions/:id/archive', archiveMission],
    ['delete', '/missions/:id/archive', unarchiveMission],
    ['get', '/views', listViews],
    ['post', '/views', createView],
    ['patch', '/views/:id', updateView],
    ['delete', '/views/:id', deleteView],
    ['get', '/rules', listRules],
    ['patch', '/rules/:kind', updateRule],
  ]

  /** Wraps a handler: JSON answer, explained 4xx, generic 500 logged. */
  function wrap(handler) {
    return async (req, res) => {
      try {
        const out = await handler(req)
        if (out && out.status !== undefined) {
          if (out.status === 204) res.status(204).end()
          else res.status(out.status).json(out.body)
        } else {
          res.json(out)
        }
      } catch (err) {
        if (err instanceof InputError) {
          res.status(err.status).json({ error: err.code, message: err.message })
          return
        }
        log?.error?.('mission-tags route failed', err)
        res.status(500).json({ error: 'internal_error' })
      }
    }
  }

  return {
    table,
    /** Mounts every route on an Express-compatible router. */
    mount(router) {
      for (const [method, path, handler] of table) router[method](path, wrap(handler))
      return router
    },
  }
}
