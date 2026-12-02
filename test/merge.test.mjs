// Tag merge (POST /tags/:id/merge) and the aliases it leaves (decision D17, 2026-11-27).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

const T0 = 1_800_000_000_000
const mission = (id, owner = ALICE.id) => ({ id, owner, title: null, agent_name: 'acme-web.coder', status: 'running', started_at: 1000 })

function world() {
  const w = setup({
    missions: ['m-1', 'm-2', 'm-3', 'm-4', 'm-5'].map((id) => mission(id)).concat([mission('m-b', BOB.id)]),
    tasks: [{ id: 't-1', owner_user_id: ALICE.id, title: 'Demo', agent_name: 'acme-web.coder', status: 'PENDING', mission_id: null }],
  })
  w.clock.at = T0
  const put = (table, col, target, tagId, source, user = ALICE) =>
    w.sql.prepare(`INSERT INTO ${table} (user_id, ${col}, tag_id, source, created_at) VALUES (?, ?, ?, ?, ?)`).run(user.id, target, tagId, source, T0)
  w.onMission = (target, tagId, source) => put('mission_tags', 'mission_id', target, tagId, source)
  w.onTask = (target, tagId, source) => put('task_tags', 'task_id', target, tagId, source)
  w.exclude = (kind, target, tagId) =>
    w.sql.prepare('INSERT INTO tag_exclusions (user_id, target_kind, target_id, tag_id, created_at) VALUES (?, ?, ?, ?, ?)').run(ALICE.id, kind, target, tagId, T0)
  w.exclusions = () => w.sql.prepare('SELECT target_kind || \':\' || target_id || \':\' || tag_id AS x FROM tag_exclusions ORDER BY x').all().map((r) => r.x)
  w.tag = async (name, color = '#3b82f6', who = ALICE) => (await w.call(who, 'post', '/tags', { name, color })).body.tag
  return w
}
const titled = (missionId, title) => ({ kind: 'mission_title_changed', missionId, agent: 'acme-web.coder', title, source: 'generated', origin: { kind: 'system', id: null } })

test('merge moves every assignment without a duplicate and keeps the stronger source', async () => {
  const w = world()
  const old = await w.tag('Old', '#ef4444')
  const neu = (await w.call(ALICE, 'post', '/tags', { name: 'New', color: '#22c55e', kind: 'project' })).body.tag
  w.onMission('m-1', old.id, 'user')
  w.onMission('m-1', neu.id, 'rule')
  w.onMission('m-2', old.id, 'rule')
  w.onMission('m-2', neu.id, 'agent')
  w.onMission('m-3', old.id, 'inherited')
  w.onTask('t-1', old.id, 'user')

  const res = await w.call(ALICE, 'post', `/tags/${old.id}/merge`, { intoId: neu.id })
  assert.equal(res.status, 200)
  assert.equal(res.body.tag.id, neu.id)
  assert.equal(res.body.tag.mission_count, 3)
  assert.equal(res.body.tag.task_count, 1)
  // The target keeps its kind and colour.
  assert.equal(res.body.tag.kind, 'project')
  assert.equal(res.body.tag.color, '#22c55e')
  assert.deepEqual(res.body.tag.aliases, ['old'])

  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['New:user'])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-2'), ['New:agent'])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-3'), ['New:inherited'])
  assert.deepEqual(w.taskTagNames(ALICE, 't-1'), ['New:user'])
  const tags = (await w.call(ALICE, 'get', '/tags')).body.tags
  assert.deepEqual(tags.map((t) => t.name), ['New'])
  assert.equal(w.sql.prepare('SELECT COUNT(*) AS n FROM mission_tags WHERE tag_id = ?').get(old.id).n, 0)
})

test('merge rewrites the views that cite the source, without a duplicate', async () => {
  const w = world()
  const old = await w.tag('Old')
  const neu = await w.tag('New')
  const other = await w.tag('Other')
  const both = (await w.call(ALICE, 'post', '/views', { name: 'Both', filter: { tags: [old.id, neu.id, other.id], match: 'any' } })).body.view
  const one = (await w.call(ALICE, 'post', '/views', { name: 'One', filter: { tags: [old.id] } })).body.view
  const none = (await w.call(ALICE, 'post', '/views', { name: 'None', filter: { tags: [other.id], q: 'x' } })).body.view
  await w.call(ALICE, 'post', `/tags/${old.id}/merge`, { intoId: neu.id })
  const views = new Map((await w.call(ALICE, 'get', '/views')).body.views.map((v) => [v.id, v.filter]))
  assert.deepEqual(views.get(both.id), { tags: [neu.id, other.id], match: 'any', q: '', archived: 'hide', agents: [] })
  assert.deepEqual(views.get(one.id).tags, [neu.id])
  assert.deepEqual(views.get(none.id), { tags: [other.id], match: 'all', q: 'x', archived: 'hide', agents: [] })
})

test('merge carries exclusions over to the target, except where the target is carried', async () => {
  const w = world()
  const old = await w.tag('Old')
  const neu = await w.tag('New')
  w.exclude('mission', 'm-4', old.id) // m-4 has neither: the exclusion now holds for New
  w.exclude('mission', 'm-5', old.id) // m-5 carries New: no exclusion next to it
  w.onMission('m-5', neu.id, 'user')
  w.exclude('task', 't-1', old.id)
  await w.call(ALICE, 'post', `/tags/${old.id}/merge`, { intoId: neu.id })
  assert.deepEqual(w.exclusions(), [`mission:m-4:${neu.id}`, `task:t-1:${neu.id}`])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-5'), ['New:user'])
})

test('an automatic rule that would recreate the merged name reuses the target (alias)', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', '[ACME-WEB] Form'))
  const acme = w.store.listTags(ALICE.id).find((t) => t.name === 'ACME-WEB')
  const web = await w.tag('Web', '#14b8a6')
  await w.call(ALICE, 'post', `/tags/${acme.id}/merge`, { intoId: web.id })
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:rule', 'Web:rule'])

  // Another mission with the same prefix, and the first one renamed: no ACME-WEB again.
  await w.emit(ALICE, 'mission_title_changed', titled('m-2', '[acme-web] Other'))
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', '[ACME-WEB] Form, renamed'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-2'), ['Coder:rule', 'Web:rule'])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:rule', 'Web:rule'])
  let tags = (await w.call(ALICE, 'get', '/tags')).body.tags
  assert.deepEqual(tags.map((t) => t.name), ['Coder', 'Web'])
  assert.deepEqual(tags.find((t) => t.name === 'Web').aliases, ['acme-web'])

  // A second merge carries the aliases along.
  const site = await w.tag('Site')
  await w.call(ALICE, 'post', `/tags/${web.id}/merge`, { intoId: site.id })
  tags = (await w.call(ALICE, 'get', '/tags')).body.tags
  assert.deepEqual(tags.find((t) => t.name === 'Site').aliases, ['acme-web', 'web'])
  await w.emit(ALICE, 'mission_title_changed', titled('m-3', '[ACME-WEB] Third'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-3'), ['Coder:rule', 'Site:rule'])

  // Deleting the target deletes its aliases: the rule creates ACME-WEB again.
  await w.call(ALICE, 'delete', `/tags/${site.id}`)
  assert.equal(w.sql.prepare('SELECT COUNT(*) AS n FROM tag_aliases').get().n, 0)
  await w.emit(ALICE, 'mission_title_changed', titled('m-4', '[ACME-WEB] Fourth'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-4'), ['ACME-WEB:rule', 'Coder:rule'])
})

test('a tag created or renamed to an alias name takes the name back from the alias', async () => {
  const w = world()
  const old = await w.tag('Old')
  const neu = await w.tag('New')
  const third = await w.tag('Third')
  await w.call(ALICE, 'post', `/tags/${old.id}/merge`, { intoId: neu.id })
  assert.equal((await w.call(ALICE, 'post', '/tags', { name: 'OLD', color: '#000000' })).status, 201)
  assert.deepEqual((await w.call(ALICE, 'get', '/tags')).body.tags.find((t) => t.name === 'New').aliases, [])
  const x = await w.tag('X')
  await w.call(ALICE, 'post', `/tags/${x.id}/merge`, { intoId: neu.id })
  await w.call(ALICE, 'patch', `/tags/${third.id}`, { name: 'x' })
  assert.deepEqual((await w.call(ALICE, 'get', '/tags')).body.tags.find((t) => t.name === 'New').aliases, [])
})

test('merge: 400 into itself or without intoId, 404 for an unknown tag or another account\'s', async () => {
  const w = world()
  const a = await w.tag('A')
  const b = await w.tag('B')
  const bob = await w.tag('Bob tag', '#000000', BOB)
  w.onMission('m-1', a.id, 'user')

  let res = await w.call(ALICE, 'post', `/tags/${a.id}/merge`, { intoId: a.id })
  assert.equal(res.status, 400)
  assert.equal(res.body.error, 'same_tag')
  assert.equal((await w.call(ALICE, 'post', `/tags/${a.id}/merge`, {})).status, 400)
  assert.equal((await w.call(ALICE, 'post', `/tags/${a.id}/merge`, { intoId: 42 })).status, 400)
  assert.equal((await w.call(ALICE, 'post', `/tags/nope/merge`, { intoId: b.id })).status, 404)
  assert.equal((await w.call(ALICE, 'post', `/tags/${a.id}/merge`, { intoId: 'nope' })).status, 404)
  // Across accounts: neither direction touches anything.
  assert.equal((await w.call(BOB, 'post', `/tags/${a.id}/merge`, { intoId: b.id })).status, 404)
  assert.equal((await w.call(BOB, 'post', `/tags/${bob.id}/merge`, { intoId: a.id })).status, 404)
  assert.equal((await w.call(ALICE, 'post', `/tags/${a.id}/merge`, { intoId: bob.id })).status, 404)
  assert.deepEqual((await w.call(ALICE, 'get', '/tags')).body.tags.map((t) => t.name), ['A', 'B'])
  assert.deepEqual((await w.call(BOB, 'get', '/tags')).body.tags.map((t) => t.name), ['Bob tag'])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['A:user'])
  assert.equal(w.sql.prepare('SELECT COUNT(*) AS n FROM tag_aliases').get().n, 0)
})
