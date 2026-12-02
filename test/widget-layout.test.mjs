// Widget layout asked on 2026-12-02: the header line held only the title, refresh and settings,
// mostly empty. The Missions / Tasks tabs now sit in the header, with the archives toggle next to
// refresh and settings; the body starts with the search.
import test from 'node:test'
import assert from 'node:assert/strict'
import { find, byLabel, ancestors, mountWidget } from './react-double.mjs'

const MISSIONS = [{ id: 'm1', title: 'One', agent: 'acme.coder', parent_id: null, status: 'completed', started_at: 1, tags: [] }]
const body = (tree) => find(tree, (x) => x.type === 'div' && typeof x.props.onKeyDown === 'function' && x.props.style?.padding === '2px 8px 8px')[0]
const inBody = (tree, node) => ancestors(node).includes(body(tree))

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: tabs, archives, refresh and settings share the header line`, async () => {
    const { rt, dispose, settle } = await mountWidget(rel, { missions: MISSIONS })
    try {
      const tile = find(rt.tree, (x) => x.type === 'Tile')[0]
      assert.equal(tile.props.title?.type?.name, 'Tabs', 'the tabs take the place of the title')
      assert.equal(tile.props['aria-label'], 'widget.title', 'the widget keeps its name')
      for (const label of ['filter.showArchives', 'widget.refresh', 'widget.settings']) {
        const button = byLabel(rt.tree, label)[0]
        assert.ok(button, `${label} is drawn`)
        assert.equal(inBody(rt.tree, button), false, `${label} sits in the header, not in the body`)
      }
      const tablist = find(rt.tree, (x) => x.props.role === 'tablist')[0]
      assert.equal(inBody(rt.tree, tablist), false)
      // The archives toggle concerns missions only.
      find(rt.tree, (x) => x.props.id === 'mission-tags-tab-tasks')[0].props.onClick()
      await settle()
      assert.equal(byLabel(rt.tree, 'filter.showArchives').length, 0)
      assert.ok(byLabel(rt.tree, 'widget.refresh')[0])
    } finally {
      dispose()
    }
  })
}
