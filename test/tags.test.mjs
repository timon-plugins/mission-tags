import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE } from './helpers.mjs'

test('creates, lists, renames, recolours and deletes a tag', async () => {
  const { call } = setup()
  const created = await call(ALICE, 'post', '/tags', { name: '  Urgent   fix ', color: '#FF0000' })
  assert.equal(created.status, 201)
  assert.deepEqual(
    { name: created.body.tag.name, color: created.body.tag.color, kind: created.body.tag.kind },
    { name: 'Urgent fix', color: '#ff0000', kind: 'manual' },
  )
  const id = created.body.tag.id

  const listed = await call(ALICE, 'get', '/tags')
  assert.equal(listed.status, 200)
  assert.equal(listed.body.tags.length, 1)
  assert.equal(listed.body.tags[0].mission_count, 0)

  const renamed = await call(ALICE, 'patch', `/tags/${id}`, { name: 'Hotfix', color: '#00aa00' })
  assert.equal(renamed.status, 200)
  assert.equal(renamed.body.tag.name, 'Hotfix')
  assert.equal(renamed.body.tag.color, '#00aa00')

  const deleted = await call(ALICE, 'delete', `/tags/${id}`)
  assert.equal(deleted.status, 204)
  assert.equal((await call(ALICE, 'get', '/tags')).body.tags.length, 0)
  assert.equal((await call(ALICE, 'delete', `/tags/${id}`)).status, 404)
})

test('accepts the auto-tagging kinds and refuses an unknown one', async () => {
  const { call } = setup()
  const ok = await call(ALICE, 'post', '/tags', { name: 'ACME-BACKEND', color: '#3b82f6', kind: 'project' })
  assert.equal(ok.status, 201)
  assert.equal(ok.body.tag.kind, 'project')
  const bad = await call(ALICE, 'post', '/tags', { name: 'X', color: '#3b82f6', kind: 'secret' })
  assert.equal(bad.status, 400)
})

test('refuses a duplicate name, whatever its case', async () => {
  const { call } = setup()
  await call(ALICE, 'post', '/tags', { name: 'Coder', color: '#22c55e' })
  const dup = await call(ALICE, 'post', '/tags', { name: 'coder', color: '#22c55e' })
  assert.equal(dup.status, 409)
  assert.equal(dup.body.error, 'conflict')

  const other = await call(ALICE, 'post', '/tags', { name: 'Reviewer', color: '#22c55e' })
  const clash = await call(ALICE, 'patch', `/tags/${other.body.tag.id}`, { name: 'CODER' })
  assert.equal(clash.status, 409)
})

test('validates name and colour', async () => {
  const { call } = setup()
  for (const body of [
    { name: '', color: '#ffffff' },
    { name: '   ', color: '#ffffff' },
    { name: 'x'.repeat(49), color: '#ffffff' },
    { name: 'tab\u0007bell', color: '#ffffff' },
    { name: 'ok', color: 'red' },
    { name: 'ok', color: '#fff' },
    { name: 'ok' },
    { color: '#ffffff' },
  ]) {
    const res = await call(ALICE, 'post', '/tags', body)
    assert.equal(res.status, 400, JSON.stringify(body))
    assert.equal(res.body.error, 'invalid')
  }
  const t = await call(ALICE, 'post', '/tags', { name: 'ok', color: '#ffffff' })
  assert.equal((await call(ALICE, 'patch', `/tags/${t.body.tag.id}`, {})).status, 400)
  assert.equal((await call(ALICE, 'patch', '/tags/nope', { color: '#000000' })).status, 404)
})

test('deleting a tag removes it from the missions that carried it', async () => {
  const { call } = setup({ missions: [{ id: 'm1', owner: ALICE.id, title: 'a', agent_name: 'acme.coder', started_at: 1 }] })
  const t = await call(ALICE, 'post', '/tags', { name: 'gone', color: '#123456' })
  await call(ALICE, 'put', '/missions/m1/tags', { tagIds: [t.body.tag.id] })
  assert.equal((await call(ALICE, 'get', '/tags')).body.tags[0].mission_count, 1)
  await call(ALICE, 'delete', `/tags/${t.body.tag.id}`)
  const list = await call(ALICE, 'get', '/missions')
  assert.deepEqual(list.body.missions[0].tags, [])
})
