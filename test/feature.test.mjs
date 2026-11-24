// Feature tag: put by the agent through the anonymous route (decision D3), or by the user.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'
import { FEATURE_WINDOW_MS } from '../lib/routes.js'

const PINK = '#ec4899'
const T0 = 1_800_000_000_000

function world() {
  const w = setup({
    missions: [
      { id: 'm-1', owner: ALICE.id, title: '[TSS-BACKEND] Add MCP endpoint to checkin a guest', agent_name: 'acme-backend.coder', status: 'running', started_at: 1 },
      { id: 'm-2', owner: ALICE.id, title: '[TSS-WEBSITE] website booking form final check', agent_name: 'acme-website.reviewer', status: 'running', started_at: 2 },
      { id: 'm-b', owner: BOB.id, title: 'Bob', agent_name: 'other.coder', status: 'running', started_at: 3 },
    ],
  })
  w.clock.at = T0
  return w
}

const start = (w, who, missionId, agent) =>
  w.emit(who, 'mission_started', { kind: 'mission_started', missionId, agent, at: T0, origin: { kind: 'user', id: who.id } })

// The agent calls without any session: the caller is undefined.
const agentCall = (w, body) => w.call(undefined, 'post', '/agent/feature', body)

test('reference examples: project, agent and the feature tag the agent puts', async () => {
  const w = world()
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  await start(w, ALICE, 'm-2', 'acme-website.reviewer')
  const r1 = await agentCall(w, { missionId: 'm-1', label: 'MCP for check-in' })
  const r2 = await agentCall(w, { missionId: 'm-2', label: 'Final booking checking' })
  assert.equal(r1.status, 200)
  assert.equal(r2.status, 200)
  assert.deepEqual(w.missionTagNames(ALICE, 'm-1'), ['Coder:rule', 'MCP for check-in:agent', 'TSS-BACKEND:rule'])
  assert.deepEqual(w.missionTagNames(ALICE, 'm-2'), ['Final booking checking:agent', 'Reviewer:rule', 'TSS-WEBSITE:rule'])
  const feature = w.store.missionTags(ALICE.id, 'm-1').find((t) => t.source === 'agent')
  assert.equal(feature.kind, 'feature')
  assert.equal(feature.color, PINK)
})

test('the answer to the anonymous caller names nothing of the account', async () => {
  const w = world()
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  const res = await agentCall(w, { missionId: 'm-1', label: 'MCP for check-in' })
  assert.deepEqual(res.body, { mission_id: 'm-1', feature: 'MCP for check-in' })
})

test('one feature tag per mission: the last call replaces the previous', async () => {
  const w = world()
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  await agentCall(w, { missionId: 'm-1', label: 'First idea' })
  await agentCall(w, { missionId: 'm-1', label: 'Better idea' })
  const features = w.store.missionTags(ALICE.id, 'm-1').filter((t) => t.kind === 'feature')
  assert.deepEqual(features.map((t) => t.name), ['Better idea'])
  // The replaced tag stays in the account (it may be on other missions).
  assert.ok(w.store.listTags(ALICE.id).some((t) => t.name === 'First idea'))
})

test('a mission the plugin did not see start, or that ended, or too old: 404', async () => {
  const w = world()
  assert.equal((await agentCall(w, { missionId: 'm-1', label: 'x' })).status, 404)
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  await w.emit(undefined, 'mission_complete', { kind: 'mission_complete', missionId: 'm-1', status: 'completed', exitCode: 0 })
  assert.equal((await agentCall(w, { missionId: 'm-1', label: 'x' })).status, 404)

  await start(w, ALICE, 'm-2', 'acme-website.reviewer')
  w.clock.at = T0 + FEATURE_WINDOW_MS + 1
  assert.equal((await agentCall(w, { missionId: 'm-2', label: 'x' })).status, 404)
  assert.equal(w.store.missionTags(ALICE.id, 'm-2').some((t) => t.kind === 'feature'), false)
})

test('a feature the user chose wins over the agent', async () => {
  const w = world()
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  await agentCall(w, { missionId: 'm-1', label: 'Agent idea' })
  const mine = await w.call(ALICE, 'post', '/missions/m-1/feature', { label: 'My own words' })
  assert.equal(mine.status, 200)
  assert.deepEqual(mine.body.tags.filter((t) => t.kind === 'feature').map((t) => `${t.name}:${t.source}`), ['My own words:user'])
  const res = await agentCall(w, { missionId: 'm-1', label: 'Agent again' })
  assert.equal(res.status, 409)
  assert.equal(res.body.error, 'feature_set_by_user')
  assert.deepEqual(
    w.store.missionTags(ALICE.id, 'm-1').filter((t) => t.kind === 'feature').map((t) => t.name),
    ['My own words'],
  )
})

test('the feature rule turned off: the agent route answers 409 and writes nothing', async () => {
  const w = world()
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  await w.call(ALICE, 'patch', '/rules/feature', { enabled: false })
  const res = await agentCall(w, { missionId: 'm-1', label: 'x' })
  assert.equal(res.status, 409)
  assert.equal(res.body.error, 'feature_rule_disabled')
  assert.equal(w.store.missionTags(ALICE.id, 'm-1').some((t) => t.kind === 'feature'), false)
})

test('the feature tag takes the colour of the account feature rule', async () => {
  const w = world()
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  await w.call(ALICE, 'patch', '/rules/feature', { color: '#AA00AA' })
  await agentCall(w, { missionId: 'm-1', label: 'Purple' })
  assert.equal(w.store.missionTags(ALICE.id, 'm-1').find((t) => t.kind === 'feature').color, '#aa00aa')
})

test('bad input: 400 without writing', async () => {
  const w = world()
  await start(w, ALICE, 'm-1', 'acme-backend.coder')
  for (const body of [
    { missionId: 'm-1' },
    { missionId: 'm-1', label: '   ' },
    { missionId: 'm-1', label: 'x'.repeat(49) },
    { missionId: 'm-1', label: 'line\u0007bell' },
    { missionId: '../m-1', label: 'x' },
    { missionId: 42, label: 'x' },
    { label: 'x' },
  ]) {
    assert.equal((await agentCall(w, body)).status, 400, JSON.stringify(body))
  }
  assert.equal((await w.call(undefined, 'post', '/agent/feature', 'not json')).status, 400)
  assert.equal(w.store.missionTags(ALICE.id, 'm-1').some((t) => t.kind === 'feature'), false)
})

test('the agent route writes in the owner account only', async () => {
  const w = world()
  await start(w, BOB, 'm-b', 'other.coder')
  await agentCall(w, { missionId: 'm-b', label: 'Bob feature' })
  assert.ok(w.missionTagNames(BOB, 'm-b').includes('Bob feature:agent'))
  assert.deepEqual(w.store.listTags(ALICE.id), [])
})

test('signed-in feature route: mission of another account 404, no account 401', async () => {
  const w = world()
  assert.equal((await w.call(BOB, 'post', '/missions/m-1/feature', { label: 'x' })).status, 404)
  assert.equal((await w.call(undefined, 'post', '/missions/m-1/feature', { label: 'x' })).status, 401)
  assert.equal((await w.call(ALICE, 'post', '/missions/m-1/feature', {})).status, 400)
  assert.deepEqual(w.store.listTags(BOB.id), [])
})
