// Widget layout, as asked on 2026-12-02:
// - no header line of its own: archives, refresh and settings sit right of the views ("All", "+");
// - views, tabs, search and filters stay on top (sticky) while the list scrolls, and fold with an
//   arrow into a one-line summary of what narrows the list;
// - the Tags and Agents dropdowns show by default; the filter icon hides them;
// - each dropdown opens with a name search, focused, and Enter ticks the first match;
// - what is picked shows as pills, and a click on a pill removes it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { find, byLabel, ancestors, textOf, mountWidget } from './react-double.mjs'
import { matchOptions, filterSummary } from '../src/logic.js'

const TAGS = [
  { id: 't1', name: 'alpha', color: '#3b82f6', kind: 'manual', mission_count: 1, task_count: 0 },
  { id: 't2', name: 'Bêta', color: '#22c55e', kind: 'manual', mission_count: 1, task_count: 0 },
]
const MISSIONS = [
  { id: 'a', title: 'Alpha', agent: 'acme.coder', parent_id: null, started_at: 2, tags: [TAGS[0]] },
  { id: 'b', title: 'Both', agent: 'acme.assistant', parent_id: null, started_at: 1, tags: [TAGS[0], TAGS[1]] },
]
const lastList = (requests) => requests.filter((r) => r.path.startsWith('missions')).at(-1).path
const dropdown = (tree, title) => find(tree, (x) => x.type === 'button' && x.props['aria-haspopup'] === 'dialog' && x.props.title === title)[0]
const popover = (tree, label) => find(tree, (x) => x.type === 'AnchoredPopover' && x.props.label === label)[0]
const optionIn = (pop, name) => find(pop, (x) => x.type === 'button' && x.props['aria-pressed'] !== undefined && find(x, (y) => y.props?.title === name).length)[0]
const sticky = (tree) => find(tree, (x) => x.type === 'div' && x.props.style?.position === 'sticky')[0]
const viewsGroup = (tree) => find(tree, (x) => x.props.role === 'group' && x.props['aria-label'] === 'views.title')[0]

test('matchOptions: every word, any case, any accent', () => {
  const opts = [{ id: 1, name: 'Bêta test' }, { id: 2, name: 'alpha' }, { id: 3, name: 'acme.coder' }]
  assert.deepEqual(matchOptions(opts, '').map((o) => o.id), [1, 2, 3])
  assert.deepEqual(matchOptions(opts, 'BETA').map((o) => o.id), [1])
  assert.deepEqual(matchOptions(opts, ' te  bê ').map((o) => o.id), [1])
  assert.deepEqual(matchOptions(opts, 'coder').map((o) => o.id), [3])
  assert.deepEqual(matchOptions(opts, 'zz'), [])
})

test('filterSummary: the tab, then what narrows the list', () => {
  assert.deepEqual(filterSummary({ tab: 'Missions' }), ['Missions'])
  assert.deepEqual(
    filterSummary({ tab: 'Missions', q: ' programmation ', tags: ['a', 'b'], match: 'any', agents: ['x.coder'], archives: 'archives shown' }),
    ['Missions', '“programmation”', 'a, b (any)', 'x.coder', 'archives shown'],
  )
})

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: archives, refresh and settings sit right of the views; no header line`, async () => {
    const { rt, dispose, settle } = await mountWidget(rel, { missions: MISSIONS, tags: TAGS })
    try {
      const tile = find(rt.tree, (x) => x.type === 'Tile')[0]
      assert.equal(tile.props.title, undefined, 'no title line')
      assert.equal(tile.props.actions, undefined, 'no header actions')
      assert.equal(tile.props['aria-label'], 'widget.title', 'the widget keeps its name')
      const line = viewsGroup(rt.tree).parent
      for (const label of ['filter.showArchives', 'widget.refresh', 'widget.settings']) {
        const button = byLabel(rt.tree, label)[0]
        assert.ok(button, `${label} is drawn`)
        assert.ok(ancestors(button).includes(line), `${label} is on the views line`)
      }
      assert.ok(ancestors(byLabel(rt.tree, 'views.add')[0]).includes(line))
      // Everything above the list stays on top while it scrolls.
      for (const label of ['views.title', 'tabs.label', 'filter.search', 'filter.hide']) {
        assert.ok(ancestors(find(rt.tree, (x) => x.props['aria-label'] === label)[0]).includes(sticky(rt.tree)), `${label} is in the sticky block`)
      }
      assert.equal(ancestors(find(rt.tree, (x) => x.type === 'ul')[0]).includes(sticky(rt.tree)), false, 'the list scrolls under it')
      // Archives concern missions only.
      find(rt.tree, (x) => x.props.id === 'mission-tags-tab-tasks')[0].props.onClick()
      await settle()
      assert.equal(byLabel(rt.tree, 'filter.showArchives').length, 0)
    } finally {
      dispose()
    }
  })

  test(`${rel}: the dropdowns show by default, the filter icon hides them, the arrow folds into a summary`, async () => {
    const { rt, requests, dispose, settle } = await mountWidget(rel, { missions: MISSIONS, tags: TAGS, agents: ['acme.assistant', 'acme.coder'] })
    try {
      assert.ok(dropdown(rt.tree, 'filter.tags'), 'Tags shows by default')
      assert.ok(dropdown(rt.tree, 'filter.agentsLabel'), 'Agents shows by default')
      assert.equal(byLabel(rt.tree, 'filter.hide')[0].props['aria-expanded'], true)

      // Pick a tag and an agent, search a word.
      dropdown(rt.tree, 'filter.tags').props.onClick()
      rt.rerender()
      optionIn(popover(rt.tree, 'filter.tags'), 'alpha').props.onClick()
      await settle()
      dropdown(rt.tree, 'filter.agentsLabel').props.onClick()
      rt.rerender()
      optionIn(popover(rt.tree, 'filter.agentsLabel'), 'acme.coder').props.onClick()
      await settle()
      byLabel(rt.tree, 'filter.search')[0].props.onChange({ target: { value: 'api' } })
      await settle()
      await new Promise((r) => setTimeout(r, 300)) // the search waits for a pause in typing
      await settle()

      // The filter icon hides the dropdowns; the picked values stay as pills.
      byLabel(rt.tree, 'filter.hide')[0].props.onClick()
      rt.rerender()
      assert.equal(dropdown(rt.tree, 'filter.tags'), undefined)
      assert.equal(byLabel(rt.tree, 'filter.remove').length, 2)
      byLabel(rt.tree, 'filter.show')[0].props.onClick()
      rt.rerender()
      assert.ok(dropdown(rt.tree, 'filter.tags'))

      // The arrow folds the block into one line that sums it up, and opens it again.
      byLabel(rt.tree, 'filter.collapse')[0].props.onClick()
      rt.rerender()
      assert.equal(byLabel(rt.tree, 'filter.search').length, 0, 'the search folds')
      assert.equal(dropdown(rt.tree, 'filter.tags'), undefined, 'the dropdowns fold')
      assert.equal(byLabel(rt.tree, 'filter.remove').length, 0, 'the pills fold')
      const line = find(rt.tree, (x) => x.type === 'button' && x.props['aria-label'] === 'filter.summaryLabel')[0]
      assert.equal(textOf(line), 'tabs.missions · “api” · alpha · acme.coder')
      assert.ok(byLabel(rt.tree, 'widget.refresh')[0], 'the views line stays')
      assert.equal(lastList(requests), 'missions?tags=t1&match=all&q=api&archived=hide&agents=acme.coder', 'folding changes no filter')
      line.props.onClick()
      rt.rerender()
      assert.ok(byLabel(rt.tree, 'filter.search')[0])
    } finally {
      dispose()
    }
  })

  test(`${rel}: a dropdown opens on a focused name search; Enter ticks the first match; pills remove`, async () => {
    const { rt, requests, dispose, settle } = await mountWidget(rel, { missions: MISSIONS, tags: TAGS, agents: ['acme.assistant', 'acme.coder'] })
    try {
      dropdown(rt.tree, 'filter.tags').props.onClick()
      rt.rerender()
      const field = () => byLabel(popover(rt.tree, 'filter.tags'), 'filter.findIn')[0]
      assert.ok(field(), 'a search field at the top')
      assert.equal(field().props.autoFocus, true, 'focused as the list opens')
      assert.equal(find(popover(rt.tree, 'filter.tags'), (x) => x.type === 'Input' || x.type === 'button')[0], field(), 'first in the list')
      field().props.onChange({ target: { value: 'beta' } })
      rt.rerender()
      assert.equal(optionIn(popover(rt.tree, 'filter.tags'), 'alpha'), undefined, 'filtered by name')
      assert.ok(optionIn(popover(rt.tree, 'filter.tags'), 'Bêta'), 'accents ignored')
      field().props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} })
      await settle()
      assert.equal(lastList(requests), 'missions?tags=t2&match=all&archived=hide')
      field().props.onChange({ target: { value: 'zz' } })
      rt.rerender()
      assert.ok(find(popover(rt.tree, 'filter.tags'), (x) => textOf(x) === 'filter.noMatch').length)
      // Escape empties the field before it closes anything.
      let stopped = false
      field().props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() { stopped = true } })
      rt.rerender()
      assert.equal(stopped, true)
      assert.equal(field().props.value, '')
      // Reopening starts from an empty search.
      dropdown(rt.tree, 'filter.tags').props.onClick()
      dropdown(rt.tree, 'filter.tags').props.onClick()
      rt.rerender()
      assert.equal(field().props.value, '')

      // A click on a pill removes that value.
      byLabel(rt.tree, 'filter.remove')[0].props.onClick()
      await settle()
      assert.equal(lastList(requests), 'missions?archived=hide')
    } finally {
      dispose()
    }
  })
}
