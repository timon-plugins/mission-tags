// Test doubles for the Timon PluginContext pieces the plugin uses.
// Not shipped (outside the package `files` allow-list).

import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from '../lib/store.js'
import { createHandlers } from '../lib/routes.js'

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
export function setup({ missions: missionRows = [], now } = {}) {
  const sql = createSql()
  let current
  const user = () => current
  const missions = createMissions(missionRows, user)
  let id = 0
  const store = createStore(sql, { now: now ?? (() => 1_700_000_000_000 + id), newId: () => `id-${++id}` })
  const errors = []
  const router = createRouter()
  createHandlers({ store, user, missions, log: { error: (...a) => errors.push(a) } }).mount(router)
  async function call(who, method, url, body) {
    current = who
    try {
      return await router.dispatch(method, url, body)
    } finally {
      current = undefined
    }
  }
  return { sql, store, missions, router, call, errors }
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
