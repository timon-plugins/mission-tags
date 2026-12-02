// Asked on 2026-12-02: a right click on a mission of the widget offers the same actions as Timon's
// own Missions list (open here or in an island, rename, fork, copy the ids, pin, archive, delete,
// stop). The widget calls the very routes that list calls, with the person's session.
import test from 'node:test'
import assert from 'node:assert/strict'
import { find, byLabel, textOf, keyDown, mountWidget } from './react-double.mjs'

const MISSIONS = [
  { id: 'm-done', title: 'Done chat', agent: 'acme.coder', parent_id: null, session_id: 'sess-1234567890', status: 'completed', started_at: 2, tags: [], archived: false },
  { id: 'm-live', title: 'Live chat', agent: 'acme.assistant', parent_id: null, session_id: null, status: 'running', started_at: 1, tags: [], archived: false },
]
const rowOf = (tree, title) => find(tree, (x) => x.type === 'li' && find(x, (y) => y.props?.title === title).length)[0]
const menuOf = (tree) => find(tree, (x) => x.props?.role === 'menu')[0]
const entry = (tree, key) => find(menuOf(tree), (x) => x.props?.role === 'menuitem' && (textOf(x) === key || textOf(x).startsWith(`${key}sess`)))[0]
const popover = (tree) => find(tree, (x) => x.type === 'AnchoredPopover' && x.props.label === 'menu.title')[0]

function timonStub(log) {
  return (url, init) => {
    log.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.startsWith('/api/ui/missions?')) return { ok: true, status: 200, json: async () => ({ missions: [], pinned_missions: [{ id: 'm-done', pinned: true, pinned_at: 5 }] }) }
    if (url.endsWith('/fork')) return { ok: true, status: 200, json: async () => ({ missionId: 'm-fork' }) }
    if (url.endsWith('/purge') && url.includes('m-live')) return { ok: false, status: 409, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
}

async function rightClick(w, title) {
  const event = { clientX: 120, clientY: 80, preventDefault() { event.prevented = true } }
  rowOf(w.rt.tree, title).props.onContextMenu(event)
  await w.settle()
  return event
}

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: a right click on a mission opens Timon's menu at the pointer`, async () => {
    const log = []
    const w = await mountWidget(rel, { missions: MISSIONS, fetch: timonStub(log) })
    try {
      const event = await rightClick(w, 'Done chat')
      assert.equal(event.prevented, true, 'the browser menu does not open')
      assert.equal(popover(w.rt.tree).props.open, true)
      const anchor = popover(w.rt.tree).props.anchorRef.current
      assert.equal(anchor, null, 'the anchor is a ref (no DOM in the double)')
      assert.ok(find(w.rt.tree, (x) => x.type === 'span' && x.props.style?.position === 'fixed' && x.props.style.left === 120 && x.props.style.top === 80).length, 'anchored where the click happened')
      // The entries of Timon's menu, for a mission that is not running and is pinned.
      for (const key of ['menu.tags', 'menu.rename', 'menu.fork', 'menu.copyId', 'menu.copySession', 'menu.unpin', 'menu.archive', 'menu.delete']) assert.ok(entry(w.rt.tree, key), key)
      assert.equal(entry(w.rt.tree, 'menu.stop'), undefined, 'no Stop for a mission that is not running')
      for (const label of ['menu.openHere', 'menu.openRight', 'menu.openLeft']) assert.ok(byLabel(menuOf(w.rt.tree), label)[0], label)
      assert.ok(log.includes('GET /api/ui/missions?limit=1&pinned=1'), 'the pin state is read from Timon')
      // No portal of its own inside the popover (D19).
      assert.equal(find(popover(w.rt.tree), (x) => ['DropdownMenu', 'DropdownMenuContent'].includes(x.type)).length, 0)

      // A running mission offers Stop instead of Delete.
      await rightClick(w, 'Live chat')
      assert.ok(entry(w.rt.tree, 'menu.stop'))
      assert.equal(entry(w.rt.tree, 'menu.delete'), undefined)
      assert.equal(entry(w.rt.tree, 'menu.copySession'), undefined, 'no session yet, no entry')
      assert.ok(entry(w.rt.tree, 'menu.pin'), 'not pinned: Pin')
    } finally {
      w.dispose()
    }
  })

  test(`${rel}: each entry calls the route Timon's own menu calls`, async () => {
    const log = []
    const islands = []
    globalThis.__mtIsland = (content, opts) => (islands.push({ content, opts }), true)
    globalThis.__mtConfirm = async () => true
    const copied = []
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s) => copied.push(s) } }, configurable: true })
    const missions = MISSIONS.map((m) => ({ ...m }))
    const w = await mountWidget(rel, { missions, fetch: timonStub(log) })
    const since = () => log.splice(0).filter((l) => !l.startsWith('GET /api/ui/missions?'))
    try {
      // Open in an island, as Timon's list does.
      await rightClick(w, 'Done chat')
      byLabel(menuOf(w.rt.tree), 'menu.openRight')[0].props.onClick()
      await w.settle()
      assert.deepEqual(islands.at(-1), { content: { type: '@timon/missions:chat', params: { agent: 'acme.coder', missionId: 'm-done', fresh: false } }, opts: { edge: 'right' } })
      assert.equal(popover(w.rt.tree).props.open, false, 'the menu closes')
      await rightClick(w, 'Done chat')
      byLabel(menuOf(w.rt.tree), 'menu.openHere')[0].props.onClick()
      await w.settle()
      assert.equal(w.requests.at(-1).path, '/chat?agent=acme.coder&mission=m-done')

      // Rename in place: Enter saves through Timon, the row takes the new title.
      await rightClick(w, 'Done chat')
      entry(w.rt.tree, 'menu.rename').props.onClick()
      w.rt.rerender()
      const field = byLabel(menuOf(w.rt.tree), 'menu.renameLabel')[0]
      field.props.onChange({ target: { value: '  New   name ' } })
      w.rt.rerender()
      find(menuOf(w.rt.tree), (x) => x.type === 'form')[0].props.onSubmit({ preventDefault() {} })
      await w.settle()
      assert.deepEqual(since(), ['POST /api/ui/missions/m-done/title'])
      assert.ok(rowOf(w.rt.tree, 'New name'), 'the row shows the new name')
      missions[0].title = 'New name' // what Timon answers from now on

      // Fork: Timon's route, then the copy opens on the right.
      await rightClick(w, 'New name')
      entry(w.rt.tree, 'menu.fork').props.onClick()
      await w.settle()
      assert.deepEqual(since(), ['POST /api/ui/missions/m-done/fork'])
      assert.equal(islands.at(-1).content.params.missionId, 'm-fork')

      // Copy the ids.
      await rightClick(w, 'New name')
      entry(w.rt.tree, 'menu.copySession').props.onClick()
      await w.settle()
      await rightClick(w, 'New name')
      entry(w.rt.tree, 'menu.copyId').props.onClick()
      await w.settle()
      assert.deepEqual(copied, ['sess-1234567890', 'm-done'])

      // Unpin (it is pinned), then archive: the widget's archive and Timon's together.
      await rightClick(w, 'New name')
      entry(w.rt.tree, 'menu.unpin').props.onClick()
      await w.settle()
      assert.deepEqual(since(), ['POST /api/ui/missions/m-done/unpin'])
      await rightClick(w, 'New name')
      entry(w.rt.tree, 'menu.archive').props.onClick()
      await w.settle()
      assert.deepEqual(since(), ['POST /api/ui/missions/m-done/archive'])
      assert.ok(w.requests.some((r) => r.method === 'POST' && r.path === 'missions/m-done/archive'), "the widget's own archive too")

      // Delete, confirmed: Timon's purge, the row leaves.
      await rightClick(w, 'New name')
      entry(w.rt.tree, 'menu.delete').props.onClick()
      await w.settle()
      assert.deepEqual(since(), ['POST /api/ui/missions/m-done/purge'])
      assert.equal(rowOf(w.rt.tree, 'New name'), undefined)

      // Stop a running mission, confirmed: Timon's DELETE (it stops, deletes nothing).
      await rightClick(w, 'Live chat')
      entry(w.rt.tree, 'menu.stop').props.onClick()
      await w.settle()
      assert.deepEqual(since(), ['DELETE /api/ui/missions/m-live'])
    } finally {
      delete globalThis.__mtIsland
      w.dispose()
    }
  })

  test(`${rel}: a refused gesture says why; Shift+F10 opens the menu too; tasks have none`, async () => {
    const log = []
    globalThis.__mtConfirm = async () => false
    const w = await mountWidget(rel, { missions: MISSIONS, fetch: timonStub(log) })
    try {
      // Not confirmed: nothing is sent.
      await rightClick(w, 'Done chat')
      entry(w.rt.tree, 'menu.delete').props.onClick()
      await w.settle()
      assert.equal(log.some((l) => l.includes('/purge')), false)
      // Timon refuses (409): the notice line says so.
      globalThis.__mtConfirm = async () => true
      const live = { ...MISSIONS[1], status: 'completed' }
      await w.dispose()
      const w2 = await mountWidget(rel, { missions: [live], fetch: timonStub(log) })
      await rightClick(w2, 'Live chat')
      entry(w2.rt.tree, 'menu.delete').props.onClick()
      await w2.settle()
      assert.ok(find(w2.rt.tree, (x) => x.props?.role === 'status' && textOf(x) === 'menu.deleteRunning').length)
      // The keyboard opens it from the row.
      const button = find(rowOf(w2.rt.tree, 'Live chat'), (x) => x.type === 'button' && x.props.title === 'Live chat')[0]
      button.props.onKeyDown({ key: 'F10', shiftKey: true, preventDefault() {}, currentTarget: { getBoundingClientRect: () => ({ left: 10, bottom: 40 }) } })
      await w2.settle()
      assert.equal(popover(w2.rt.tree).props.open, true)
      keyDown(menuOf(w2.rt.tree), 'Escape')
      // Tasks: no mission menu.
      find(w2.rt.tree, (x) => x.props.id === 'mission-tags-tab-tasks')[0].props.onClick()
      await w2.settle()
      assert.equal(find(w2.rt.tree, (x) => x.type === 'li' && typeof x.props.onContextMenu === 'function').length, 0)
      w2.dispose()
    } finally {
      delete globalThis.__mtConfirm
    }
  })
}

// 2026-12-02: the right-click menu also tags a mission by hand.
const TAGS = [
  { id: 't1', name: 'alpha', color: '#3b82f6', kind: 'manual', mission_count: 1, task_count: 0 },
  { id: 't2', name: 'beta', color: '#22c55e', kind: 'manual', mission_count: 0, task_count: 0 },
]
const tagPanel = (tree) => find(tree, (x) => x.type === 'AnchoredPopover' && x.props.label === 'chat.tagTitle' && x.props.anchorRef === popover(tree).props.anchorRef)[0]
const tagLine = (tree, name) => find(tagPanel(tree), (x) => x.type === 'button' && x.props['aria-pressed'] !== undefined && textOf(x) === name)[0]

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: Tags… in the menu tags and untags that mission by hand`, async () => {
    const missions = [{ ...MISSIONS[0], tags: [TAGS[0]] }, { ...MISSIONS[1], tags: [] }]
    const w = await mountWidget(rel, { missions, tags: TAGS.map((x) => ({ ...x })), fetch: timonStub([]) })
    try {
      await rightClick(w, 'Done chat')
      entry(w.rt.tree, 'menu.tags').props.onClick()
      await w.settle()
      assert.equal(popover(w.rt.tree).props.open, false, 'the menu gives way to the panel')
      assert.equal(tagPanel(w.rt.tree).props.open, true, 'the tag panel opens where the click happened')
      assert.equal(tagLine(w.rt.tree, 'alpha').props['aria-pressed'], true, 'its tags are checked')
      assert.equal(tagLine(w.rt.tree, 'beta').props['aria-pressed'], false)

      tagLine(w.rt.tree, 'beta').props.onClick()
      await w.settle()
      assert.deepEqual(w.requests.filter((r) => r.path === 'missions/bulk').at(-1).body, { ids: ['m-done'], addTagIds: ['t2'] })
      assert.equal(tagLine(w.rt.tree, 'beta').props['aria-pressed'], true, 'the check follows')
      tagLine(w.rt.tree, 'alpha').props.onClick()
      await w.settle()
      assert.deepEqual(w.requests.filter((r) => r.path === 'missions/bulk').at(-1).body, { ids: ['m-done'], removeTagIds: ['t1'] })
      // The row shows its new tags; the other mission is untouched.
      const pills = find(rowOf(w.rt.tree, 'Done chat'), (x) => x.type === 'span' && x.props.title === 'beta')
      assert.equal(pills.length, 1)
      assert.deepEqual(missions[1].tags, [])

      // A new tag typed in the panel lands on that mission.
      const field = byLabel(tagPanel(w.rt.tree), 'chat.newName')[0]
      field.props.onChange({ target: { value: 'gamma' } })
      w.rt.rerender()
      find(tagPanel(w.rt.tree), (x) => x.type === 'form')[0].props.onSubmit({ preventDefault() {} })
      await w.settle()
      assert.deepEqual(w.requests.filter((r) => r.path === 'missions/bulk').at(-1).body, { ids: ['m-done'], addTagIds: ['t-new-3'] })
      assert.equal(tagLine(w.rt.tree, 'gamma').props['aria-pressed'], true)
    } finally {
      w.dispose()
    }
  })
}
