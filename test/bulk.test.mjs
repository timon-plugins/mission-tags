// Bulk actions of the widget (2026-11-27): POST /missions/bulk and POST /tasks/bulk.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, fixtureMissions, ALICE, BOB } from './helpers.mjs'

function world() {
  const tasks = [
    { id: 't-a1', owner_user_id: ALICE.id, title: '[ACME-WEB] Form', agent_name: 'acme.coder', status: 'PENDING', mission_id: null },
    { id: 't-a2', owner_user_id: ALICE.id, title: 'Chore', agent_name: 'acme.coder', status: 'PENDING', mission_id: null },
    { id: 't-b1', owner_user_id: BOB.id, title: 'Bob task', agent_name: 'other.coder', status: 'PENDING', mission_id: null },
  ]
  return setup({ missions: fixtureMissions(), tasks })
}

async function tag(w, who, name) {
  const res = await w.call(who, 'post', '/tags', { name, color: '#3b82f6' })
  assert.equal(res.status, 201)
  return res.body.tag.id
}

const names = (tags) => tags.map((t) => `${t.name}:${t.source}`).sort()

test('missions/bulk adds and removes tags on every mission, as the user', async () => {
  const w = world()
  const urgent = await tag(w, ALICE, 'Urgent')
  const old = await tag(w, ALICE, 'Old')
  await w.call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [old] })
  const res = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1', 'm-a2'], addTagIds: [urgent], removeTagIds: [old] })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.skipped, [])
  assert.deepEqual(res.body.updated.map((u) => u.id), ['m-a1', 'm-a2'])
  for (const u of res.body.updated) {
    assert.deepEqual(names(u.tags), ['Urgent:user'])
    assert.equal(u.archived, false)
  }
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), ['Urgent:user'])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a3'), [])
})

test('missions/bulk archives and unarchives', async () => {
  const w = world()
  let res = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1', 'm-a3'], archive: true })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.updated.map((u) => [u.id, u.archived]), [['m-a1', true], ['m-a3', true]])
  const list = await w.call(ALICE, 'get', '/missions?archived=only')
  assert.deepEqual(list.body.missions.map((m) => m.id).sort(), ['m-a1', 'm-a3'])
  res = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1'], archive: false })
  assert.equal(res.body.updated[0].archived, false)
  assert.deepEqual((await w.call(ALICE, 'get', '/missions?archived=only')).body.missions.map((m) => m.id), ['m-a3'])
})

test('unknown ids and another account\'s ids are skipped, the rest is done', async () => {
  const w = world()
  const urgent = await tag(w, ALICE, 'Urgent')
  const res = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1', 'm-b1', 'nope'], addTagIds: [urgent], archive: true })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.updated.map((u) => u.id), ['m-a1'])
  assert.deepEqual(res.body.skipped, [
    { id: 'm-b1', reason: 'not_found' },
    { id: 'nope', reason: 'not_found' },
  ])
  // Nothing was written for Bob's mission, in either account.
  assert.deepEqual(w.missionTagNames(BOB, 'm-b1'), [])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-b1'), [])
  assert.equal(w.store.archivedAt(ALICE.id, ['m-b1']).size, 0)
  assert.equal(w.store.archivedAt(BOB.id, ['m-b1']).size, 0)
  // All skipped: still 200, nothing updated.
  const none = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-b1'], archive: true })
  assert.equal(none.status, 200)
  assert.deepEqual(none.body.updated, [])
})

test('a tag of another account is refused with 400, nothing written', async () => {
  const w = world()
  const bobs = await tag(w, BOB, 'Bob only')
  const mine = await tag(w, ALICE, 'Mine')
  const res = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1'], addTagIds: [mine, bobs] })
  assert.equal(res.status, 400)
  assert.equal(res.body.error, 'unknown_tag')
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), [])
  const rm = await w.call(ALICE, 'post', '/tasks/bulk', { ids: ['t-a1'], removeTagIds: [bobs] })
  assert.equal(rm.status, 400)
})

test('removing an automatic tag in bulk excludes it for good (D8)', async () => {
  const w = world()
  const titled = (missionId, title) => ({ kind: 'mission_title_changed', missionId, agent: 'acme.coder', title, source: 'generated', origin: { kind: 'system', id: null } })
  await w.emit(ALICE, 'mission_title_changed', titled('m-a1', '[ACME-BACKEND] Add an endpoint'))
  await w.emit(ALICE, 'mission_title_changed', titled('m-a2', '[ACME-BACKEND] Other'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), ['ACME-BACKEND:rule', 'Coder:rule'])
  const project = w.store.listTags(ALICE.id).find((t) => t.name === 'ACME-BACKEND').id
  const res = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1', 'm-a2'], removeTagIds: [project] })
  assert.equal(res.status, 200)
  await w.emit(ALICE, 'mission_title_changed', titled('m-a1', '[ACME-BACKEND] Add an endpoint, renamed'))
  await w.emit(ALICE, 'mission_title_changed', titled('m-a2', '[ACME-BACKEND] Other'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), ['Coder:rule'])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a2'), ['Coder:rule'])
  // Adding it back in bulk lifts the exclusion and makes it the user's.
  await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1'], addTagIds: [project] })
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), ['ACME-BACKEND:user', 'Coder:rule'])
  await w.call(ALICE, 'put', '/missions/m-a1/tags', { tagIds: [] })
  await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1'], addTagIds: [project] })
  await w.emit(ALICE, 'mission_title_changed', titled('m-a1', 'No prefix any more'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), ['ACME-BACKEND:user'])
})

test('adding a tag a rule already put promotes it to the user; removing a user tag leaves no exclusion', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_title_changed', { kind: 'mission_title_changed', missionId: 'm-a1', agent: 'acme.coder', title: '[ACME-X] y', source: 'generated', origin: { kind: 'system', id: null } })
  const coder = w.store.listTags(ALICE.id).find((t) => t.name === 'Coder').id
  await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1'], addTagIds: [coder] })
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), ['ACME-X:rule', 'Coder:user'])
  await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1'], removeTagIds: [coder] })
  assert.equal(w.sql.prepare('SELECT COUNT(*) AS n FROM tag_exclusions').get().n, 0)
})

test('tasks/bulk tags the caller\'s tasks, skips the others, refuses archive', async () => {
  const w = world()
  const urgent = await tag(w, ALICE, 'Urgent')
  const res = await w.call(ALICE, 'post', '/tasks/bulk', { ids: ['t-a1', 't-a2', 't-b1'], addTagIds: [urgent] })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.updated.map((u) => u.id), ['t-a1', 't-a2'])
  assert.ok(res.body.updated.every((u) => !('archived' in u)))
  assert.deepEqual(res.body.skipped, [{ id: 't-b1', reason: 'not_found' }])
  assert.deepEqual(w.taskTagNames(ALICE, 't-a2'), ['Urgent:user'])
  assert.deepEqual(w.taskTagNames(BOB, 't-b1'), [])
  const rm = await w.call(ALICE, 'post', '/tasks/bulk', { ids: ['t-a1'], removeTagIds: [urgent] })
  assert.deepEqual(rm.body.updated[0].tags, [])
  const arch = await w.call(ALICE, 'post', '/tasks/bulk', { ids: ['t-a1'], archive: true })
  assert.equal(arch.status, 400)
})

test('bulk routes: 400 on empty ids, more than 500 ids, overlap, nothing to do; 401 without an account', async () => {
  const w = world()
  const urgent = await tag(w, ALICE, 'Urgent')
  const bad = [
    { ids: [], addTagIds: [urgent] },
    { addTagIds: [urgent] },
    { ids: 'm-a1', addTagIds: [urgent] },
    { ids: Array.from({ length: 501 }, (_, i) => `m-${i}`), addTagIds: [urgent] },
    { ids: ['m-a1'], addTagIds: [urgent], removeTagIds: [urgent] },
    { ids: ['m-a1'] },
    { ids: ['m-a1'], archive: 'yes' },
  ]
  for (const body of bad) {
    for (const url of ['/missions/bulk', '/tasks/bulk']) {
      const res = await w.call(ALICE, 'post', url, body)
      assert.equal(res.status, 400, `${url} ${JSON.stringify(body).slice(0, 60)}`)
    }
  }
  assert.equal((await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1'], addTagIds: [urgent], removeTagIds: [urgent] })).body.error, 'overlap')
  // 500 ids exactly is accepted (all unknown here: skipped).
  const max = await w.call(ALICE, 'post', '/missions/bulk', { ids: Array.from({ length: 500 }, (_, i) => `m-${i}`), archive: true })
  assert.equal(max.status, 200)
  assert.equal(max.body.skipped.length, 500)
  for (const url of ['/missions/bulk', '/tasks/bulk']) {
    assert.equal((await w.call(undefined, 'post', url, { ids: ['m-a1'], addTagIds: [urgent] })).status, 401)
  }
  // No write happened through any refused request.
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), [])
})

test('the batch is one transaction: a failure mid-way writes nothing', async () => {
  const w = world()
  const urgent = await tag(w, ALICE, 'Urgent')
  // Make the read-back at the end of the batch fail, once every tag is written.
  const prepare = w.sql.prepare
  let failed = false
  w.sql.prepare = (q) => {
    if (!failed && /FROM archives WHERE user_id = \? AND mission_id IN/.test(q)) {
      failed = true
      throw new Error('boom')
    }
    return prepare(q)
  }
  const res = await w.call(ALICE, 'post', '/missions/bulk', { ids: ['m-a1', 'm-a2'], addTagIds: [urgent] })
  w.sql.prepare = prepare
  assert.equal(res.status, 500)
  assert.ok(failed)
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a1'), [])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-a2'), [])
})
