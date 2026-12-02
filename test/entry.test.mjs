// The host entry wires the routes onto ctx.router(), the auto-tagger onto ctx.events,
// installs the feature skill, and reads ctx.user() per request.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apply } from '../lib/index.js'
import { FEATURE_SKILL, FEATURE_SKILL_ID } from '../lib/skill.js'
import { createSql, createRouter, createMissions, createKanban, createEvents, ALICE, BOB, fixtureMissions } from './helpers.mjs'

function fakeCtx({ skills } = {}) {
  const router = createRouter()
  let current
  const errors = []
  const written = []
  const ctx = {
    id: 'mission-tags',
    sql: createSql(),
    user: () => current,
    router: () => router,
    log: { error: (...a) => errors.push(a) },
    skills: skills ?? { put: async (id, content) => written.push({ id, content }) },
  }
  ctx.missions = createMissions(fixtureMissions(), ctx.user)
  ctx.kanban = createKanban([], ctx.user)
  ctx.events = createEvents((who) => (current = who))
  return { ctx, router, errors, written, as: (who) => (current = who) }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

test('apply(ctx) mounts every documented route on the plugin router', async () => {
  const { ctx, router, as } = fakeCtx()
  apply(ctx)

  assert.deepEqual(router.routes.map((r) => `${r.method.toUpperCase()} ${r.path}`).sort(), [
    'DELETE /missions/:id/archive',
    'DELETE /tags/:id',
    'DELETE /views/:id',
    'GET /export',
    'GET /missions',
    'GET /missions/:id',
    'GET /rules',
    'GET /tags',
    'GET /tasks',
    'GET /views',
    'PATCH /rules/:kind',
    'PATCH /tags/:id',
    'PATCH /views/:id',
    'POST /agent/feature',
    'POST /import',
    'POST /missions/:id/archive',
    'POST /missions/:id/feature',
    'POST /missions/bulk',
    'POST /tags',
    'POST /tags/:id/merge',
    'POST /tasks/bulk',
    'POST /views',
    'PUT /missions/:id/tags',
    'PUT /tasks/:id/tags',
    'PUT /views/order',
  ])

  as(ALICE)
  await router.dispatch('post', '/tags', { name: 'a', color: '#000000' })
  as(BOB)
  assert.deepEqual((await router.dispatch('get', '/tags')).body.tags, [])
  as(ALICE)
  assert.equal((await router.dispatch('get', '/tags')).body.tags.length, 1)
})

test('apply(ctx) listens to the mission and task events and tags in the owner identity', async () => {
  const { ctx, errors } = fakeCtx()
  apply(ctx)
  assert.deepEqual([...ctx.events.handlers.keys()].sort(), [
    'mission_complete',
    'mission_started',
    'mission_title_changed',
    'task_created',
    'task_updated',
  ])
  await ctx.events.emit(ALICE, 'mission_started', { kind: 'mission_started', missionId: 'm-a1', agent: 'acme.coder', at: 1, origin: { kind: 'user', id: ALICE.id } })
  // m-a1 already has a [ACME-BACKEND] title in the fixtures: read at start.
  const tags = ctx.sql.db.prepare('SELECT t.name FROM mission_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.user_id = ? ORDER BY t.name').all(ALICE.id)
  assert.deepEqual(tags.map((t) => t.name), ['ACME-BACKEND', 'Coder'])
  assert.deepEqual(errors, [])
})

test('apply(ctx) installs the feature skill, without pre-authorised tools', async () => {
  const { ctx, written } = fakeCtx()
  apply(ctx)
  await tick()
  assert.equal(written.length, 1)
  assert.equal(written[0].id, FEATURE_SKILL_ID)
  assert.equal(written[0].content, FEATURE_SKILL)
  assert.doesNotMatch(FEATURE_SKILL, /allowed[-_]tools/i)
  assert.match(FEATURE_SKILL, /\/api\/plugins\/mission-tags\/agent\/feature/)
  assert.match(FEATURE_SKILL, /\$TIMON_MISSION_ID/)
})

test('a skill that cannot be written is logged; the plugin still loads', async () => {
  const { ctx, router, errors } = fakeCtx({
    skills: {
      put: async () => {
        throw Object.assign(new Error('skill not found: mission-tags-feature'), { code: 'not_found' })
      },
    },
  })
  apply(ctx)
  await tick()
  assert.equal(errors.length, 1)
  assert.ok(router.routes.length > 0)
})

test('manifest: API 15, own database, the phase-2 permissions, the agent route public, nothing else', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.timon.id, 'mission-tags')
  assert.equal(pkg.timon.apiVersion, 15)
  assert.equal(pkg.timon.migrations, 'migrations')
  assert.deepEqual([...pkg.timon.permissions].sort(), [
    'events:subscribe',
    'http:public',
    'kanban:read',
    'missions:read',
    'missions:transcript',
    'skills:write',
    'storage:sql',
  ])
  // missions:transcript only feeds the search inside conversations (asked 2026-12-02).
  assert.deepEqual(pkg.timon.routes.publicPaths, [{ method: 'POST', path: '/agent/feature' }])
  assert.deepEqual(pkg.files.sort(), ['LICENSE', 'README.md', 'lib/', 'migrations/'])
})
