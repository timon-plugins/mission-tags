// The host entry wires the routes onto ctx.router() and reads ctx.user() per request.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apply } from '../lib/index.js'
import { createSql, createRouter, createMissions, ALICE, BOB, fixtureMissions } from './helpers.mjs'

test('apply(ctx) mounts every documented phase-1 route on the plugin router', async () => {
  const router = createRouter()
  let current
  const ctx = {
    id: 'mission-tags',
    sql: createSql(),
    user: () => current,
    router: () => router,
    log: { error() {} },
  }
  ctx.missions = createMissions(fixtureMissions(), ctx.user)
  apply(ctx)

  assert.deepEqual(router.routes.map((r) => `${r.method.toUpperCase()} ${r.path}`).sort(), [
    'DELETE /missions/:id/archive',
    'DELETE /tags/:id',
    'DELETE /views/:id',
    'GET /missions',
    'GET /rules',
    'GET /tags',
    'GET /views',
    'PATCH /rules/:kind',
    'PATCH /tags/:id',
    'PATCH /views/:id',
    'POST /missions/:id/archive',
    'POST /tags',
    'POST /views',
    'PUT /missions/:id/tags',
  ])

  current = ALICE
  await router.dispatch('post', '/tags', { name: 'a', color: '#000000' })
  current = BOB
  assert.deepEqual((await router.dispatch('get', '/tags')).body.tags, [])
  current = ALICE
  assert.equal((await router.dispatch('get', '/tags')).body.tags.length, 1)
})

test('manifest: API 15, own database, no transcript permission, nothing outside the allow-list', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.timon.id, 'mission-tags')
  assert.equal(pkg.timon.apiVersion, 15)
  assert.equal(pkg.timon.migrations, 'migrations')
  assert.ok(pkg.timon.permissions.includes('storage:sql'))
  assert.equal(pkg.timon.permissions.includes('missions:transcript'), false)
  assert.deepEqual(pkg.files.sort(), ['README.md', 'lib/', 'migrations/'])
})
