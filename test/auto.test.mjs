// Auto-tagging of missions from Timon events (phase 2).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB, PLUGIN_ID } from './helpers.mjs'

const BLUE = '#3b82f6'
const GREEN = '#22c55e'

function world() {
  return setup({
    missions: [
      { id: 'm-1', owner: ALICE.id, title: null, agent_name: 'acme-backend.coder', status: 'running', started_at: 1000 },
      { id: 'm-2', owner: ALICE.id, title: 'Plain chat', agent_name: 'acme.assistant', status: 'running', started_at: 2000 },
      { id: 'm-b', owner: BOB.id, title: null, agent_name: 'other.coder', status: 'running', started_at: 3000 },
    ],
  })
}

const started = (missionId, agent, origin = { kind: 'user', id: ALICE.id }) => ({ kind: 'mission_started', missionId, agent, at: 1, origin })
const titled = (missionId, agent, title, origin = { kind: 'system', id: null }) => ({
  kind: 'mission_title_changed', missionId, agent, title, source: 'generated', origin,
})

test('a new [PROJECT] mission gets its project (blue) and agent (green) tags with no manual action', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder'))
  // The title arrives after the start.
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:rule'])
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[TSS-BACKEND] Add MCP endpoint to checkin a guest'))
  const tags = w.store.missionTags(ALICE.id, 'm-1')
  assert.deepEqual(
    tags.map((t) => [t.name, t.kind, t.color, t.source]),
    [
      ['Coder', 'agent', GREEN, 'rule'],
      ['TSS-BACKEND', 'project', BLUE, 'rule'],
    ],
  )
  assert.deepEqual(w.errors, [])
})

test('a title already set at start is read through ctx.missions.get', async () => {
  const w = setup({
    missions: [{ id: 'm-x', owner: ALICE.id, title: '[ACME-WEB] form check', agent_name: 'acme.reviewer', status: 'running', started_at: 1 }],
  })
  await w.emit(ALICE, 'mission_started', started('m-x', 'acme.reviewer'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-x'), ['ACME-WEB:rule', 'Reviewer:rule'])
})

test('no prefix: agent tag only, no error', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_started', started('m-2', 'acme.assistant'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-2'), ['Assistant:rule'])
  assert.deepEqual(w.errors, [])
})

test('a title change moves the project tag; one that loses its prefix drops it', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[ACME-A] first'))
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[ACME-B] renamed'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-B:rule', 'Coder:rule'])
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', 'no prefix any more'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:rule'])
  // The tags themselves stay in the account, ready for the next mission.
  assert.ok(w.store.listTags(ALICE.id).some((t) => t.name === 'ACME-A'))
})

test('a manual tag is never overwritten nor removed by a rule pass', async () => {
  const w = world()
  // The user already has a "coder" tag of their own colour, put by hand on the mission.
  const mine = await w.call(ALICE, 'post', '/tags', { name: 'coder', color: '#ff0000' })
  const project = await w.call(ALICE, 'post', '/tags', { name: 'ACME-A', color: '#000000' })
  await w.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [mine.body.tag.id, project.body.tag.id] })

  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder'))
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[ACME-A] work'))
  // Same tags reused (name match is case-insensitive), still manual, colour untouched, no duplicate.
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-A:user', 'coder:user'])
  assert.equal(w.store.listTags(ALICE.id).length, 2)
  assert.equal(w.store.getTag(ALICE.id, mine.body.tag.id).color, '#ff0000')

  // The prefix disappears: a rule pass removes rule tags only.
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', 'renamed'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-A:user', 'coder:user'])
})

test('a rule tag the user lists in PUT becomes manual and survives the next rule pass', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[ACME-A] work'))
  const acme = w.store.listTags(ALICE.id).find((t) => t.name === 'ACME-A')
  const coder = w.store.listTags(ALICE.id).find((t) => t.name === 'Coder')
  await w.call(ALICE, 'put', '/missions/m-1/tags', { tagIds: [acme.id, coder.id] })
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', 'renamed'))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['ACME-A:user', 'Coder:user'])
})

test('rules are data: a disabled rule adds nothing, a new colour applies to new tags', async () => {
  const w = world()
  await w.call(ALICE, 'patch', '/rules/agent', { enabled: false })
  await w.call(ALICE, 'patch', '/rules/project', { color: '#123456' })
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[ACME-A] work'))
  const tags = w.store.missionTags(ALICE.id, 'm-1')
  assert.deepEqual(tags.map((t) => [t.name, t.color]), [['ACME-A', '#123456']])
})

test('the plugin ignores the echo of its own writes, not other plugins', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder', { kind: 'plugin', id: PLUGIN_ID }))
  await w.emit(ALICE, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[ACME-A] x', { kind: 'plugin', id: PLUGIN_ID }))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), [])
  assert.equal(w.store.openMission('m-1'), undefined)
  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder', { kind: 'plugin', id: 'other-plugin' }))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:rule'])
})

test('a sub-agent mission (origin agent) is tagged in its owner account', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder', { kind: 'agent', id: null }))
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:rule'])
})

test('events are written in the owner account only', async () => {
  const w = world()
  await w.emit(BOB, 'mission_started', started('m-b', 'other.coder', { kind: 'user', id: BOB.id }))
  await w.emit(BOB, 'mission_title_changed', titled('m-b', 'other.coder', '[OTHER] work'))
  assert.deepEqual(w.missionTagNames(BOB, 'm-b'), ['Coder:rule', 'OTHER:rule'])
  assert.deepEqual(w.store.listTags(ALICE.id), [])
  assert.deepEqual((await w.call(ALICE, 'get', '/tags')).body.tags, [])
})

test('an event outside any identity writes nothing and does not throw', async () => {
  const w = world()
  await w.emit(undefined, 'mission_started', started('m-1', 'acme-backend.coder'))
  await w.emit(undefined, 'mission_title_changed', titled('m-1', 'acme-backend.coder', '[ACME-A] x'))
  assert.equal(w.sql.db.prepare('SELECT COUNT(*) AS n FROM mission_tags').get().n, 0)
  assert.equal(w.sql.db.prepare('SELECT COUNT(*) AS n FROM tags').get().n, 0)
  assert.deepEqual(w.errors, [])
})

test('a malformed event is dropped; a failing handler is logged, not thrown', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_started', { kind: 'mission_started' })
  await w.emit(ALICE, 'mission_started', started('../etc', 'acme.coder'))
  assert.equal(w.sql.db.prepare('SELECT COUNT(*) AS n FROM mission_tags').get().n, 0)
  w.sql.db.exec('DROP TABLE seen_missions')
  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder'))
  assert.equal(w.errors.length, 1)
  assert.match(String(w.errors[0][0]), /mission_started handler failed/)
})

test('mission_complete closes the mission for the agent route, whoever the account', async () => {
  const w = world()
  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder'))
  assert.equal(w.store.openMission('m-1').user_id, ALICE.id)
  await w.emit(undefined, 'mission_complete', { kind: 'mission_complete', missionId: 'm-1', status: 'completed', exitCode: 0 })
  assert.equal(w.store.openMission('m-1'), undefined)
  // A resumed mission starts again: open again.
  await w.emit(ALICE, 'mission_started', started('m-1', 'acme-backend.coder'))
  assert.equal(w.store.openMission('m-1').user_id, ALICE.id)
})
