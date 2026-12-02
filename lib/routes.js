// HTTP routes of the plugin, mounted by Timon under /api/plugins/mission-tags/.
// Every handler reads the caller with `user()` at request time and scopes
// every read and write to that account.

import {
  BULK_MAX,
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
  parseAgentList,
  parseRuleKind,
  parseTagKind,
  parseViewFilter,
} from './validate.js'

import { isTimonId } from './auto.js'
import { importTargets, parseExport } from './transfer.js'

/** Most recent missions read when no tag or archive filter narrows the list. */
export const RECENT_DEFAULT = 200
export const RECENT_MAX = 1000
/** Ceiling of missions fetched one by one for a tag or archive filter. */
export const FETCH_MAX = 500
/** Most conversations the full-text search brings into one answer. */
export const SEARCH_HITS = 100
/**
 * How long after its start a mission may still set its feature tag through
 * the anonymous agent route. Bounds a mission whose end the plugin missed
 * (daemon restart): its id stops opening the route after this.
 */
export const FEATURE_WINDOW_MS = 24 * 60 * 60 * 1000

function notFound(what) {
  return new InputError(`${what} not found`, 404, 'not_found')
}

function parseLimit(raw) {
  if (raw === undefined) return RECENT_DEFAULT
  const limit = Number(raw)
  if (!Number.isInteger(limit) || limit < 1) throw new InputError('`limit` must be a positive integer')
  return Math.min(limit, RECENT_MAX)
}

/** Fields of a Kanban task the plugin exposes. Never the description, comments or reasons. */
function publicTask(t) {
  return {
    id: String(t.id),
    title: typeof t.title === 'string' ? t.title : null,
    agent: typeof t.agent_name === 'string' ? t.agent_name : null,
    status: typeof t.status === 'string' ? t.status : null,
    type: typeof t.type === 'string' ? t.type : null,
    project: typeof t.project === 'string' ? t.project : null,
    mission_id: typeof t.mission_id === 'string' ? t.mission_id : null,
    created_at: t.created_at ?? null,
    updated_at: t.updated_at ?? null,
  }
}

/** Fields of a Timon mission the plugin exposes. Never the prompt nor the summary. */
function publicMission(m) {
  return {
    id: String(m.id),
    title: typeof m.title === 'string' ? m.title : null,
    agent: typeof m.agent_name === 'string' ? m.agent_name : null,
    // The conversation that launched it (a delegation, or a Kanban task an orchestrator created).
    parent_id: typeof m.parent_mission_id === 'string' && m.parent_mission_id ? m.parent_mission_id : null,
    // The CLI's own session id (Copy CLI session ID in the row's menu), as Timon's list shows it.
    session_id: typeof m.session_id === 'string' && m.session_id ? m.session_id : null,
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
 * @param {{ get(id: string): unknown, list(o?: object): unknown }} [deps.kanban]  ctx.kanban
 * @param {{ error(...a: unknown[]): void }} [deps.log]
 * @param {() => number} [deps.now]
 */
export function createHandlers({ store, user, missions, kanban, log, now = () => Date.now() }) {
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

  /**
   * Missions whose conversation holds `q` (Timon's full-text index, `missions:transcript`):
   * mission id -> the first snippet. Empty when the permission is not granted or the index
   * fails: the search then falls back to titles, agents and tags.
   */
  async function contentHits(q) {
    if (!q || typeof missions.search !== 'function') return new Map()
    try {
      const res = await missions.search(q, { limit: SEARCH_HITS })
      const out = new Map()
      for (const hit of Array.isArray(res?.hits) ? res.hits : []) {
        const id = typeof hit?.mission_id === 'string' ? hit.mission_id : null
        if (id && !out.has(id)) out.set(id, typeof hit.snippet === 'string' ? hit.snippet.slice(0, 300) : null)
      }
      return out
    } catch (err) {
      log?.error?.('mission-tags: content search unavailable', err?.code ?? err?.name ?? String(err))
      return new Map()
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

  // ---- tag management: merge, export, import (D17) -------------------------

  /** Body `{ intoId }`: every assignment of `:id` moves to `intoId`, then `:id` is deleted. */
  async function mergeTag(req) {
    const userId = callerId()
    const intoId = bodyOf(req).intoId
    if (typeof intoId !== 'string' || !intoId.trim()) throw new InputError('`intoId` must be a tag id')
    if (intoId === req.params.id) throw new InputError('a tag cannot be merged into itself', 400, 'same_tag')
    const tag = store.mergeTag(userId, req.params.id, intoId)
    if (!tag) throw notFound('tag')
    return { tag }
  }

  const exportData = async () => store.exportData(callerId())

  /** Ids among `ids` that `get` finds for the caller, read a few at a time. */
  async function visibleIds(ids, get) {
    const out = new Set()
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50)
      const found = await Promise.all(chunk.map((id) => get(id)))
      chunk.forEach((id, j) => found[j] && out.add(id))
    }
    return out
  }

  /**
   * Body `{ data, mode: 'merge' }`: merges an export into the caller's account.
   * Missions and tasks this installation does not know for the caller are counted
   * in `skipped`; nothing is ever deleted.
   */
  async function importData(req) {
    const userId = callerId()
    const body = bodyOf(req)
    if (body.mode !== undefined && body.mode !== 'merge') throw new InputError('`mode` must be "merge"')
    const data = parseExport(body.data)
    const targets = importTargets(data)
    const visible = {
      missions: await visibleIds(targets.missions, visibleMission),
      tasks: await visibleIds(targets.tasks, visibleTask),
    }
    const skipped = targets.missions.length - visible.missions.size + targets.tasks.length - visible.tasks.size
    return { ...store.importData(userId, data, visible), skipped }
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
      agents: parseAgentList(query.agents),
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
        agents: query.agents !== undefined ? filter.agents : saved.agents,
      }
    }
    const limit = parseLimit(query.limit)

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

    // Conversations that hold the words, older ones included (outside the recent window).
    const hits = await contentHits(filter.q)
    if (source === 'recent' && hits.size) {
      const known = new Set(found.map((m) => String(m.id)))
      const extra = await Promise.all([...hits.keys()].filter((id) => !known.has(id)).map((id) => visibleMission(id)))
      found = found.concat(extra.filter(Boolean))
    }

    let rows = found.map(publicMission)
    const ids = rows.map((m) => m.id)
    const archived = store.archivedAt(userId, ids)
    if (filter.archived === 'hide') rows = rows.filter((m) => !archived.has(m.id))
    if (filter.archived === 'only') rows = rows.filter((m) => archived.has(m.id))
    const tags = store.tagsForMissions(userId, rows.map((m) => m.id))
    if (filter.q) {
      const needle = filter.q.toLocaleLowerCase()
      rows = rows.filter(
        (m) =>
          hits.has(m.id) ||
          [m.title, m.agent, ...(tags.get(m.id) ?? []).map((t) => t.name)].some(
            (s) => typeof s === 'string' && s.toLocaleLowerCase().includes(needle),
          ),
      )
    }
    // The agent picker offers the agents of what the other filters keep, before its own filter.
    const agents = [...new Set(rows.map((m) => m.agent).filter((a) => typeof a === 'string'))].sort((a, b) => a.localeCompare(b))
    if (filter.agents.length) rows = rows.filter((m) => filter.agents.includes(m.agent))
    rows.sort((a, b) => sortKey(b.started_at) - sortKey(a.started_at))
    return {
      agents,
      missions: rows.map((m) => ({
        ...m,
        archived: archived.has(m.id),
        archived_at: archived.get(m.id) ?? null,
        tags: tags.get(m.id) ?? [],
        // What the conversation says around the words searched, when it matched there.
        ...(hits.get(m.id) ? { match: hits.get(m.id) } : null),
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

  /** One mission's tags and archive state (what the chat buttons show). */
  async function getMissionState(req) {
    const userId = callerId()
    await requireMission(req.params.id)
    const archivedAt = store.archivedAt(userId, [req.params.id]).get(req.params.id) ?? null
    return {
      mission_id: req.params.id,
      archived: archivedAt !== null,
      archived_at: archivedAt,
      tags: store.missionTags(userId, req.params.id),
    }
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

  // ---- feature tag ------------------------------------------------------

  const featureColor = (userId) => store.listRules(userId).find((r) => r.kind === 'feature').color

  /** A signed-in person sets the feature tag: it wins over the agent's. */
  async function setMissionFeature(req) {
    const userId = callerId()
    const label = parseName(bodyOf(req).label, NAME_MAX, 'label')
    await requireMission(req.params.id)
    const out = store.setMissionFeature(userId, req.params.id, label, featureColor(userId), 'user')
    return { mission_id: req.params.id, feature: label, tags: out.tags }
  }

  /**
   * Anonymous route an agent calls from its mission (decision D3): no session
   * reaches a plugin route from a mission token. The proof of ownership is the
   * mission id itself, accepted only while the plugin saw it start and not
   * end. The answer names nothing of the account: no tag list, no owner.
   */
  async function agentFeature(req) {
    const body = bodyOf(req)
    const missionId = body.missionId
    if (!isTimonId(missionId)) throw new InputError('`missionId` must be a mission id')
    const label = parseName(body.label, NAME_MAX, 'label')
    const open = store.openMission(missionId)
    if (!open || now() - open.started_at > FEATURE_WINDOW_MS) throw notFound('mission')
    const rule = store.listRules(open.user_id).find((r) => r.kind === 'feature')
    if (!rule.enabled) throw new InputError('the feature rule is turned off for this account', 409, 'feature_rule_disabled')
    const out = store.setMissionFeature(open.user_id, missionId, label, rule.color, 'agent')
    if (!out.applied) throw new InputError('the user chose this mission\'s feature tag', 409, 'feature_set_by_user')
    return { mission_id: missionId, feature: label }
  }

  // ---- Kanban tasks -----------------------------------------------------

  /** The task as the caller sees it, or undefined (deleted or someone else's). */
  async function visibleTask(taskId) {
    if (!kanban) return undefined
    try {
      const t = await kanban.get(taskId)
      return t && typeof t === 'object' ? t : undefined
    } catch (err) {
      if (err && (err.code === 'not_found' || err.code === 'invalid')) return undefined
      throw err
    }
  }

  async function listTasks(req) {
    const userId = callerId()
    const query = req.query ?? {}
    const filter = {
      tags: parseIdQuery(query.tags),
      match: parseMatchMode(query.match),
      q: parseQueryText(query.q),
    }
    const limit = parseLimit(query.limit)
    let found = []
    let truncated = false
    let source
    if (filter.tags.length) {
      source = 'index'
      let ids = store.taskIdsWithTags(userId, filter.tags, filter.match)
      if (ids.length > FETCH_MAX) {
        truncated = true
        ids = ids.slice(0, FETCH_MAX)
      }
      found = (await Promise.all(ids.map((id) => visibleTask(id)))).filter(Boolean)
    } else {
      source = 'recent'
      const list = kanban ? await kanban.list({ limit }) : []
      found = Array.isArray(list) ? list.filter((t) => t && typeof t === 'object' && t.id !== undefined) : []
      truncated = found.length >= limit
    }
    let rows = found.map(publicTask)
    const tags = store.tagsForTasks(userId, rows.map((t) => t.id))
    if (filter.q) {
      const needle = filter.q.toLocaleLowerCase()
      rows = rows.filter((t) =>
        [t.title, t.agent, ...(tags.get(t.id) ?? []).map((x) => x.name)].some(
          (s) => typeof s === 'string' && s.toLocaleLowerCase().includes(needle),
        ),
      )
    }
    rows.sort((a, b) => sortKey(b.created_at) - sortKey(a.created_at))
    return {
      tasks: rows.map((t) => ({ ...t, tags: tags.get(t.id) ?? [] })),
      filter,
      window: { source, limit: source === 'recent' ? limit : FETCH_MAX, truncated },
    }
  }

  async function setTaskTags(req) {
    const userId = callerId()
    const tagIds = parseIdList(bodyOf(req).tagIds)
    if (!(await visibleTask(req.params.id))) throw notFound('task')
    requireOwnTags(userId, tagIds)
    return { task_id: req.params.id, tags: store.setManualTaskTags(userId, req.params.id, tagIds) }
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

  // Body `{ ids }`: the new order. Unknown ids are ignored, unlisted views follow.
  async function reorderViews(req) {
    const userId = callerId()
    const ids = parseIdList(bodyOf(req).ids, 'ids')
    return { views: store.reorderViews(userId, ids) }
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

  // ---- bulk edits ---------------------------------------------------------

  /**
   * Body of a bulk route: `{ ids, addTagIds?, removeTagIds?, archive? }`, checked
   * whole before anything is read or written. 400 for an empty or oversized
   * list, a tag both added and removed, a tag the account does not own, or a
   * request that changes nothing.
   */
  function parseBulk(req, { archivable }) {
    const userId = callerId()
    const body = bodyOf(req)
    const ids = parseIdList(body.ids, 'ids', BULK_MAX)
    if (ids.length === 0) throw new InputError('`ids` must not be empty')
    const add = body.addTagIds === undefined ? [] : parseIdList(body.addTagIds, 'addTagIds')
    const remove = body.removeTagIds === undefined ? [] : parseIdList(body.removeTagIds, 'removeTagIds')
    const both = add.filter((id) => remove.includes(id))
    if (both.length) throw new InputError(`a tag cannot be both added and removed: ${both.join(', ')}`, 400, 'overlap')
    let archive
    if (body.archive !== undefined) {
      if (!archivable) throw new InputError('tasks cannot be archived')
      archive = parseBoolean(body.archive, 'archive')
    }
    if (!add.length && !remove.length && archive === undefined) {
      throw new InputError('nothing to change: send `addTagIds`, `removeTagIds`' + (archivable ? ' and/or `archive`' : ''))
    }
    requireOwnTags(userId, [...add, ...remove])
    return { userId, ids, add, remove, archive }
  }

  /** Splits ids into the caller's and the others (unknown, deleted or another account's). */
  async function partition(ids, isVisible) {
    const seen = await Promise.all(ids.map((id) => isVisible(id)))
    return {
      mine: ids.filter((_, i) => seen[i]),
      skipped: ids.filter((_, i) => !seen[i]).map((id) => ({ id, reason: 'not_found' })),
    }
  }

  // Body `{ ids, addTagIds?, removeTagIds?, archive? }`: one transaction; ids that are not
  // the caller's are skipped, never an error.
  async function bulkMissions(req) {
    const { userId, ids, add, remove, archive } = parseBulk(req, { archivable: true })
    const { mine, skipped } = await partition(ids, visibleMission)
    const updated = mine.length ? store.bulkMissions(userId, mine, { add, remove, archive }) : []
    return { updated, skipped }
  }

  async function bulkTasks(req) {
    const { userId, ids, add, remove } = parseBulk(req, { archivable: false })
    const { mine, skipped } = await partition(ids, visibleTask)
    const updated = mine.length ? store.bulkTasks(userId, mine, { add, remove }) : []
    return { updated, skipped }
  }

  const table = [
    ['get', '/tags', listTags],
    ['post', '/tags', createTag],
    ['patch', '/tags/:id', updateTag],
    ['delete', '/tags/:id', deleteTag],
    ['post', '/tags/:id/merge', mergeTag],
    ['get', '/export', exportData],
    ['post', '/import', importData],
    ['get', '/missions', listMissions],
    ['get', '/missions/:id', getMissionState],
    ['put', '/missions/:id/tags', setMissionTags],
    ['post', '/missions/:id/archive', archiveMission],
    ['delete', '/missions/:id/archive', unarchiveMission],
    ['post', '/missions/:id/feature', setMissionFeature],
    ['post', '/agent/feature', agentFeature],
    ['get', '/tasks', listTasks],
    ['put', '/tasks/:id/tags', setTaskTags],
    ['post', '/missions/bulk', bulkMissions],
    ['post', '/tasks/bulk', bulkTasks],
    ['get', '/views', listViews],
    ['post', '/views', createView],
    ['put', '/views/order', reorderViews],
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
