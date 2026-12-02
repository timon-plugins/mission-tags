// Missions tab: agent filter and grouping by main chat (added 2026-12-02).
// Server side: `GET /missions` exposes `parent_id` and the `agents` offered by the picker,
// filters by `agents`, combined with tags, search, archives and saved views.
// Client side: the pure helpers that group rows under the chat that launched them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'
import { buildListPath, viewFilterOf, stateOfView, sameFilter, agentOptions, groupByMainChat, visibleRows } from '../src/logic.js'

/** A main chat, a delegation from it, a sub-delegation, a Kanban task's mission, and unrelated ones. */
function family() {
  return [
    { id: 'chat', owner: ALICE.id, title: 'Main chat', agent_name: 'acme.assistant', status: 'completed', started_at: 1000 },
    { id: 'sub', owner: ALICE.id, title: '[ACME] Delegated fix', agent_name: 'acme.coder', parent_mission_id: 'chat', status: 'completed', started_at: 2000 },
    { id: 'subsub', owner: ALICE.id, title: '[ACME] Review of the fix', agent_name: 'acme.reviewer', parent_mission_id: 'sub', status: 'completed', started_at: 3000 },
    { id: 'task', owner: ALICE.id, title: '[ACME] Kanban task', agent_name: 'acme.coder', parent_mission_id: 'chat', status: 'running', started_at: 4000 },
    { id: 'alone', owner: ALICE.id, title: 'Other chat', agent_name: 'acme.assistant', status: 'completed', started_at: 5000 },
    { id: 'orphan', owner: ALICE.id, title: 'Launched from a hidden chat', agent_name: 'acme.coder', parent_mission_id: 'gone', status: 'completed', started_at: 6000 },
    { id: 'bob', owner: BOB.id, title: 'Bob chat', agent_name: 'other.coder', status: 'completed', started_at: 7000 },
  ]
}

const ids = (res) => res.body.missions.map((m) => m.id)

test('GET /missions gives each mission the chat that launched it, and the agents it lists', async () => {
  const { call } = setup({ missions: family() })
  const res = await call(ALICE, 'get', '/missions')
  assert.equal(res.status, 200)
  const parent = Object.fromEntries(res.body.missions.map((m) => [m.id, m.parent_id]))
  assert.deepEqual(parent, { orphan: 'gone', alone: null, task: 'chat', subsub: 'sub', sub: 'chat', chat: null })
  // Another account's agents never reach the picker.
  assert.deepEqual(res.body.agents, ['acme.assistant', 'acme.coder', 'acme.reviewer'])
})

test('agents filter keeps the missions of the picked agents, several at once', async () => {
  const { call } = setup({ missions: family() })
  let res = await call(ALICE, 'get', '/missions?agents=acme.coder')
  assert.deepEqual(ids(res), ['orphan', 'task', 'sub'])
  // The picker still offers every agent the other filters keep.
  assert.deepEqual(res.body.agents, ['acme.assistant', 'acme.coder', 'acme.reviewer'])
  assert.deepEqual(res.body.filter.agents, ['acme.coder'])
  res = await call(ALICE, 'get', `/missions?agents=${encodeURIComponent('acme.reviewer, acme.assistant')}`)
  assert.deepEqual(ids(res), ['alone', 'subsub', 'chat'])
  // An agent of another account matches nothing.
  assert.deepEqual(ids(await call(ALICE, 'get', '/missions?agents=other.coder')), [])
})

test('agents filter combines with tags, search and archives', async () => {
  const { call } = setup({ missions: family() })
  const tag = (await call(ALICE, 'post', '/tags', { name: 'urgent', color: '#ef4444' })).body.tag.id
  for (const id of ['sub', 'chat', 'alone']) await call(ALICE, 'put', `/missions/${id}/tags`, { tagIds: [tag] })
  assert.deepEqual(ids(await call(ALICE, 'get', `/missions?tags=${tag}&agents=acme.coder`)), ['sub'])
  assert.deepEqual(ids(await call(ALICE, 'get', '/missions?q=kanban&agents=acme.coder')), ['task'])
  await call(ALICE, 'post', '/missions/orphan/archive')
  assert.deepEqual(ids(await call(ALICE, 'get', '/missions?agents=acme.coder')), ['task', 'sub'])
  assert.deepEqual(ids(await call(ALICE, 'get', '/missions?agents=acme.coder&archived=show')), ['orphan', 'task', 'sub'])
  assert.deepEqual(ids(await call(ALICE, 'get', '/missions?agents=acme.coder&archived=only')), ['orphan'])
  // The picker offers the agents of what tags and search keep.
  assert.deepEqual((await call(ALICE, 'get', `/missions?tags=${tag}`)).body.agents, ['acme.assistant', 'acme.coder'])
})

test('a view keeps its agents, and applying it filters by them', async () => {
  const { call } = setup({ missions: family() })
  const made = await call(ALICE, 'post', '/views', { name: 'Coders', filter: { agents: ['acme.coder', ' acme.coder '], archived: 'hide' } })
  assert.equal(made.status, 201)
  assert.deepEqual(made.body.view.filter, { tags: [], match: 'all', q: '', archived: 'hide', agents: ['acme.coder'] })
  const listed = (await call(ALICE, 'get', '/views')).body.views.find((v) => v.id === made.body.view.id)
  assert.deepEqual(listed.filter.agents, ['acme.coder'])
  assert.deepEqual(ids(await call(ALICE, 'get', `/missions?view=${made.body.view.id}`)), ['orphan', 'task', 'sub'])
  // What the request states wins over the view.
  assert.deepEqual(ids(await call(ALICE, 'get', `/missions?view=${made.body.view.id}&agents=acme.reviewer`)), ['subsub'])
  // A view saved before the agent filter existed reads as "every agent".
  const old = await call(ALICE, 'post', '/views', { name: 'Old', filter: { archived: 'hide' } })
  assert.deepEqual(old.body.view.filter.agents, [])
})

test('agents filter refuses what is not a list of names', async () => {
  const { call } = setup({ missions: family() })
  assert.equal((await call(ALICE, 'post', '/views', { name: 'Bad', filter: { agents: 'acme.coder' } })).status, 201) // a string reads as one name
  assert.equal((await call(ALICE, 'post', '/views', { name: 'Worse', filter: { agents: [3] } })).status, 400)
  assert.equal((await call(ALICE, 'post', '/views', { name: 'Long', filter: { agents: ['x'.repeat(201)] } })).status, 400)
  const many = Array.from({ length: 51 }, (_, i) => `a${i}`).join(',')
  assert.equal((await call(ALICE, 'get', `/missions?agents=${many}`)).status, 400)
})

test('buildListPath and view filters carry the agents (missions only)', () => {
  assert.equal(buildListPath('missions', { agents: ['a.coder', 'b x'] }), 'missions?archived=hide&agents=a.coder%2Cb%20x')
  assert.equal(buildListPath('tasks', { agents: ['a.coder'] }), 'tasks')
  const f = viewFilterOf({ agents: ['a', 'b'] })
  assert.deepEqual(f.agents, ['a', 'b'])
  assert.deepEqual(stateOfView(f).agents, ['a', 'b'])
  assert.deepEqual(stateOfView({ agents: ['a', 3] }).agents, ['a'])
  assert.ok(sameFilter(f, { ...f, agents: ['b', 'a'] }))
  assert.ok(!sameFilter(f, { ...f, agents: ['a'] }))
  // A view without agents equals the empty filter.
  assert.ok(sameFilter({ archived: 'hide' }, viewFilterOf({})))
})

test('agentOptions: the answer\'s agents plus the picked ones, sorted, once', () => {
  assert.deepEqual(agentOptions(['b', 'a'], ['c', 'a']), ['a', 'b', 'c'])
  assert.deepEqual(agentOptions(undefined, []), [])
})

test('groupByMainChat puts every launched mission under its highest listed ancestor', () => {
  const rows = [
    { id: 'orphan', parent_id: 'gone' },
    { id: 'alone', parent_id: null },
    { id: 'task', parent_id: 'chat' },
    { id: 'subsub', parent_id: 'sub' },
    { id: 'sub', parent_id: 'chat' },
    { id: 'chat', parent_id: null },
  ]
  const groups = groupByMainChat(rows)
  assert.deepEqual(groups.map((g) => [g.item.id, g.children.map((c) => c.id)]), [['orphan', []], ['alone', []], ['chat', ['task', 'subsub', 'sub']]])
  // An intermediate filtered out: the sub-delegation heads its own group.
  assert.deepEqual(groupByMainChat(rows.filter((r) => r.id !== 'sub')).map((g) => g.item.id), ['orphan', 'alone', 'subsub', 'chat'])
  // A loop in the data never hangs.
  const loop = groupByMainChat([{ id: 'x', parent_id: 'y' }, { id: 'y', parent_id: 'x' }])
  assert.deepEqual(loop.map((g) => [g.item.id, g.children.length]), [['x', 0], ['y', 0]])
})

test('visibleRows shows a group\'s children only when it is expanded', () => {
  const groups = groupByMainChat([{ id: 'sub', parent_id: 'chat' }, { id: 'chat' }, { id: 'other' }])
  assert.deepEqual(visibleRows(groups, []).map((r) => [r.item.id, r.depth, r.count]), [['chat', 0, 1], ['other', 0, 0]])
  assert.deepEqual(visibleRows(groups, ['chat']).map((r) => [r.item.id, r.depth, r.count]), [['chat', 0, 1], ['sub', 1, 0], ['other', 0, 0]])
})

// ---------------------------------------------------------------- the widget itself

import { createRuntime, textOf, find, byLabel, load } from './react-double.mjs'

const MISSIONS = [
  { id: 'task', title: 'Kanban task', agent: 'acme.coder', parent_id: 'chat', started_at: 4000, tags: [] },
  { id: 'sub', title: 'Delegated fix', agent: 'acme.coder', parent_id: 'chat', started_at: 2000, tags: [] },
  { id: 'chat', title: 'Main chat', agent: 'acme.assistant', parent_id: null, started_at: 1000, tags: [] },
  { id: 'alone', title: 'Other chat', agent: 'acme.assistant', parent_id: null, started_at: 500, tags: [] },
]

async function mountWidget(rel) {
  const rt = createRuntime()
  const mod = await load(rel, rt)
  const requests = []
  const ctx = {
    api: async (path, init) => {
      requests.push({ method: init?.method ?? 'GET', path, body: init?.body ? JSON.parse(init.body) : undefined })
      let body = {}
      if (path === 'tags') body = { tags: [] }
      else if (path === 'rules') body = { rules: [] }
      else if (path === 'views' && !init?.method) body = { views: [] }
      else if (path === 'views') body = { view: { id: 'v1', name: 'Coders', filter: JSON.parse(init.body).filter } }
      else if (path.startsWith('missions')) {
        const picked = new URLSearchParams(path.split('?')[1] ?? '').get('agents')?.split(',') ?? []
        body = { missions: MISSIONS.filter((m) => !picked.length || picked.includes(m.agent)), agents: ['acme.assistant', 'acme.coder'] }
      }
      return { ok: true, status: 200, json: async () => body }
    },
    navigate: () => {},
    slots: { register: (entry, component) => (registered.push({ entry, component }), () => {}) },
  }
  const registered = []
  const dispose = mod.apply(ctx)
  const widget = registered.find((r) => r.entry.slot === 'cockpit.widget').component
  rt.mount({ type: widget, props: {}, children: [] })
  await rt.flush()
  return { rt, requests, dispose }
}

const rowTitles = (tree) => find(tree, (x) => x.type === 'li').map((li) => find(li, (x) => x.type === 'button' && typeof x.props.title === 'string' && !x.props['aria-label'])[0]?.props.title)

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: launched missions are folded under their main chat, with a count that unfolds them`, async () => {
    const { rt, dispose } = await mountWidget(rel)
    try {
      assert.deepEqual(rowTitles(rt.tree), ['Main chat', 'Other chat'])
      const toggle = byLabel(rt.tree, 'group.show')
      assert.equal(toggle.length, 1, 'only the chat that launched missions has a toggle')
      assert.equal(textOf(toggle[0]), '2')
      assert.equal(toggle[0].props['aria-expanded'], false)
      toggle[0].props.onClick()
      rt.rerender()
      assert.deepEqual(rowTitles(rt.tree), ['Main chat', 'Kanban task', 'Delegated fix', 'Other chat'])
      assert.equal(byLabel(rt.tree, 'group.hide')[0].props['aria-expanded'], true)
      // "Select all" picks what is on screen; folding drops the hidden rows from the selection.
      byLabel(rt.tree, 'bulk.selectAll')[0].props.onClick()
      rt.rerender()
      assert.equal(find(rt.tree, (x) => x.props.role === 'checkbox' && x.props['aria-checked'] === true).length, 5)
      byLabel(rt.tree, 'bulk.clear')[0].props.onClick()
      rt.rerender()
      byLabel(rt.tree, 'group.hide')[0].props.onClick()
      rt.rerender()
      assert.deepEqual(rowTitles(rt.tree), ['Main chat', 'Other chat'])
    } finally {
      dispose()
    }
  })

  test(`${rel}: the agent picker filters the list, several agents at once, and a view saves them`, async () => {
    const { rt, requests, dispose } = await mountWidget(rel)
    // A gesture re-renders, the effect sends the request, then its answer is drawn.
    const settle = async () => {
      rt.rerender()
      await rt.flush()
    }
    try {
      const chip = () => find(rt.tree, (x) => x.type === 'button' && x.props['aria-haspopup'] === 'dialog' && String(x.props['aria-label']).startsWith('filter.agents'))[0]
      assert.ok(chip(), 'the agent picker sits in the missions tab')
      chip().props.onClick()
      rt.rerender()
      const popover = () => find(rt.tree, (x) => x.type === 'AnchoredPopover' && x.props.label === 'filter.agentsLabel')[0]
      const option = (name) => find(popover(), (x) => x.type === 'button' && textOf(x) === name)[0]
      assert.ok(option('acme.assistant') && option('acme.coder'), 'every agent of the answer is offered')
      option('acme.coder').props.onClick()
      await settle()
      assert.equal(requests.filter((r) => r.path.startsWith('missions')).at(-1).path, 'missions?archived=hide&agents=acme.coder')
      assert.equal(option('acme.coder').props['aria-pressed'], true)
      // Parents filtered out: the launched missions head their own rows.
      assert.deepEqual(rowTitles(rt.tree), ['Kanban task', 'Delegated fix'])
      option('acme.assistant').props.onClick()
      await settle()
      assert.equal(requests.filter((r) => r.path.startsWith('missions')).at(-1).path, 'missions?archived=hide&agents=acme.coder%2Cacme.assistant')
      assert.equal(textOf(chip()).includes('filter.agentCount'), true)

      // Saving a view stores the agents.
      byLabel(rt.tree, 'views.add')[0].props.onClick()
      rt.rerender()
      const field = byLabel(rt.tree, 'views.name')[0]
      field.props.onChange({ target: { value: 'Coders' } })
      rt.rerender()
      find(rt.tree, (x) => x.type === 'form')[0].props.onSubmit({ preventDefault() {} })
      await settle()
      const saved = requests.find((r) => r.method === 'POST' && r.path === 'views')
      assert.deepEqual(saved.body.filter.agents, ['acme.coder', 'acme.assistant'])

      // "All" clears the agents too.
      byLabel(rt.tree, 'views.allLabel')[0].props.onClick()
      await settle()
      assert.equal(requests.filter((r) => r.path.startsWith('missions')).at(-1).path, 'missions?archived=hide')
      // The tasks tab has no agent picker.
      find(rt.tree, (x) => x.props.id === 'mission-tags-tab-tasks')[0].props.onClick()
      await settle()
      assert.equal(chip(), undefined)
    } finally {
      dispose()
    }
  })
}
