// 2026-12-02: searching "programmation" did not find the conversation with an assistant about the
// programmation / calendrier / cahier journal triptych: the word was in the conversation, not in its
// title, and the search only read titles, agents and tags. GET /missions now also asks Timon's
// full-text index (ctx.missions.search, permission missions:transcript).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

function missions() {
  const recent = Array.from({ length: 5 }, (_, i) => ({
    id: `r${i}`, owner: ALICE.id, title: `Recent ${i}`, agent_name: 'acme.assistant', status: 'completed', started_at: 10_000 + i,
  }))
  return [
    ...recent,
    // Older than the recent window (limit=5 below), word only in the conversation.
    { id: 'triptych', owner: ALICE.id, title: 'Classe : outils de la rentrée', agent_name: 'acme.ziggy', status: 'completed', started_at: 100,
      transcript: 'On relie la programmation, le calendrier et le cahier journal.' },
    { id: 'bob', owner: BOB.id, title: 'Bob', agent_name: 'other.coder', status: 'completed', started_at: 200, transcript: 'programmation de Bob' },
  ]
}

test('search finds a conversation by what was said in it, even outside the recent window', async () => {
  const { call } = setup({ missions: missions() })
  const res = await call(ALICE, 'get', '/missions?q=programmation&limit=5')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.missions.map((m) => m.id), ['triptych'])
  assert.equal(res.body.missions[0].match, '…«programmation»…')
  // Title matches carry no snippet.
  const byTitle = await call(ALICE, 'get', '/missions?q=recent%201&limit=5')
  assert.deepEqual(byTitle.body.missions.map((m) => m.id), ['r1'])
  assert.equal('match' in byTitle.body.missions[0], false)
})

test('content search combines with tags, agents and archives', async () => {
  const { call } = setup({ missions: missions() })
  const tag = (await call(ALICE, 'post', '/tags', { name: 'école', color: '#3b82f6' })).body.tag.id
  assert.deepEqual((await call(ALICE, 'get', `/missions?q=programmation&tags=${tag}`)).body.missions, [])
  await call(ALICE, 'put', '/missions/triptych/tags', { tagIds: [tag] })
  assert.deepEqual((await call(ALICE, 'get', `/missions?q=programmation&tags=${tag}`)).body.missions.map((m) => m.id), ['triptych'])
  assert.deepEqual((await call(ALICE, 'get', '/missions?q=programmation&agents=acme.other')).body.missions, [])
  await call(ALICE, 'post', '/missions/triptych/archive')
  assert.deepEqual((await call(ALICE, 'get', '/missions?q=programmation')).body.missions, [])
  assert.deepEqual((await call(ALICE, 'get', '/missions?q=programmation&archived=show')).body.missions.map((m) => m.id), ['triptych'])
})

test('without the transcript permission, search falls back to titles, agents and tags', async () => {
  const w = setup({ missions: missions() })
  w.missions.searchError = Object.assign(new Error('missing missions:transcript'), { name: 'PluginPermissionError' })
  const res = await w.call(ALICE, 'get', '/missions?q=programmation')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body.missions, [])
  assert.deepEqual((await w.call(ALICE, 'get', '/missions?q=recent%202')).body.missions.map((m) => m.id), ['r2'])
})

test('another account\'s conversations never come back', async () => {
  const { call } = setup({ missions: missions() })
  assert.deepEqual((await call(BOB, 'get', '/missions?q=programmation')).body.missions.map((m) => m.id), ['bob'])
  assert.equal(JSON.stringify((await call(ALICE, 'get', '/missions?q=programmation')).body).includes('Bob'), false)
})
