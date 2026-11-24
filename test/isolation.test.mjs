// Two accounts on one installation never see nor change each other's data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setup, ALICE, BOB, fixtureMissions } from './helpers.mjs'

test('account B neither sees nor modifies the tags of account A', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  const aliceTag = (await call(ALICE, 'post', '/tags', { name: 'private', color: '#ff00ff' })).body.tag

  assert.deepEqual((await call(BOB, 'get', '/tags')).body.tags, [])
  assert.equal((await call(BOB, 'patch', `/tags/${aliceTag.id}`, { name: 'stolen' })).status, 404)
  assert.equal((await call(BOB, 'delete', `/tags/${aliceTag.id}`)).status, 404)
  // B cannot put A's tag on his own mission either.
  const put = await call(BOB, 'put', '/missions/m-b1/tags', { tagIds: [aliceTag.id] })
  assert.equal(put.status, 400)
  assert.equal(put.body.error, 'unknown_tag')

  // A's tag is untouched.
  const mine = (await call(ALICE, 'get', '/tags')).body.tags
  assert.deepEqual(mine.map((t) => [t.name, t.color]), [['private', '#ff00ff']])

  // The same name is free for B: names are unique per account only.
  assert.equal((await call(BOB, 'post', '/tags', { name: 'private', color: '#000000' })).status, 201)
})

test('account B cannot tag, archive or read the tags of a mission of account A', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  const bobTag = (await call(BOB, 'post', '/tags', { name: 'b', color: '#000000' })).body.tag.id
  assert.equal((await call(BOB, 'put', '/missions/m-a1/tags', { tagIds: [bobTag] })).status, 404)
  assert.equal((await call(BOB, 'post', '/missions/m-a1/archive')).status, 404)

  const aliceTag = (await call(ALICE, 'post', '/tags', { name: 'a', color: '#000000' })).body.tag.id
  await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [aliceTag] })
  await call(ALICE, 'post', '/missions/m-a1/archive')
  // B filtering on A's tag id gets nothing.
  assert.deepEqual((await call(BOB, 'get', `/missions?tags=${aliceTag}`)).body.missions, [])
  assert.deepEqual((await call(BOB, 'get', '/missions?archived=only')).body.missions, [])
})

test('views and rules are per account', async () => {
  const { call } = setup()
  const view = (await call(ALICE, 'post', '/views', { name: 'Mine' })).body.view
  await call(ALICE, 'patch', '/rules/project', { color: '#111111' })

  assert.deepEqual((await call(BOB, 'get', '/views')).body.views, [])
  assert.equal((await call(BOB, 'patch', `/views/${view.id}`, { name: 'x' })).status, 404)
  assert.equal((await call(BOB, 'delete', `/views/${view.id}`)).status, 404)
  assert.equal((await call(BOB, 'get', `/missions?view=${view.id}`)).status, 404)
  assert.equal((await call(BOB, 'get', '/rules')).body.rules.find((r) => r.kind === 'project').custom, false)
  assert.equal((await call(ALICE, 'get', '/views')).body.views.length, 1)
})

test('a request without a signed-in account is refused on every route but the declared public ones', async () => {
  const { call, router } = setup({ missions: fixtureMissions() })
  // The manifest's public paths are the only exception (the agent feature route, decision D3).
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const publicPaths = new Set(pkg.timon.routes.publicPaths.map((p) => `${p.method.toLowerCase()} ${p.path}`))
  assert.deepEqual([...publicPaths], ['post /agent/feature'])
  for (const r of router.routes) {
    if (publicPaths.has(`${r.method} ${r.path}`)) continue
    const url = r.path.replace(':id', 'm-a1').replace(':kind', 'agent')
    const res = await call(undefined, r.method, url, {})
    assert.equal(res.status, 401, `${r.method} ${r.path}`)
    assert.equal(res.body.error, 'unauthenticated')
  }
})
