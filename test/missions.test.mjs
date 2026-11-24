import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB, fixtureMissions } from './helpers.mjs'

async function tag(call, who, name, color = '#3b82f6') {
  return (await call(who, 'post', '/tags', { name, color })).body.tag.id
}

test('lists the caller\'s recent missions, newest first, without prompt or summary', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  const res = await call(ALICE, 'get', '/missions')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.missions.map((m) => m.id), ['m-a3', 'm-a2', 'm-a1'])
  const m1 = res.body.missions.find((m) => m.id === 'm-a1')
  assert.equal(m1.agent, 'acme.coder')
  assert.equal(m1.title, '[ACME-BACKEND] Add an endpoint')
  assert.equal(JSON.stringify(res.body).includes('SECRET'), false)
  assert.equal(res.body.window.source, 'recent')
})

test('PUT replaces the whole tag set, rule tags included (D8)', async () => {
  const { call, sql } = setup({ missions: fixtureMissions() })
  const a = await tag(call, ALICE, 'alpha')
  const b = await tag(call, ALICE, 'beta')
  const r = await tag(call, ALICE, 'ACME-BACKEND')
  sql.prepare("INSERT INTO mission_tags VALUES (?, 'm-a1', ?, 'rule', 1)").run(ALICE.id, r)
  let res = await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [a, b, r] })
  assert.equal(res.status, 200)
  // A rule tag listed by the user becomes the user's choice.
  assert.deepEqual(res.body.tags.map((t) => [t.name, t.source]).sort(), [['ACME-BACKEND', 'user'], ['alpha', 'user'], ['beta', 'user']])
  res = await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [b] })
  assert.deepEqual(res.body.tags.map((t) => [t.name, t.source]), [['beta', 'user']])
  res = await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [] })
  assert.deepEqual(res.body.tags, [])
})

test('PUT validates its body', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  assert.equal((await call(ALICE, 'put', '/missions/m-a1/tags', {})).status, 400)
  assert.equal((await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: 'x' })).status, 400)
  const unknown = await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: ['nope'] })
  assert.equal(unknown.status, 400)
  assert.equal(unknown.body.error, 'unknown_tag')
})

test('an invisible or unknown mission answers 404 on every write', async () => {
  const { call, store } = setup({ missions: fixtureMissions() })
  const a = await tag(call, ALICE, 'alpha')
  for (const id of ['m-b1', 'does-not-exist']) {
    assert.equal((await call(ALICE, 'put', `/missions/${id}/tags`, { tagIds: [a] })).status, 404, id)
    assert.equal((await call(ALICE, 'post', `/missions/${id}/archive`)).status, 404, id)
    assert.equal((await call(ALICE, 'delete', `/missions/${id}/archive`)).status, 404, id)
  }
  // Nothing was written for the mission of the other account.
  assert.deepEqual(store.missionTags(ALICE.id, 'm-b1'), [])
  assert.deepEqual(store.archivedMissionIds(ALICE.id), [])
})

test('archives hide a mission by default, show it on demand, and are reversible', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  const arch = await call(ALICE, 'post', '/missions/m-a2/archive')
  assert.equal(arch.status, 200)
  assert.equal(arch.body.archived, true)
  // Idempotent: the first archive date is kept.
  const again = await call(ALICE, 'post', '/missions/m-a2/archive')
  assert.equal(again.body.archived_at, arch.body.archived_at)

  assert.deepEqual((await call(ALICE, 'get', '/missions')).body.missions.map((m) => m.id), ['m-a3', 'm-a1'])
  const shown = await call(ALICE, 'get', '/missions?archived=show')
  assert.deepEqual(shown.body.missions.map((m) => [m.id, m.archived]), [['m-a3', false], ['m-a2', true], ['m-a1', false]])
  const only = await call(ALICE, 'get', '/missions?archived=only')
  assert.deepEqual(only.body.missions.map((m) => m.id), ['m-a2'])
  assert.equal(only.body.window.source, 'index')
  assert.equal((await call(ALICE, 'get', '/missions?archived=maybe')).status, 400)

  const un = await call(ALICE, 'delete', '/missions/m-a2/archive')
  assert.equal(un.body.archived, false)
  assert.deepEqual((await call(ALICE, 'get', '/missions')).body.missions.map((m) => m.id), ['m-a3', 'm-a2', 'm-a1'])
})

test('filters by tags (all / any) and by text', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  const x = await tag(call, ALICE, 'x-tag')
  const y = await tag(call, ALICE, 'y-tag')
  await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [x, y] })
  await call(ALICE, 'put', '/missions/m-a2/tags', { tagIds: [x] })

  const all = await call(ALICE, 'get', `/missions?tags=${x},${y}`)
  assert.deepEqual(all.body.missions.map((m) => m.id), ['m-a1'])
  const any = await call(ALICE, 'get', `/missions?tags=${x},${y}&match=any`)
  assert.deepEqual(any.body.missions.map((m) => m.id), ['m-a2', 'm-a1'])
  assert.equal((await call(ALICE, 'get', `/missions?tags=${x}&match=some`)).status, 400)

  // Tag filter + archives hidden: the short, exact list of the success criteria.
  await call(ALICE, 'post', '/missions/m-a2/archive')
  assert.deepEqual((await call(ALICE, 'get', `/missions?tags=${x}`)).body.missions.map((m) => m.id), ['m-a1'])

  const byTitle = await call(ALICE, 'get', '/missions?q=booking&archived=show')
  assert.deepEqual(byTitle.body.missions.map((m) => m.id), ['m-a2'])
  const byAgent = await call(ALICE, 'get', '/missions?q=ASSISTANT')
  assert.deepEqual(byAgent.body.missions.map((m) => m.id), ['m-a3'])
  const byTagName = await call(ALICE, 'get', '/missions?q=y-tag')
  assert.deepEqual(byTagName.body.missions.map((m) => m.id), ['m-a1'])
})

test('a tag filter reaches missions older than the recent window', async () => {
  // 300 missions: the oldest is outside the default window of 200.
  const rows = Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, owner: ALICE.id, title: `t${i}`, agent_name: 'acme.coder', started_at: i }))
  const { call, missions } = setup({ missions: rows })
  const old = await tag(call, ALICE, 'old')
  await call(ALICE, 'put', '/missions/m0/tags', { tagIds: [old] })

  const recent = await call(ALICE, 'get', '/missions')
  assert.equal(recent.body.missions.length, 200)
  assert.equal(recent.body.window.truncated, true)
  assert.equal(recent.body.missions.some((m) => m.id === 'm0'), false)

  const filtered = await call(ALICE, 'get', `/missions?tags=${old}`)
  assert.deepEqual(filtered.body.missions.map((m) => m.id), ['m0'])
  assert.equal(filtered.body.window.truncated, false)

  assert.equal((await call(ALICE, 'get', '/missions?limit=5')).body.missions.length, 5)
  await call(ALICE, 'get', '/missions?limit=999999')
  assert.equal(missions.calls.list.at(-1).limit, 1000)
  assert.equal((await call(ALICE, 'get', '/missions?limit=0')).status, 400)
})

test('a mission deleted since it was tagged is skipped, not an error', async () => {
  const rows = fixtureMissions()
  const { call } = setup({ missions: rows })
  const x = await tag(call, ALICE, 'x')
  await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [x] })
  rows.splice(rows.findIndex((m) => m.id === 'm-a1'), 1)
  const res = await call(ALICE, 'get', `/missions?tags=${x}`)
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.missions, [])
})

test('a failure of the Timon API is a logged 500 without detail', async () => {
  const { call, missions, errors } = setup({ missions: fixtureMissions() })
  missions.list = async () => {
    throw new Error('db exploded at /some/path')
  }
  const res = await call(ALICE, 'get', '/missions')
  assert.equal(res.status, 500)
  assert.deepEqual(res.body, { error: 'internal_error' })
  assert.equal(errors.length, 1)
})

test('BOB sees only his own missions', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  assert.deepEqual((await call(BOB, 'get', '/missions')).body.missions.map((m) => m.id), ['m-b1'])
})

test('GET /missions/:id gives the tags and archive state of one mission, 404 for another account', async () => {
  const { call } = setup({ missions: fixtureMissions() })
  const a = await tag(call, ALICE, 'alpha')
  await call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [a] })
  let res = await call(ALICE, 'get', '/missions/m-a1')
  assert.equal(res.status, 200)
  assert.deepEqual([res.body.archived, res.body.tags.map((t) => t.name)], [false, ['alpha']])
  await call(ALICE, 'post', '/missions/m-a1/archive')
  res = await call(ALICE, 'get', '/missions/m-a1')
  assert.equal(res.body.archived, true)
  assert.equal((await call(BOB, 'get', '/missions/m-a1')).status, 404)
  assert.equal((await call(undefined, 'get', '/missions/m-a1')).status, 401)
})
