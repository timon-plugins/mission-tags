// Kanban tasks: rule tags, inheritance task → mission, /tasks routes (phase 2).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

const T1 = 'task-a1'
const T2 = 'task-a2'
const TB = 'task-b1'

function world() {
  const tasks = [
    { id: T1, owner_user_id: ALICE.id, title: '[ACME-WEB] Booking form check', agent_name: 'acme.reviewer', status: 'PENDING', type: 'review', mission_id: null, description: 'SECRET BRIEF', done_comment: 'SECRET', created_at: 100 },
    { id: T2, owner_user_id: ALICE.id, title: 'Chore without prefix', agent_name: 'acme.coder', status: 'PENDING', type: 'code', mission_id: null, created_at: 200 },
    { id: TB, owner_user_id: BOB.id, title: '[OTHER] Bob task', agent_name: 'other.coder', status: 'PENDING', type: 'code', mission_id: null, created_at: 300 },
  ]
  const missions = [
    { id: 'm-1', owner: ALICE.id, title: null, agent_name: 'acme.reviewer', status: 'running', started_at: 1000 },
    { id: 'm-2', owner: ALICE.id, title: null, agent_name: 'acme.reviewer', status: 'running', started_at: 2000 },
  ]
  return { tasks, ...setup({ tasks, missions }) }
}

const created = (task, origin = { kind: 'user', id: ALICE.id }) => ({ kind: 'task_created', taskId: task.id, task: { ...task }, origin })
const updated = (task, changed, origin = { kind: 'system', id: null }) => ({ kind: 'task_updated', taskId: task.id, task: { ...task }, changed, previous: {}, origin })

test('task_created tags the task with its project and agent rules', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0]))
  assert.deepEqual(w.taskTagNames(ALICE, T1), ['ACME-WEB:rule', 'Reviewer:rule'])
  await w.emit(ALICE, 'task_created', created(w.tasks[1]))
  assert.deepEqual(w.taskTagNames(ALICE, T2), ['Coder:rule'])
})

test('the tags of a task pass to the mission it launches (rule and manual tags)', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0]))
  const urgent = await w.call(ALICE, 'post', '/tags', { name: 'Urgent', color: '#ff0000' })
  const keep = w.store.taskTags(ALICE.id, T1).map((t) => t.id)
  await w.call(ALICE, 'put', `/tasks/${T1}/tags`, { tagIds: [...keep, urgent.body.tag.id] })
  assert.deepEqual(w.taskTagNames(ALICE, T1), ['ACME-WEB:user', 'Reviewer:user', 'Urgent:user'])
  assert.equal(keep.length, 2)

  // The dispatcher moves it to IN_PROGRESS with its mission.
  w.tasks[0].status = 'IN_PROGRESS'
  w.tasks[0].mission_id = 'm-1'
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['status']))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-WEB:inherited', 'Reviewer:inherited', 'Urgent:inherited'])
})

test('inheritance runs once per task/mission pair, and again for a new mission', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0]))
  w.tasks[0].mission_id = 'm-1'
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['status']))
  // A tag added to the task afterwards is not pushed by a later update of the same run.
  const late = await w.call(ALICE, 'post', '/tags', { name: 'Late', color: '#00ff00' })
  await w.call(ALICE, 'put', `/tasks/${T1}/tags`, { tagIds: [late.body.tag.id] })
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['done_comment']))
  assert.ok(!w.missionTagNames(ALICE, 'm-1').includes('Late:inherited'))
  // Re-dispatched to a new mission: that one gets the current set.
  w.tasks[0].mission_id = 'm-2'
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['status']))
  assert.ok(w.missionTagNames(ALICE, 'm-2').includes('Late:inherited'))
})

test('an inherited tag outlives a rule pass on the mission', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0]))
  // The mission got the same project tag from its own title first.
  await w.emit(ALICE, 'mission_title_changed', { kind: 'mission_title_changed', missionId: 'm-1', agent: 'acme.reviewer', title: '[ACME-WEB] Booking form check', source: 'preset', origin: { kind: 'system', id: null } })
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-WEB:rule', 'Reviewer:rule'])
  w.tasks[0].mission_id = 'm-1'
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['status']))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-WEB:inherited', 'Reviewer:inherited'])
  await w.emit(ALICE, 'mission_title_changed', { kind: 'mission_title_changed', missionId: 'm-1', agent: 'acme.reviewer', title: 'retitled', source: 'manual', origin: { kind: 'user', id: ALICE.id } })
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-WEB:inherited', 'Reviewer:inherited'])
})

test('a task title or agent change re-applies the rules; other updates do not', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0]))
  w.tasks[0].title = '[ACME-API] New scope'
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['title']))
  assert.deepEqual(w.taskTagNames(ALICE, T1), ['ACME-API:rule', 'Reviewer:rule'])
  w.tasks[0].agent_name = 'acme.coder'
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['agent_name']))
  assert.deepEqual(w.taskTagNames(ALICE, T1), ['ACME-API:rule', 'Coder:rule'])
  // A priority change does not re-run the rules (a disabled rule keeps the old tags).
  await w.call(ALICE, 'patch', '/rules/agent', { enabled: false })
  await w.emit(ALICE, 'task_updated', updated(w.tasks[0], ['priority']))
  assert.deepEqual(w.taskTagNames(ALICE, T1), ['ACME-API:rule', 'Coder:rule'])
})

test('task events: own echo ignored, owner account only', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0], { kind: 'plugin', id: 'mission-tags' }))
  assert.deepEqual(w.taskTagNames(ALICE, T1), [])
  await w.emit(BOB, 'task_created', created(w.tasks[2], { kind: 'user', id: BOB.id }))
  assert.deepEqual(w.taskTagNames(BOB, TB), ['Coder:rule', 'OTHER:rule'])
  assert.deepEqual(w.store.listTags(ALICE.id), [])
})

test('GET /tasks lists the caller tasks with tags, never the brief nor comments', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0]))
  const res = await w.call(ALICE, 'get', '/tasks')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.tasks.map((t) => t.id), [T2, T1])
  const t1 = res.body.tasks.find((t) => t.id === T1)
  assert.deepEqual(t1.tags.map((t) => t.name), ['ACME-WEB', 'Reviewer'])
  assert.equal(t1.agent, 'acme.reviewer')
  assert.equal(JSON.stringify(res.body).includes('SECRET'), false)
  assert.equal('description' in t1, false)
  assert.equal(res.body.window.source, 'recent')
})

test('GET /tasks filters by tag (from the local index) and by text', async () => {
  const w = world()
  await w.emit(ALICE, 'task_created', created(w.tasks[0]))
  await w.emit(ALICE, 'task_created', created(w.tasks[1]))
  const reviewer = w.store.listTags(ALICE.id).find((t) => t.name === 'Reviewer')
  const byTag = await w.call(ALICE, 'get', `/tasks?tags=${reviewer.id}`)
  assert.deepEqual(byTag.body.tasks.map((t) => t.id), [T1])
  assert.equal(byTag.body.window.source, 'index')
  const byText = await w.call(ALICE, 'get', '/tasks?q=chore')
  assert.deepEqual(byText.body.tasks.map((t) => t.id), [T2])
  const byTagName = await w.call(ALICE, 'get', '/tasks?q=acme-web')
  assert.deepEqual(byTagName.body.tasks.map((t) => t.id), [T1])
})

test('PUT /tasks/:id/tags: invisible task 404, foreign tag 400, Bob sees none of Alice', async () => {
  const w = world()
  const mine = await w.call(ALICE, 'post', '/tags', { name: 'Mine', color: '#111111' })
  const bobs = await w.call(BOB, 'post', '/tags', { name: 'Bobs', color: '#222222' })
  assert.equal((await w.call(BOB, 'put', `/tasks/${T1}/tags`, { tagIds: [bobs.body.tag.id] })).status, 404)
  assert.equal((await w.call(ALICE, 'put', '/tasks/task-unknown/tags', { tagIds: [] })).status, 404)
  assert.equal((await w.call(ALICE, 'put', `/tasks/${T1}/tags`, { tagIds: [bobs.body.tag.id] })).status, 400)
  assert.equal((await w.call(ALICE, 'put', `/tasks/${T1}/tags`, { tagIds: [mine.body.tag.id] })).status, 200)
  const bobList = await w.call(BOB, 'get', '/tasks')
  assert.deepEqual(bobList.body.tasks.map((t) => t.id), [TB])
  assert.deepEqual(bobList.body.tasks[0].tags, [])
  assert.equal((await w.call(undefined, 'get', '/tasks')).status, 401)
})
