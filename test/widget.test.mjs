import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../scripts/build.mjs'
import { buildListPath, toggleId, pruneIds, readableOn, targetPath, chatNavigationMode, sortTags } from '../src/logic.js'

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

// 2026-12-02: clicking a mission in the widget reloaded the whole page. The address now
// names the agent, so Timon's chat page can switch the conversation in place.
test('targetPath names the agent when the row knows it', () => {
  assert.equal(targetPath('missions', { id: 'm1', agent: 'lab coder' }), '/chat?agent=lab%20coder&mission=m1')
  assert.equal(targetPath('tasks', { id: 't', mission_id: 'm1', agent: 'a' }), '/chat?agent=a&mission=m1')
  assert.equal(targetPath('tasks', { id: 't', mission_id: null, agent: 'a' }), '/kanban')
  assert.equal(targetPath('missions', { id: 'm1', agent: null }), '/chat?mission=m1')
})

// 2026-12-03: a mission clicked on the cockpit shows in its agent-chat card (openChat, client API 22).
test('openMode: chat card only with the setting, the host function, an agent and a mission', async () => {
  const { openMode } = await import('../src/logic.js')
  const mission = { id: 'm1', agent: 'acme.coder' }
  assert.equal(openMode({ setting: true, available: true, tab: 'missions', item: mission }), 'chat-card')
  assert.equal(openMode({ setting: false, available: true, tab: 'missions', item: mission }), 'href', 'setting off')
  assert.equal(openMode({ setting: true, available: false, tab: 'missions', item: mission }), 'href', 'Timon < 22')
  assert.equal(openMode({ setting: true, available: true, tab: 'missions', item: { id: 'm1', agent: null } }), 'href', 'no agent')
  assert.equal(openMode({ setting: true, available: true, tab: 'missions', item: { id: 'm1', agent: '' } }), 'href', 'empty agent')
  assert.equal(openMode({ setting: true, available: true, tab: 'tasks', item: { id: 't', mission_id: 'm1', agent: 'a' } }), 'chat-card')
  assert.equal(openMode({ setting: true, available: true, tab: 'tasks', item: { id: 't', mission_id: null, agent: 'a' } }), 'href', 'task without mission: the board')
})

// 2026-12-02: same bug; a chat-to-chat move is a pushState, not a page load.
test('chatNavigationMode follows Timon: none, history from chat to chat, reload otherwise', () => {
  const here = 'http://localhost:3010/chat?agent=a&mission=m1'
  assert.equal(chatNavigationMode('/chat?agent=a&mission=m1', here), 'none')
  assert.equal(chatNavigationMode('/chat?agent=b&mission=m2', here), 'history')
  assert.equal(chatNavigationMode('/chat?agent=b&fresh=1', here), 'history')
  // Without an agent Timon's chat page shows a bare loading line: a full navigation instead.
  assert.equal(chatNavigationMode('/chat?mission=m2', here), 'reload')
  assert.equal(chatNavigationMode('/chat?agent=b&mission=m2', 'http://localhost:3010/kanban'), 'reload')
  assert.equal(chatNavigationMode('/kanban', here), 'reload')
  assert.equal(chatNavigationMode('http://other:1/chat?agent=b', here), 'reload')
  assert.equal(chatNavigationMode('/chat?agent=b', 'not a url'), 'reload')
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
  assert.deepEqual(f, { tags: ['a', 'b'], match: 'any', q: 'api', archived: 'show', agents: [] })
  assert.deepEqual(stateOfView(f), { selected: ['a', 'b'], match: 'any', text: 'api', archives: true, agents: [] })
  assert.equal(stateOfView({ archived: 'only' }).archives, true)
  assert.deepEqual(stateOfView(undefined), { selected: [], match: 'all', text: '', archives: false, agents: [] })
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

// UI rework (2026-11-24): palette of preset colours, tag pills on two lines with "+N".
test('PALETTE: 8 distinct #rrggbb colours, the rule defaults and the new-tag default among them, each named in en and fr', async () => {
  const { PALETTE, DEFAULT_NEW_COLOR } = await import('../src/logic.js')
  assert.equal(PALETTE.length, 8)
  assert.equal(new Set(PALETTE.map((p) => p.hex)).size, 8)
  for (const p of PALETTE) assert.match(p.hex, /^#[0-9a-f]{6}$/)
  for (const hex of ['#3b82f6', '#22c55e', '#ec4899', DEFAULT_NEW_COLOR]) assert.ok(PALETTE.some((p) => p.hex === hex), hex)
  const en = new Set(flatten(json('locales/en.json')))
  const fr = new Set(flatten(json('locales/fr.json')))
  for (const p of PALETTE) assert.ok(en.has(`palette.${p.name}`) && fr.has(`palette.${p.name}`), p.name)
})

test('normalizeHex accepts what a person types, refuses the rest', async () => {
  const { normalizeHex } = await import('../src/logic.js')
  assert.equal(normalizeHex('#ABCDEF'), '#abcdef')
  assert.equal(normalizeHex(' abcdef '), '#abcdef')
  assert.equal(normalizeHex('#f0a'), '#ff00aa')
  assert.equal(normalizeHex('#ff00a'), null)
  assert.equal(normalizeHex('red'), null)
  assert.equal(normalizeHex(undefined), null)
})

// Recette feedback (2026-11-27): the settings did not show which colour was chosen. The
// palette now draws a bubble of the current colour and checks the matching preset.
test('paletteState: the current colour and the preset it matches, any case', async () => {
  const { paletteState } = await import('../src/logic.js')
  assert.deepEqual(paletteState('#3b82f6'), { current: '#3b82f6', preset: 'blue' })
  assert.deepEqual(paletteState('#3B82F6'), { current: '#3b82f6', preset: 'blue' })
  assert.deepEqual(paletteState('#0ea5e9'), { current: '#0ea5e9', preset: null }, 'outside the palette: no preset')
  assert.deepEqual(paletteState('nope'), { current: null, preset: null })
})

test('tint: rgba of the tag colour, a theme token for an unreadable colour', async () => {
  const { tint } = await import('../src/logic.js')
  assert.equal(tint('#3b82f6', 0.15), 'rgba(59, 130, 246, 0.15)')
  assert.equal(tint('#fff', 1), 'rgba(255, 255, 255, 1)')
  assert.equal(tint('nope', 0.2), 'hsl(var(--muted))')
})

test('splitOverflow: first N shown, the rest counted', async () => {
  const { splitOverflow } = await import('../src/logic.js')
  assert.deepEqual(splitOverflow([1, 2, 3], 3), { shown: [1, 2, 3], rest: 0 })
  assert.deepEqual(splitOverflow([1, 2, 3, 4, 5], 3), { shown: [1, 2, 3], rest: 2 })
  assert.deepEqual(splitOverflow([1, 2], 0), { shown: [], rest: 2 })
  assert.deepEqual(splitOverflow([], 3), { shown: [], rest: 0 })
})

test('pillWidth grows with the name and is capped', async () => {
  const { pillWidth } = await import('../src/logic.js')
  assert.ok(pillWidth('ab') < pillWidth('abcdef'))
  assert.equal(pillWidth('x'.repeat(200)), 140)
  assert.equal(pillWidth(''), 22)
})

test('fitPills: everything on two lines when it fits, else room for "+N" on the last one', async () => {
  const { fitPills } = await import('../src/logic.js')
  // 224 px, gap 4: three 70 px pills per line (70+4+70+4+70 = 218).
  assert.equal(fitPills([70, 70, 70, 70, 70, 70], 224), 6)
  // A seventh pill does not fit: the second line keeps two pills and the "+N" chip (70+4+70+4+30 = 178).
  assert.equal(fitPills([70, 70, 70, 70, 70, 70, 70], 224), 5)
  assert.equal(fitPills([70, 70], 224, { lines: 1 }), 2)
  assert.equal(fitPills([100, 100, 100], 224, { lines: 1 }), 1)
  // A pill wider than the bar takes a line of its own, never more.
  assert.equal(fitPills([400, 400, 400], 224), 1)
  // Unknown width (first render, no ResizeObserver): show them all.
  assert.equal(fitPills([70, 70, 70], 0), 3)
  assert.equal(fitPills([], 224), 0)
})

// Bulk actions (2026-11-27): row selection with Shift+click ranges, the "all visible" box,
// tri-state tags over the selection, and the list patched in place from the bulk answer.
test('pickRange: a click toggles one row, Shift+click gives the whole range the new state', async () => {
  const { pickRange } = await import('../src/logic.js')
  const order = ['a', 'b', 'c', 'd', 'e']
  assert.deepEqual(pickRange(order, [], null, 'b', false), ['b'])
  assert.deepEqual(pickRange(order, ['b'], 'b', 'b', false), [])
  // Shift+click from b to d, either direction.
  assert.deepEqual(pickRange(order, ['b'], 'b', 'd', true), ['b', 'c', 'd'])
  assert.deepEqual(pickRange(order, ['d'], 'd', 'b', true), ['d', 'b', 'c'])
  // Shift+click on a picked row unpicks the range.
  assert.deepEqual(pickRange(order, ['a', 'b', 'c', 'd'], 'b', 'd', true), ['a'])
  // No anchor, or an anchor no longer listed: a plain toggle.
  assert.deepEqual(pickRange(order, [], null, 'c', true), ['c'])
  assert.deepEqual(pickRange(order, ['x'], 'x', 'c', true), ['x', 'c'])
})

test('visibleState and toggleVisible: the "every visible row" box', async () => {
  const { visibleState, toggleVisible } = await import('../src/logic.js')
  assert.equal(visibleState(['a', 'b'], []), false)
  assert.equal(visibleState(['a', 'b'], ['a']), 'mixed')
  assert.equal(visibleState(['a', 'b'], ['b', 'a']), true)
  assert.equal(visibleState([], []), false)
  assert.deepEqual(toggleVisible(['a', 'b'], ['a']), ['a', 'b'])
  assert.deepEqual(toggleVisible(['a', 'b'], []), ['a', 'b'])
  assert.deepEqual(toggleVisible(['a', 'b'], ['a', 'b', 'z']), ['z'])
})

test('tagState and bulkTagBody: a tag on every row is removed from all, else added to all', async () => {
  const { tagState, bulkTagBody } = await import('../src/logic.js')
  const rows = [{ tags: [{ id: 't1' }, { id: 't2' }] }, { tags: [{ id: 't1' }] }, { tags: [] }]
  assert.equal(tagState(rows.slice(0, 2), 't1'), true)
  assert.equal(tagState(rows, 't1'), 'mixed')
  assert.equal(tagState(rows, 't3'), false)
  assert.equal(tagState([], 't1'), false)
  assert.deepEqual(bulkTagBody(['m1', 'm2'], true, 't1'), { ids: ['m1', 'm2'], removeTagIds: ['t1'] })
  assert.deepEqual(bulkTagBody(['m1'], 'mixed', 't1'), { ids: ['m1'], addTagIds: ['t1'] })
  assert.deepEqual(bulkTagBody(['m1'], false, 't1'), { ids: ['m1'], addTagIds: ['t1'] })
})

test('bulkArchiveTo: unarchive only when every picked mission is archived', async () => {
  const { bulkArchiveTo } = await import('../src/logic.js')
  assert.equal(bulkArchiveTo([{ archived: true }, { archived: true }]), false)
  assert.equal(bulkArchiveTo([{ archived: true }, { archived: false }]), true)
  assert.equal(bulkArchiveTo([]), true)
})

test('applyBulk patches rows in place; archived rows leave when archives are hidden', async () => {
  const { applyBulk } = await import('../src/logic.js')
  const items = [
    { id: 'a', title: 'A', tags: [], archived: false },
    { id: 'b', title: 'B', tags: [], archived: false },
    { id: 'c', title: 'C', tags: [], archived: false },
  ]
  const tag = { id: 't', name: 'T' }
  const out = applyBulk(items, [{ id: 'a', tags: [tag], archived: true }, { id: 'b', tags: [tag] }], { hideArchived: true })
  assert.deepEqual(out.map((x) => x.id), ['b', 'c'])
  assert.deepEqual(out[0].tags, [tag])
  assert.equal(out[0].title, 'B')
  const shown = applyBulk(items, [{ id: 'a', tags: [], archived: true }], { hideArchived: false })
  assert.equal(shown[0].archived, true)
  assert.equal(items[0].archived, false, 'the input list is not mutated')
})

test('keepListed drops picked rows that left the list, and their anchor', async () => {
  const { keepListed, NO_SELECTION } = await import('../src/logic.js')
  const sel = { ids: ['a', 'b'], anchor: 'b' }
  assert.equal(keepListed(sel, [{ id: 'a' }, { id: 'b' }]), sel)
  assert.deepEqual(keepListed(sel, [{ id: 'a' }]), { ids: ['a'], anchor: null })
  assert.equal(keepListed(NO_SELECTION, []), NO_SELECTION)
})

// 2026-12-03: on the cockpit, a mission clicked in the widget shows in the agent-chat card
// (`openChat`, client API 22) instead of the chat page; on an older Timon, or when the card
// does not take it, the click still goes to /chat.
const CARD_MISSIONS = [{ id: 'm1', title: 'First chat', agent: 'acme.coder', parent_id: null, status: 'completed', started_at: 2, tags: [], archived: false }]
const CARD_TASKS = [
  { id: 't1', title: 'Running task', agent: 'acme.reviewer', status: 'IN_PROGRESS', type: 'review', mission_id: 'm9', tags: [] },
  { id: 't2', title: 'Pending task', agent: 'acme.coder', status: 'PENDING', type: 'code', mission_id: null, tags: [] },
]

async function mountWithOpenChat(rel, openChat) {
  const { mountWidget } = await import('./react-double.mjs')
  if (openChat) globalThis.__mtOpenChat = openChat
  try {
    return await mountWidget(rel, { missions: CARD_MISSIONS, tasks: CARD_TASKS })
  } finally {
    delete globalThis.__mtOpenChat
  }
}

async function clickRow(w, title) {
  const { find } = await import('./react-double.mjs')
  find(w.rt.tree, (x) => x.type === 'button' && x.props.title === title)[0].props.onClick()
  await w.settle()
}

const navigated = (w) => w.requests.filter((r) => r.method === 'NAVIGATE').map((r) => r.path)

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: a mission click goes to the chat card when openChat takes it`, async () => {
    const calls = []
    const w = await mountWithOpenChat(rel, (target) => (calls.push(target), true))
    try {
      await clickRow(w, 'First chat')
      assert.deepEqual(calls, [{ agent: 'acme.coder', missionId: 'm1' }])
      assert.deepEqual(navigated(w), [], 'the page stays where it is')
    } finally {
      w.dispose()
    }
  })

  test(`${rel}: openChat returning false or throwing falls back to the chat page`, async () => {
    for (const openChat of [() => false, () => undefined, () => { throw new Error('boom') }]) {
      const w = await mountWithOpenChat(rel, openChat)
      try {
        await clickRow(w, 'First chat')
        assert.deepEqual(navigated(w), ['/chat?agent=acme.coder&mission=m1'])
      } finally {
        w.dispose()
      }
    }
  })

  test(`${rel}: without openChat (Timon < 22) a mission click goes to the chat page`, async () => {
    const w = await mountWithOpenChat(rel, null)
    try {
      await clickRow(w, 'First chat')
      assert.deepEqual(navigated(w), ['/chat?agent=acme.coder&mission=m1'])
    } finally {
      w.dispose()
    }
  })

  test(`${rel}: the setting turned off keeps the chat page`, async () => {
    const { find } = await import('./react-double.mjs')
    const calls = []
    const w = await mountWithOpenChat(rel, (target) => (calls.push(target), true))
    try {
      const { byLabel } = await import('./react-double.mjs')
      byLabel(w.rt.tree, 'widget.settings')[0].props.onClick()
      w.rt.rerender()
      const toggle = find(w.rt.tree, (x) => x.type === 'Switch' && x.props['aria-label'] === 'open.chatCard')[0]
      assert.ok(toggle, 'the settings popover offers the switch')
      assert.equal(toggle.props.checked, true, 'on by default')
      toggle.props.onCheckedChange(false)
      await w.settle()
      await clickRow(w, 'First chat')
      assert.deepEqual(calls, [])
      assert.deepEqual(navigated(w), ['/chat?agent=acme.coder&mission=m1'])
    } finally {
      w.dispose()
    }
  })

  test(`${rel}: a task with a mission opens in the card, one without goes to the board`, async () => {
    const { find } = await import('./react-double.mjs')
    const calls = []
    const w = await mountWithOpenChat(rel, (target) => (calls.push(target), true))
    try {
      find(w.rt.tree, (x) => x.props.id === 'mission-tags-tab-tasks')[0].props.onClick()
      await w.settle()
      await clickRow(w, 'Running task')
      assert.deepEqual(calls, [{ agent: 'acme.reviewer', missionId: 'm9' }])
      await clickRow(w, 'Pending task')
      assert.equal(calls.length, 1, 'no mission: openChat is not called')
      assert.deepEqual(navigated(w), ['/kanban'])
    } finally {
      w.dispose()
    }
  })
}
