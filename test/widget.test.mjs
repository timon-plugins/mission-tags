import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../scripts/build.mjs'
import { buildListPath, toggleId, pruneIds, readableOn, targetPath, sortTags } from '../src/logic.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const json = (p) => JSON.parse(read(p))

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  )
}

test('lib/client.js is the build of src/ and locales/', () => {
  assert.equal(read('lib/client.js'), build(), 'run `node scripts/build.mjs`')
})

test('built client has no relative import left (Timon serves that file alone)', () => {
  const imports = read('lib/client.js').match(/^import .* from '.*'$/gm) ?? []
  for (const line of imports) assert.match(line, /from '(react|@timon\/[a-z]+)'$/, line)
  assert.ok(!/with \{ type: 'json' \}/.test(read('lib/client.js')))
})

test('fr.json has no key en.json lacks, and every key the client reads exists in en', () => {
  const en = new Set(flatten(json('locales/en.json')))
  for (const key of flatten(json('locales/fr.json'))) assert.ok(en.has(key), `fr-only key ${key}`)
  const src = read('src/client.js')
  const used = [...src.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1])
  for (const key of used) assert.ok(en.has(key), `missing en key ${key}`)
  // Keys built from a variable.
  for (const k of ['missions', 'tasks']) assert.ok(en.has(`tabs.${k}`))
  for (const k of ['project', 'agent', 'feature']) {
    assert.ok(en.has(`rules.kind.${k}`) && en.has(`rules.help.${k}`))
    assert.ok(flatten(json('locales/fr.json')).includes(`rules.kind.${k}`))
  }
})

// Phase 6 (2026-11-24): the French file must be COMPLETE, not just free of extra keys,
// so a French user never sees an English fallback string.
test('fr.json translates every key of en.json', () => {
  const fr = new Set(flatten(json('locales/fr.json')))
  for (const key of flatten(json('locales/en.json'))) assert.ok(fr.has(key), `missing fr key ${key}`)
})

test('manifest keeps the widget slot', () => {
  const pkg = json('package.json')
  assert.deepEqual(pkg.timon.client.slots, ['cockpit.widget', 'chat.message.action'])
  assert.ok(pkg.files.includes('lib/'))
  assert.match(read('src/client.js'), /frame: 'none'/)
})

test('buildListPath', () => {
  assert.equal(buildListPath('missions'), 'missions?archived=hide')
  assert.equal(buildListPath('missions', { archives: true }), 'missions?archived=show')
  assert.equal(buildListPath('tasks', { archives: true }), 'tasks')
  assert.equal(
    buildListPath('missions', { tags: ['a', 'b'], match: 'any', q: ' x y ' }),
    'missions?tags=a%2Cb&match=any&q=x%20y&archived=hide',
  )
  assert.equal(buildListPath('tasks', { tags: ['a'], match: 'weird' }), 'tasks?tags=a&match=all')
})

test('toggleId, pruneIds', () => {
  assert.deepEqual(toggleId(['a'], 'b'), ['a', 'b'])
  assert.deepEqual(toggleId(['a', 'b'], 'a'), ['b'])
  const sel = ['a', 'b']
  assert.equal(pruneIds(sel, [{ id: 'a' }, { id: 'b' }]), sel)
  assert.deepEqual(pruneIds(sel, [{ id: 'b' }]), ['b'])
})

test('readableOn picks a readable text colour', () => {
  assert.equal(readableOn('#ffffff'), '#111111')
  assert.equal(readableOn('#000000'), '#ffffff')
  assert.equal(readableOn('#3b82f6'), '#ffffff')
  assert.equal(readableOn('#22c55e'), '#111111')
  assert.equal(readableOn('nope'), '#ffffff')
})

test('targetPath opens the mission, the task\'s mission, or the board', () => {
  assert.equal(targetPath('missions', { id: 'm 1' }), '/chat?mission=m%201')
  assert.equal(targetPath('tasks', { id: 't', mission_id: 'm1' }), '/chat?mission=m1')
  assert.equal(targetPath('tasks', { id: 't', mission_id: null }), '/kanban')
})

test('sortTags: most used first for the tab, then by name', () => {
  const tags = [
    { name: 'b', mission_count: 1, task_count: 5 },
    { name: 'a', mission_count: 1, task_count: 0 },
    { name: 'c', mission_count: 3, task_count: 0 },
  ]
  assert.deepEqual(sortTags(tags, 'missions').map((x) => x.name), ['c', 'a', 'b'])
  assert.deepEqual(sortTags(tags, 'tasks').map((x) => x.name), ['b', 'a', 'c'])
})

test('views: filter <-> widget state round trip, comparison, move, name check', async () => {
  const { viewFilterOf, stateOfView, sameFilter, moveId, validViewName } = await import('../src/logic.js')
  const f = viewFilterOf({ tags: ['a', 'b'], match: 'any', q: ' api ', archives: true })
  assert.deepEqual(f, { tags: ['a', 'b'], match: 'any', q: 'api', archived: 'show' })
  assert.deepEqual(stateOfView(f), { selected: ['a', 'b'], match: 'any', text: 'api', archives: true })
  assert.equal(stateOfView({ archived: 'only' }).archives, true)
  assert.deepEqual(stateOfView(undefined), { selected: [], match: 'all', text: '', archives: false })
  assert.ok(sameFilter(f, { tags: ['b', 'a'], match: 'any', q: 'api', archived: 'show' }))
  assert.ok(!sameFilter(f, { ...f, q: 'x' }))
  assert.deepEqual(moveId(['a', 'b', 'c'], 'c', -1), ['a', 'c', 'b'])
  assert.deepEqual(moveId(['a', 'b'], 'a', -1), ['a', 'b'])
  assert.deepEqual(moveId(['a', 'b'], 'zz', 1), ['a', 'b'])
  const views = [{ id: '1', name: 'Backend' }]
  assert.deepEqual(validViewName('  New  one ', views), { name: 'New one' })
  assert.equal(validViewName('', views).error, 'empty')
  assert.equal(validViewName('x'.repeat(65), views).error, 'long')
  assert.equal(validViewName('backend', views).error, 'exists')
  assert.equal(validViewName('backend', views, '1').name, 'backend')
})

test('validNewTag: trims, refuses empty, long and duplicate names (any case)', async () => {
  const { validNewTag } = await import('../src/logic.js')
  const tags = [{ name: 'Urgent' }]
  assert.deepEqual(validNewTag('  Release   plan ', tags), { name: 'Release plan' })
  assert.equal(validNewTag('   ', tags).error, 'empty')
  assert.equal(validNewTag('x'.repeat(49), tags).error, 'long')
  assert.equal(validNewTag('urgent', tags).error, 'exists')
})
