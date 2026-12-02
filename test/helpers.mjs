// Test doubles for the Timon PluginContext pieces the plugin uses.
// Not shipped (outside the package `files` allow-list).

import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from '../lib/store.js'
import { createHandlers } from '../lib/routes.js'
import { createAutoTagger } from '../lib/auto.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * `ctx.sql` stand-in: an in-memory SQLite with every migration applied, in
 * order, the way Timon applies them at start-up (one transaction each).
 */
export function createSql() {
  const db = new DatabaseSync(':memory:')
  const dir = join(root, 'migrations')
  const files = readdirSync(dir).filter((f) => /^\d{3}-[a-z0-9-]+\.sql$/.test(f)).sort()
  files.forEach((f, i) => {
    if (Number(f.slice(0, 3)) !== i + 1) throw new Error(`migration numbering gap at ${f}`)
    db.exec('BEGIN')
    db.exec(readFileSync(join(dir, f), 'utf8'))
    db.exec('COMMIT')
  })
  let depth = 0
  return {
    db,
    prepare: (sql) => db.prepare(sql),
    transaction(fn) {
      if (depth > 0) return fn()
      depth++
      db.exec('BEGIN')
      try {
        const out = fn()
        db.exec('COMMIT')
        return out
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      } finally {
        depth--
      }
    },
  }
}

/**
 * `ctx.missions` stand-in, bounded by the caller like Timon's: `get` answers
 * undefined for a mission of another account, `list` returns only the
 * caller's, most recent first.
 */
export function createMissions(all, currentUser) {
  const mine = () => all.filter((m) => m.owner === currentUser()?.id)
  return {
    calls: { get: 0, list: [] },
    async get(id) {
      this.calls.get++
      return mine().find((m) => m.id === id)
    },
    async list(opts = {}) {
      this.calls.list.push(opts)
      return [...mine()].sort((a, b) => b.started_at - a.started_at).slice(0, opts.limit ?? 50)
    },
    /** Full-text search over a fixture's `transcript` (what Timon indexes), the caller's only. */
    async search(q, opts = {}) {
      if (this.searchError) throw this.searchError
      const needle = String(q).trim().toLocaleLowerCase()
      const hits = mine()
        .filter((m) => typeof m.transcript === 'string' && m.transcript.toLocaleLowerCase().includes(needle))
        .slice(0, opts.limit ?? 30)
        .map((m) => ({ mission_id: m.id, role: 'user', snippet: `…«${needle}»…` }))
      return { q, count: hits.length, hits }
    },
  }
}

/** `ctx.kanban` stand-in, bounded by the caller like `createMissions`. */
export function createKanban(all, currentUser) {
  const mine = () => all.filter((t) => t.owner_user_id === currentUser()?.id)
  return {
    get(id) {
      return mine().find((t) => t.id === id)
    },
    list(opts = {}) {
      return mine().slice(0, opts.limit ?? 500)
    },
  }
}

/**
 * `ctx.events` stand-in. `emit(who, kind, ev)` runs the handlers one at a
 * time inside `who`'s identity (undefined = outside any identity, like the
 * `mission_complete` signal), the way the daemon's hubs deliver them.
 */
export function createEvents(setCurrent) {
  const handlers = new Map()
  return {
    handlers,
    on(kind, handler) {
      if (!handlers.has(kind)) handlers.set(kind, [])
      handlers.get(kind).push(handler)
      return () => handlers.set(kind, handlers.get(kind).filter((h) => h !== handler))
    },
    async emit(who, kind, ev) {
      for (const handler of handlers.get(kind) ?? []) {
        setCurrent(who)
        try {
          await handler(ev)
        } finally {
          setCurrent(undefined)
        }
      }
    },
  }
}

/** Minimal Express-like router: records handlers, dispatches with path params. */
export function createRouter() {
  const routes = []
  const router = {}
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    router[method] = (path, handler) => routes.push({ method, path, handler })
  }
  router.routes = routes
  router.dispatch = async (method, url, body) => {
    const [path, qs = ''] = url.split('?')
    for (const r of routes) {
      if (r.method !== method) continue
      const names = []
      const re = new RegExp('^' + r.path.replace(/:([a-z]+)/g, (_, n) => (names.push(n), '([^/]+)')) + '$')
      const m = re.exec(path)
      if (!m) continue
      const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])]))
      const query = Object.fromEntries(new URLSearchParams(qs))
      const res = {
        statusCode: 200,
        body: undefined,
        status(code) {
          this.statusCode = code
          return this
        },
        json(payload) {
          this.body = JSON.parse(JSON.stringify(payload))
          return this
        },
        end() {
          return this
        },
      }
      await r.handler({ params, query, body }, res)
      return { status: res.statusCode, body: res.body }
    }
    return { status: 404, body: { error: 'no_route' } }
  }
  return router
}

export const ALICE = { id: 'user-alice', email: 'alice@example.test', name: 'Alice' }
export const BOB = { id: 'user-bob', email: 'bob@example.test', name: 'Bob' }

/**
 * A plugin instance over one database, and a `call(user, method, url, body)`
 * that sets the caller for the duration of the request.
 */
export const PLUGIN_ID = 'mission-tags'

export function setup({ missions: missionRows = [], tasks: taskRows = [], now } = {}) {
  const sql = createSql()
  let current
  const user = () => current
  const missions = createMissions(missionRows, user)
  const kanban = createKanban(taskRows, user)
  let id = 0
  const clock = { at: null }
  const time = now ?? (() => clock.at ?? 1_700_000_000_000 + id)
  const store = createStore(sql, { now: time, newId: () => `id-${++id}` })
  const errors = []
  const log = { error: (...a) => errors.push(a) }
  const router = createRouter()
  createHandlers({ store, user, missions, kanban, log, now: time }).mount(router)
  const events = createEvents((who) => (current = who))
  createAutoTagger({ store, user, missions, pluginId: PLUGIN_ID, log }).register(events)
  async function call(who, method, url, body) {
    current = who
    try {
      return await router.dispatch(method, url, body)
    } finally {
      current = undefined
    }
  }
  /** Names of a mission's tags with their source, sorted: `['Coder:rule', …]`. */
  const missionTagNames = (who, missionId) =>
    store.missionTags(who.id, missionId).map((t) => `${t.name}:${t.source}`).sort()
  const taskTagNames = (who, taskId) => store.taskTags(who.id, taskId).map((t) => `${t.name}:${t.source}`).sort()
  return { sql, store, missions, kanban, router, call, errors, events, emit: events.emit, clock, missionTagNames, taskTagNames }
}

/** Fixture missions with fictitious agents (never real names). */
export function fixtureMissions() {
  return [
    { id: 'm-a1', owner: ALICE.id, title: '[ACME-BACKEND] Add an endpoint', agent_name: 'acme.coder', status: 'completed', started_at: 1000, mission: 'SECRET PROMPT', summary: 'SECRET SUMMARY' },
    { id: 'm-a2', owner: ALICE.id, title: '[ACME-WEB] Booking form check', agent_name: 'acme.reviewer', status: 'running', started_at: 2000 },
    { id: 'm-a3', owner: ALICE.id, title: 'Untitled chat', agent_name: 'acme.assistant', status: 'completed', started_at: 3000 },
    { id: 'm-b1', owner: BOB.id, title: '[OTHER] Bob work', agent_name: 'other.coder', status: 'completed', started_at: 1500 },
  ]
}
