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

// Filters asked on 2026-12-02: folded by default behind a button; one multi-select dropdown for the
// tags and one for the agents; what is picked shows as pills, and a click on a pill removes it.
const TAGS = [
  { id: 't1', name: 'alpha', color: '#3b82f6', kind: 'manual', mission_count: 1, task_count: 0 },
  { id: 't2', name: 'beta', color: '#22c55e', kind: 'manual', mission_count: 1, task_count: 0 },
]
const TAGGED = [
  { id: 'a', title: 'Alpha', agent: 'acme.coder', parent_id: null, started_at: 2, tags: [TAGS[0]] },
  { id: 'b', title: 'Both', agent: 'acme.assistant', parent_id: null, started_at: 1, tags: [TAGS[0], TAGS[1]] },
]
const lastList = (requests) => requests.filter((r) => r.path.startsWith('missions')).at(-1).path
const dropdown = (tree, title) => find(tree, (x) => x.type === 'button' && x.props['aria-haspopup'] === 'dialog' && x.props.title === title)[0]
const popover = (tree, label) => find(tree, (x) => x.type === 'AnchoredPopover' && x.props.label === label)[0]
const optionIn = (pop, name) => find(pop, (x) => x.type === 'button' && x.props['aria-pressed'] !== undefined && find(x, (y) => y.props?.title === name).length)[0]

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: filters are folded by default, one dropdown each for tags and agents, pills remove`, async () => {
    const { rt, requests, dispose, settle } = await mountWidget(rel, { missions: TAGGED, tags: TAGS, agents: ['acme.assistant', 'acme.coder'] })
    try {
      const toggle = () => byLabel(rt.tree, 'filter.show')[0] ?? byLabel(rt.tree, 'filter.hide')[0]
      assert.equal(toggle().props['aria-expanded'], false)
      assert.equal(dropdown(rt.tree, 'filter.tags'), undefined, 'no tag dropdown while folded')
      assert.equal(find(rt.tree, (x) => x.props['aria-label'] === 'filter.tags' && x.props.role === 'group').length, 0, 'no tag bar any more')
      toggle().props.onClick()
      rt.rerender()
      assert.equal(toggle().props['aria-expanded'], true)

      // Tags: a multi-select dropdown.
      dropdown(rt.tree, 'filter.tags').props.onClick()
      rt.rerender()
      const tags = () => popover(rt.tree, 'filter.tags')
      optionIn(tags(), 'alpha').props.onClick()
      await settle()
      optionIn(tags(), 'beta').props.onClick()
      await settle()
      assert.equal(lastList(requests), 'missions?tags=t1%2Ct2&match=all&archived=hide')
      assert.equal(optionIn(tags(), 'alpha').props['aria-pressed'], true)

      // Agents: the same, in the missions tab.
      dropdown(rt.tree, 'filter.agentsLabel').props.onClick()
      rt.rerender()
      optionIn(popover(rt.tree, 'filter.agentsLabel'), 'acme.assistant').props.onClick()
      await settle()
      assert.equal(lastList(requests), 'missions?tags=t1%2Ct2&match=all&archived=hide&agents=acme.assistant')

      // Folding keeps the picked values on screen as pills, with the all / any switch.
      toggle().props.onClick()
      rt.rerender()
      assert.equal(dropdown(rt.tree, 'filter.tags'), undefined)
      const pills = byLabel(rt.tree, 'filter.remove')
      assert.equal(pills.length, 3, 'two tags and one agent')
      assert.ok(byLabel(rt.tree, 'filter.matchAllLabel')[0], 'the all / any switch shows with two tags')
      assert.equal(toggle().props['aria-pressed'], true, 'the filter button says filters are on')

      // A click on a pill removes that value.
      pills[0].props.onClick()
      await settle()
      assert.equal(lastList(requests), 'missions?tags=t2&match=all&archived=hide&agents=acme.assistant')
      byLabel(rt.tree, 'filter.remove').at(-1).props.onClick()
      await settle()
      assert.equal(lastList(requests), 'missions?tags=t2&match=all&archived=hide')
      byLabel(rt.tree, 'filter.remove')[0].props.onClick()
      await settle()
      assert.equal(lastList(requests), 'missions?archived=hide')
      assert.equal(byLabel(rt.tree, 'filter.remove').length, 0)
      assert.equal(toggle().props['aria-pressed'], false)
    } finally {
      dispose()
    }
  })
}
