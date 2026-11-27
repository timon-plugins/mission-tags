// Export (GET /export) and import (POST /import) of an account's tagging (decision D17, 2026-11-27).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

const T0 = 1_800_000_000_000
const MISSIONS = [
  { id: 'm-1', owner: ALICE.id, title: null, agent_name: 'acme-web.coder', status: 'running', started_at: 1000 },
  { id: 'm-2', owner: ALICE.id, title: null, agent_name: 'acme-web.reviewer', status: 'running', started_at: 2000 },
  { id: 'm-3', owner: ALICE.id, title: null, agent_name: 'acme-web.coder', status: 'completed', started_at: 3000 },
  { id: 'm-b', owner: BOB.id, title: null, agent_name: 'acme-web.coder', status: 'running', started_at: 1000 },
]
const TASKS = [{ id: 't-1', owner_user_id: ALICE.id, title: '[ACME-API] Demo', agent_name: 'acme-web.coder', status: 'PENDING', mission_id: null }]

function world(missions = MISSIONS, tasks = TASKS) {
  const w = setup({ missions, tasks })
  w.clock.at = T0
  return w
}
const titled = (missionId, title) => ({ kind: 'mission_title_changed', missionId, agent: 'acme-web.coder', title, source: 'generated', origin: { kind: 'system', id: null } })
const withoutDate = ({ exportedAt, ...rest }) => rest

/** A busy account: rule, user, agent and task tags, an archive, an exclusion, a view, a rule, an alias. */
async function busy(w) {
  const { call, emit } = w
  await emit(ALICE, 'mission_title_changed', titled('m-1', '[ACME-WEB] Form'))
  await emit(ALICE, 'mission_title_changed', titled('m-2', '[ACME-API] Endpoint'))
  await emit(ALICE, 'task_created', { kind: 'task_created', taskId: 't-1', task: TASKS[0], origin: { kind: 'user', id: ALICE.id } })
  const urgent = (await call(ALICE, 'post', '/tags', { name: 'Urgent', color: '#ef4444' })).body.tag
  const old = (await call(ALICE, 'post', '/tags', { name: 'Old name', color: '#64748b' })).body.tag
  const ids = (who, m) => w.store.missionTags(who.id, m).map((t) => t.id)
  await call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [...ids(ALICE, 'm-1'), urgent.id, old.id] })
  await call(ALICE, 'post', '/missions/m-1/feature', { label: 'Contact form' })
  // The user removes the agent tag from m-2: an exclusion.
  const coder = w.store.listTags(ALICE.id).find((t) => t.name === 'Coder').id
  await call(ALICE, 'put', '/missions/m-2/tags', { tagIds: ids(ALICE, 'm-2').filter((id) => id !== coder) })
  await call(ALICE, 'post', `/tags/${old.id}/merge`, { intoId: urgent.id })
  await call(ALICE, 'post', '/missions/m-3/archive')
  await call(ALICE, 'post', '/views', { name: 'Hot', filter: { tags: [urgent.id], match: 'any', q: 'form', archived: 'show' } })
  await call(ALICE, 'post', '/views', { name: 'Plain' })
  await call(ALICE, 'patch', '/rules/project', { color: '#0ea5e9' })
}

test('export names tags instead of ids and holds every table of the caller only', async () => {
  const w = world()
  await busy(w)
  const res = await w.call(ALICE, 'get', '/export')
  assert.equal(res.status, 200)
  const data = res.body
  assert.equal(data.format, 'mission-tags/v1')
  assert.equal(data.exportedAt, new Date(T0).toISOString())
  assert.deepEqual(data.tags.map((t) => t.name), ['ACME-API', 'ACME-WEB', 'Coder', 'Contact form', 'Urgent'])
  assert.ok(data.tags.every((t) => !('id' in t)))
  assert.deepEqual(data.aliases, [{ name: 'old name', tag: 'Urgent' }])
  assert.ok(data.missionTags.some((r) => r.mission_id === 'm-1' && r.tag === 'Urgent' && r.source === 'user'))
  assert.ok(data.missionTags.some((r) => r.mission_id === 'm-1' && r.tag === 'Contact form' && r.source === 'user'))
  assert.deepEqual(data.taskTags.map((r) => `${r.task_id}:${r.tag}:${r.source}`), ['t-1:ACME-API:rule', 't-1:Coder:rule'])
  assert.deepEqual(data.archives.map((a) => a.mission_id), ['m-3'])
  assert.deepEqual(data.exclusions, [{ target_kind: 'mission', target_id: 'm-2', tag: 'Coder' }])
  assert.deepEqual(data.views.map((v) => [v.name, v.filter.tags]), [['Hot', ['Urgent']], ['Plain', []]])
  assert.deepEqual(data.rules, [{ kind: 'project', color: '#0ea5e9', enabled: true }])
  // Bob's export is empty: nothing of Alice's leaks.
  const bob = (await w.call(BOB, 'get', '/export')).body
  for (const key of ['tags', 'aliases', 'missionTags', 'taskTags', 'archives', 'exclusions', 'views', 'rules']) assert.deepEqual(bob[key], [], key)
})

test('export then import on an empty account gives the same state', async () => {
  const a = world()
  await busy(a)
  const data = (await a.call(ALICE, 'get', '/export')).body
  const b = world()
  const res = await b.call(ALICE, 'post', '/import', { data, mode: 'merge' })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { created: data.tags.length, merged: 0, assigned: data.missionTags.length + data.taskTags.length, skipped: 0 })
  assert.deepEqual(withoutDate((await b.call(ALICE, 'get', '/export')).body), withoutDate(data))
  // The alias works on the new installation too: a rule creating "Old name" reuses Urgent.
  assert.equal(b.store.ensureTag(ALICE.id, 'OLD NAME', 'manual', '#000000'), b.store.findTagId(ALICE.id, 'Urgent'))
  // And the exclusion holds: a title event does not put Coder back on m-2.
  await b.emit(ALICE, 'mission_title_changed', titled('m-2', '[ACME-API] Endpoint, again'))
  assert.ok(!b.missionTagNames(ALICE, 'm-2').some((n) => n.startsWith('Coder')))
})

test('an import replayed twice is idempotent and never overwrites a local colour', async () => {
  const a = world()
  await busy(a)
  const data = (await a.call(ALICE, 'get', '/export')).body
  const b = world()
  // A tag of the same name, other case and colour, already here.
  await b.call(ALICE, 'post', '/tags', { name: 'urgent', color: '#000000' })
  const first = (await b.call(ALICE, 'post', '/import', { data })).body
  assert.equal(first.merged, 1)
  assert.equal(first.created, data.tags.length - 1)
  const after = withoutDate((await b.call(ALICE, 'get', '/export')).body)
  const second = (await b.call(ALICE, 'post', '/import', { data, mode: 'merge' })).body
  assert.deepEqual(second, { created: 0, merged: data.tags.length, assigned: 0, skipped: 0 })
  assert.deepEqual(withoutDate((await b.call(ALICE, 'get', '/export')).body), after)
  const urgent = (await b.call(ALICE, 'get', '/tags')).body.tags.find((t) => t.name.toLowerCase() === 'urgent')
  assert.equal(urgent.name, 'urgent')
  assert.equal(urgent.color, '#000000')
  assert.equal((await b.call(ALICE, 'get', '/views')).body.views.length, 2)
})

test('import never removes anything; a view of the same name takes the imported filter; a local rule stays', async () => {
  const b = world()
  const mine = (await b.call(ALICE, 'post', '/tags', { name: 'Mine', color: '#22c55e' })).body.tag
  await b.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [mine.id] })
  await b.call(ALICE, 'post', '/views', { name: 'hot', filter: { tags: [mine.id] } })
  await b.call(ALICE, 'patch', '/rules/project', { color: '#111111' })
  const data = {
    format: 'mission-tags/v1',
    tags: [{ name: 'Imported', color: '#ec4899', kind: 'manual' }],
    missionTags: [{ mission_id: 'm-1', tag: 'Imported', source: 'user' }],
    views: [{ name: 'Hot', filter: { tags: ['Imported', 'Gone'], match: 'any', q: '', archived: 'hide' } }],
    rules: [{ kind: 'project', color: '#ffffff', enabled: false }, { kind: 'agent', color: '#abcdef', enabled: true }],
  }
  const res = await b.call(ALICE, 'post', '/import', { data })
  assert.deepEqual(res.body, { created: 1, merged: 0, assigned: 1, skipped: 0 })
  assert.deepEqual(b.missionTagNames(ALICE, 'm-1'), ['Imported:user', 'Mine:user'])
  const views = (await b.call(ALICE, 'get', '/views')).body.views
  assert.equal(views.length, 1)
  assert.equal(views[0].name, 'hot')
  assert.deepEqual(views[0].filter.tags, [b.store.findTagId(ALICE.id, 'Imported')])
  const rules = (await b.call(ALICE, 'get', '/rules')).body.rules
  assert.equal(rules.find((r) => r.kind === 'project').color, '#111111')
  assert.equal(rules.find((r) => r.kind === 'agent').color, '#abcdef')
})

test('import skips missions and tasks this installation does not know for the caller', async () => {
  const b = world()
  const data = {
    format: 'mission-tags/v1',
    tags: [{ name: 'X', color: '#3b82f6' }],
    missionTags: [
      { mission_id: 'm-1', tag: 'X', source: 'user' },
      { mission_id: 'm-gone', tag: 'X', source: 'user' },
      { mission_id: 'm-b', tag: 'X', source: 'user' }, // Bob's mission: not Alice's to tag
    ],
    taskTags: [{ task_id: 't-gone', tag: 'X', source: 'rule' }],
    archives: [{ mission_id: 'm-gone', archived_at: 5 }, { mission_id: 'm-2', archived_at: 5 }],
    exclusions: [{ target_kind: 'task', target_id: 't-gone', tag: 'X' }],
  }
  const res = await b.call(ALICE, 'post', '/import', { data })
  assert.deepEqual(res.body, { created: 1, merged: 0, assigned: 1, skipped: 3 })
  assert.deepEqual(b.missionTagNames(ALICE, 'm-1'), ['X:user'])
  assert.deepEqual(b.store.archivedMissionIds(ALICE.id), ['m-2'])
  assert.equal(b.sql.prepare('SELECT COUNT(*) AS n FROM mission_tags WHERE mission_id = ?').get('m-b').n, 0)
  assert.equal(b.sql.prepare('SELECT COUNT(*) AS n FROM tag_exclusions').get().n, 0)
  assert.deepEqual((await b.call(BOB, 'get', '/tags')).body.tags, [])
})

test('import keeps a tag the user removed here off that mission', async () => {
  const b = world()
  await b.emit(ALICE, 'mission_title_changed', titled('m-1', '[ACME-WEB] Form'))
  await b.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [] })
  const data = { format: 'mission-tags/v1', missionTags: [{ mission_id: 'm-1', tag: 'ACME-WEB', source: 'rule' }] }
  const res = await b.call(ALICE, 'post', '/import', { data })
  assert.equal(res.body.assigned, 0)
  assert.deepEqual(b.missionTagNames(ALICE, 'm-1'), [])
})

test('import refuses an unknown format or version, a bad mode or a malformed entry, and writes nothing', async () => {
  const b = world()
  const bad = [
    [{ data: { format: 'mission-tags/v2', tags: [] } }, 'unsupported_format'],
    [{ data: { format: 'other', tags: [] } }, 'unsupported_format'],
    [{ data: { tags: [] } }, 'unsupported_format'],
    [{}, 'invalid'],
    [{ data: [] }, 'invalid'],
    [{ data: { format: 'mission-tags/v1' }, mode: 'replace' }, 'invalid'],
    [{ data: { format: 'mission-tags/v1', tags: 'x' } }, 'invalid'],
    [{ data: { format: 'mission-tags/v1', tags: [{ name: 'A', color: '#3b82f6' }, { name: 'B', color: 'blue' }] } }, 'invalid'],
    [{ data: { format: 'mission-tags/v1', missionTags: [{ mission_id: 'm-1', tag: 'A', source: 'robot' }] } }, 'invalid'],
    [{ data: { format: 'mission-tags/v1', rules: [{ kind: 'nope', color: '#000000', enabled: true }] } }, 'invalid'],
  ]
  for (const [body, code] of bad) {
    const res = await b.call(ALICE, 'post', '/import', body)
    assert.equal(res.status, 400, JSON.stringify(body))
    assert.equal(res.body.error, code, JSON.stringify(body))
  }
  const res = await b.call(ALICE, 'post', '/import', bad[7][0])
  assert.match(res.body.message, /data\.tags\[1\]/)
  assert.deepEqual((await b.call(ALICE, 'get', '/tags')).body.tags, [])
})
