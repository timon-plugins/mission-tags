// Pure helpers of the tag management and data line of the widget (D17, 2026-11-27).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { exportFileName, mergeTargets, readExport } from '../src/logic.js'

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'))

test('exportFileName: mission-tags-YYYY-MM-DD.json in local time', () => {
  assert.equal(exportFileName(new Date(2026, 0, 5, 23, 59)), 'mission-tags-2026-01-05.json')
  assert.equal(exportFileName(new Date(2026, 10, 27)), 'mission-tags-2026-11-27.json')
  assert.match(exportFileName(), /^mission-tags-\d{4}-\d{2}-\d{2}\.json$/)
})

test('mergeTargets: every other tag, by name', () => {
  const tags = [{ id: 'b', name: 'beta' }, { id: 'a', name: 'Alpha' }, { id: 'c', name: 'gamma' }]
  assert.deepEqual(mergeTargets(tags, 'b').map((x) => x.id), ['a', 'c'])
  assert.deepEqual(mergeTargets(tags, null).map((x) => x.id), ['a', 'b', 'c'])
  assert.deepEqual(mergeTargets([{ id: 'a', name: 'x' }], 'a'), [])
})

test('readExport: a JSON object, anything else is null', () => {
  assert.deepEqual(readExport('{"format":"mission-tags/v1"}'), { format: 'mission-tags/v1' })
  assert.equal(readExport('not json'), null)
  assert.equal(readExport('[1,2]'), null)
  assert.equal(readExport('null'), null)
  assert.equal(readExport('"text"'), null)
})

test('the manage and data keys exist in en and fr alike', () => {
  for (const file of ['locales/en.json', 'locales/fr.json']) {
    const l = json(file)
    for (const k of ['title', 'count', 'countLabel', 'missions', 'tasks', 'rename', 'color', 'merge', 'mergeTitle', 'mergeBody', 'delete', 'deleteTitle', 'deleteBody']) {
      assert.equal(typeof l.manage[k], 'string', `${file} manage.${k}`)
    }
    for (const k of ['title', 'export', 'import', 'summary']) assert.equal(typeof l.data[k], 'string', `${file} data.${k}`)
    for (const k of ['file', 'format', 'large']) assert.equal(typeof l.data.error[k], 'string', `${file} data.error.${k}`)
  }
})
