// D8 (decided by the user, 2026-11-24): a tag put by a rule, an agent or inheritance
// and removed by hand never comes back, whatever event is replayed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

const T0 = 1_800_000_000_000
const world = () => {
  const w = setup({
    missions: [
      { id: 'm-1', owner: ALICE.id, title: null, agent_name: 'acme-web.coder', status: 'running', started_at: 1000 },
      { id: 'm-b', owner: BOB.id, title: null, agent_name: 'acme-web.coder', status: 'running', started_at: 1000 },
    ],
    tasks: [{ id: 't-1', owner_user_id: ALICE.id, title: '[ACME-API] Demo', agent_name: 'acme-web.coder', status: 'PENDING', mission_id: null }],
  })
  w.clock.at = T0
  return w
}
const titled = (title) => ({ kind: 'mission_title_changed', missionId: 'm-1', agent: 'acme-web.coder', title, source: 'generated', origin: { kind: 'system', id: null } })
const idOf = (w, user, name) => w.store.listTags(user.id).find((t) => t.name === name).id

test('a removed rule tag stays removed after the title event is replayed', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_title_changed', titled('[ACME-WEB] Form'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-WEB:rule', 'Coder:rule'])
  const keep = idOf(w, ALICE, 'Coder')
  let res = await w.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [keep] })
  assert.equal(res.status, 200)
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:user'])
  await w.emit(ALICE, 'mission_title_changed', titled('[ACME-WEB] Form'))
  await w.emit(ALICE, 'mission_title_changed', titled('[ACME-WEB] Form, renamed'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:user'])
  // Putting it back by hand lifts the exclusion; later passes keep it as the user's.
  res = await w.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [keep, idOf(w, ALICE, 'ACME-WEB')] })
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-WEB:user', 'Coder:user'])
})

test('a removed tag stays removed after task_updated and inheritance', async () => {
  const w = world()
  const task = { id: 't-1', owner_user_id: ALICE.id, title: '[ACME-API] Demo', agent_name: 'acme-web.coder', status: 'PENDING', mission_id: null }
  await w.emit(ALICE, 'task_created', { kind: 'task_created', taskId: 't-1', task, origin: { kind: 'user', id: ALICE.id } })
  const tagIds = w.store.taskTags(ALICE.id, 't-1').map((t) => t.id)
  assert.equal(tagIds.length, 2)
  // The user removes a rule tag from the task, then the task is updated.
  const keepTask = idOf(w, ALICE, 'Coder')
  await w.call(ALICE, 'put', '/tasks/t-1/tags', { tagIds: [keepTask] })
  await w.emit(ALICE, 'task_updated', { kind: 'task_updated', taskId: 't-1', changed: ['title'], previous: {}, task: { ...task, title: '[ACME-API] Demo 2' }, origin: { kind: 'system', id: null } })
  assert.deepEqual(w.taskTagNames(ALICE, 't-1'), ['Coder:user'])
  // The mission it launches: the user removes ACME-API... and the agent tag, then re-dispatch.
  await w.emit(ALICE, 'task_updated', { kind: 'task_updated', taskId: 't-1', changed: ['status'], previous: {}, task: { ...task, status: 'IN_PROGRESS', mission_id: 'm-1' }, origin: { kind: 'system', id: null } })
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:inherited'])
  await w.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [] })
  await w.emit(ALICE, 'task_updated', { kind: 'task_updated', taskId: 't-1', changed: ['status'], previous: {}, task: { ...task, status: 'IN_PROGRESS', mission_id: 'm-1' }, origin: { kind: 'system', id: null } })
  await w.emit(ALICE, 'mission_title_changed', titled('plain'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), [])
})

test('a removed agent feature tag is not put back by the agent; the user can still set it', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_started', { kind: 'mission_started', missionId: 'm-1', agent: 'acme-web.coder', at: T0, origin: { kind: 'user', id: ALICE.id } })
  const post = (label) => w.call(undefined, 'post', '/agent/feature', { missionId: 'm-1', label })
  w.clock.at = T0
  assert.equal((await post('Form checking')).status, 200)
  const featureId = idOf(w, ALICE, 'Form checking')
  await w.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: w.store.missionTags(ALICE.id, 'm-1').map((t) => t.id).filter((i) => i !== featureId) })
  assert.ok(!w.missionTagNames(ALICE, 'm-1').some((n) => n.startsWith('Form checking')))
  assert.equal((await post('Form checking')).status, 409)
  assert.ok(!w.missionTagNames(ALICE, 'm-1').some((n) => n.startsWith('Form checking')))
  const res = await w.call(ALICE, 'post', '/missions/m-1/feature', { label: 'Form checking' })
  assert.equal(res.status, 200)
  assert.ok(w.missionTagNames(ALICE, 'm-1').includes('Form checking:user'))
})

test('exclusions belong to one account and go away with the tag', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_title_changed', titled('[ACME-WEB] Form'))
  await w.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [] })
  const rows = () => w.sql.prepare('SELECT user_id FROM tag_exclusions').all()
  assert.equal(rows().length, 2)
  assert.ok(rows().every((r) => r.user_id === ALICE.id))
  // Bob's own mission is still tagged by the rules.
  await w.emit(BOB, 'mission_title_changed', { ...titled('[ACME-WEB] Form'), missionId: 'm-b' })
  assert.deepEqual(w.missionTagNames(BOB, 'm-b'), ['ACME-WEB:rule', 'Coder:rule'])
  await w.call(ALICE, 'delete', `/tags/${idOf(w, ALICE, 'Coder')}`)
  assert.equal(rows().length, 1)
})
