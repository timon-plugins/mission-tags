import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB, fixtureMissions } from './helpers.mjs'

test('creates, lists in order, edits and deletes a view', async () => {
  const { call } = setup()
  const a = await call(ALICE, 'post', '/views', { name: 'Backend', filter: { tags: ['t1'], q: 'api', extra: 'dropped' } })
  assert.equal(a.status, 201)
  assert.deepEqual(a.body.view.filter, { tags: ['t1'], match: 'all', q: 'api', archived: 'hide', agents: [] })
  assert.equal(a.body.view.position, 0)
  const b = await call(ALICE, 'post', '/views', { name: 'Archives', filter: { archived: 'only' } })
  assert.equal(b.body.view.position, 1)

  assert.deepEqual((await call(ALICE, 'get', '/views')).body.views.map((v) => v.name), ['Backend', 'Archives'])

  const moved = await call(ALICE, 'patch', `/views/${b.body.view.id}`, { position: 0, name: 'Archived' })
  assert.equal(moved.status, 200)
  await call(ALICE, 'patch', `/views/${a.body.view.id}`, { position: 1 })
  assert.deepEqual((await call(ALICE, 'get', '/views')).body.views.map((v) => v.name), ['Archived', 'Backend'])

  const refiltered = await call(ALICE, 'patch', `/views/${a.body.view.id}`, { filter: { match: 'any' } })
  assert.deepEqual(refiltered.body.view.filter, { tags: [], match: 'any', q: '', archived: 'hide', agents: [] })

  assert.equal((await call(ALICE, 'delete', `/views/${a.body.view.id}`)).status, 204)
  assert.equal((await call(ALICE, 'delete', `/views/${a.body.view.id}`)).status, 404)
  assert.equal((await call(ALICE, 'get', '/views')).body.views.length, 1)
})

test('refuses invalid views', async () => {
  const { call } = setup()
  assert.equal((await call(ALICE, 'post', '/views', { name: '' })).status, 400)
  assert.equal((await call(ALICE, 'post', '/views', { name: 'v', filter: [] })).status, 400)
  assert.equal((await call(ALICE, 'post', '/views', { name: 'v', filter: { archived: 'nope' } })).status, 400)
  assert.equal((await call(ALICE, 'post', '/views', { name: 'v', position: -1 })).status, 400)
  await call(ALICE, 'post', '/views', { name: 'Mine' })
  assert.equal((await call(ALICE, 'post', '/views', { name: 'MINE' })).status, 409)
  assert.equal((await call(ALICE, 'patch', '/views/nope', { name: 'x' })).status, 404)
})

test('a view applies its saved filter to /missions, explicit params win', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  const t = (await call(ALICE, 'post', '/tags', { name: 'x', color: '#000000' })).body.tag.id
  await call(ALICE, 'put', '/missions/m-a2/tags', { tagIds: [t] })
  const v = (await call(ALICE, 'post', '/views', { name: 'X', filter: { tags: [t] } })).body.view
  assert.deepEqual((await call(ALICE, 'get', `/missions?view=${v.id}`)).body.missions.map((m) => m.id), ['m-a2'])
  // Explicitly clearing the tags of the view.
  assert.equal((await call(ALICE, 'get', `/missions?view=${v.id}&tags=`)).body.missions.length, 3)
  assert.equal((await call(ALICE, 'get', '/missions?view=nope')).status, 404)
})

test('rules: neutral defaults, then the account\'s own colour and switch', async () => {
  const { call } = setup()
  const defaults = await call(ALICE, 'get', '/rules')
  assert.deepEqual(defaults.body.rules.map((r) => [r.kind, r.enabled, r.custom]), [
    ['project', true, false],
    ['agent', true, false],
    ['feature', true, false],
  ])
  for (const r of defaults.body.rules) assert.match(r.color, /^#[0-9a-f]{6}$/)

  const patched = await call(ALICE, 'patch', '/rules/agent', { color: '#ABCDEF', enabled: false })
  assert.equal(patched.status, 200)
  assert.deepEqual(patched.body.rule, { kind: 'agent', color: '#abcdef', enabled: false, custom: true })
  const onlyColour = await call(ALICE, 'patch', '/rules/agent', { color: '#000000' })
  assert.equal(onlyColour.body.rule.enabled, false)

  assert.equal((await call(ALICE, 'patch', '/rules/secret', { color: '#000000' })).status, 404)
  assert.equal((await call(ALICE, 'patch', '/rules/agent', { enabled: 'yes' })).status, 400)
  assert.equal((await call(ALICE, 'patch', '/rules/agent', { color: 'blue' })).status, 400)
  assert.equal((await call(ALICE, 'patch', '/rules/agent', {})).status, 400)
})

test('PUT /views/order reorders, ignores unknown ids, keeps unlisted views after, per account', async () => {
  const { call } = setup()
  const ids = []
  for (const n of ['A', 'B', 'C']) ids.push((await call(ALICE, 'post', '/views', { name: n })).body.view.id)
  const r = await call(ALICE, 'put', '/views/order', { ids: [ids[2], 'nope', ids[2], ids[0]] })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body.views.map((v) => v.name), ['C', 'A', 'B'])
  assert.deepEqual((await call(ALICE, 'get', '/views')).body.views.map((v) => v.position), [0, 1, 2])
  assert.equal((await call(ALICE, 'put', '/views/order', { ids: 'x' })).status, 400)
  // Another account cannot reorder (or even see) these views.
  const b = await call(BOB, 'put', '/views/order', { ids: [ids[1]] })
  assert.deepEqual(b.body.views, [])
  assert.deepEqual((await call(ALICE, 'get', '/views')).body.views.map((v) => v.name), ['C', 'A', 'B'])
})
