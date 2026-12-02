// 2026-12-02: opening a mission from the widget reset its filter (tab, search, agents…):
// Timon remounts the widget when the mission lives in another project's workspace, or
// reloads the page. The filter on screen is now kept for the browser tab.
// Same day: a running mission gets the dot and halo of Timon's Missions rail.
// Same day: a click (left or right) on a row left no trace; the row of the mission on
// screen, and the one whose menu is open, now has its own background.
import test from 'node:test'
import assert from 'node:assert/strict'
import { find, byLabel, mountWidget } from './react-double.mjs'

const MISSIONS = [
  { id: 'm1', title: 'First chat', agent: 'acme.coder', parent_id: null, status: 'completed', started_at: 2, tags: [], archived: false },
  { id: 'm2', title: 'Second chat', agent: 'acme.assistant', parent_id: null, status: 'running', started_at: 1, tags: [], archived: false },
]
const rowOf = (tree, title) => find(tree, (x) => x.type === 'li' && find(x, (y) => y.props?.title === title).length)[0]
const openButton = (tree, title) => find(rowOf(tree, title), (x) => x.type === 'button' && x.props.title === title)[0]

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) }
}

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: the filter survives the widget being mounted again`, async () => {
    globalThis.sessionStorage = memoryStorage()
    try {
      const first = await mountWidget(rel, { missions: MISSIONS })
      byLabel(first.rt.tree, 'filter.search')[0].props.onChange({ target: { value: 'second' } })
      find(first.rt.tree, (x) => x.props.id === 'mission-tags-tab-tasks')[0].props.onClick()
      await first.settle()
      first.dispose()

      const again = await mountWidget(rel, { missions: MISSIONS })
      try {
        assert.equal(byLabel(again.rt.tree, 'filter.search')[0].props.value, 'second')
        assert.equal(find(again.rt.tree, (x) => x.props.id === 'mission-tags-tab-tasks')[0].props['aria-selected'], true)
        assert.ok(again.requests.some((r) => r.path.startsWith('tasks?') && r.path.includes('q=second')), 'the list is read with the kept filter')
      } finally {
        again.dispose()
      }
    } finally {
      delete globalThis.sessionStorage
    }
  })

  test(`${rel}: a clicked or right-clicked row shows it`, async () => {
    const w = await mountWidget(rel, { missions: MISSIONS })
    try {
      assert.equal(rowOf(w.rt.tree, 'First chat').props['data-active'], undefined)
      openButton(w.rt.tree, 'First chat').props.onClick()
      await w.settle()
      const first = rowOf(w.rt.tree, 'First chat')
      assert.equal(first.props['data-active'], 'true', 'the mission opened is highlighted')
      assert.ok(first.props.style.background, 'with its own background')
      assert.equal(rowOf(w.rt.tree, 'Second chat').props['data-active'], undefined)

      const event = { clientX: 1, clientY: 1, preventDefault() {} }
      rowOf(w.rt.tree, 'Second chat').props.onContextMenu(event)
      await w.settle()
      assert.equal(rowOf(w.rt.tree, 'Second chat').props['data-active'], 'true', 'the row whose menu is open is highlighted')
    } finally {
      w.dispose()
    }
  })

  test(`${rel}: a running mission shows a pulsing dot`, async () => {
    const w = await mountWidget(rel, { missions: MISSIONS })
    try {
      assert.equal(byLabel(rowOf(w.rt.tree, 'Second chat'), 'list.working').length, 1, 'running: the dot')
      assert.equal(find(rowOf(w.rt.tree, 'Second chat'), (x) => x.props.className === 'mtg-ping').length, 1, 'with its halo')
      assert.equal(byLabel(rowOf(w.rt.tree, 'First chat'), 'list.working').length, 0, 'done: no dot')
    } finally {
      w.dispose()
    }
  })
}
