// Asked on 2026-12-02: a button next to the views' "+" starts a new mission, as the pen of Timon's
// own Missions list does: "New mission with" lists the agents (orchestrator first, then by role),
// and the pick opens a blank conversation (/chat?agent=…&fresh=1). A single agent opens at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { find, byLabel, ancestors, textOf, mountWidget } from './react-double.mjs'
import { newMissionChoices, newMissionPath } from '../src/logic.js'

const AGENTS = [
  { name: 'acme.reviewer', project: 'acme', role: 'reviewer' },
  { name: 'acme.coder', project: 'acme', role: 'coder' },
  { name: 'acme.lead', project: 'acme', role: 'orchestrator' },
  { name: 'acme.temp', project: 'acme', role: 'coder', ephemeral: true },
  { name: 'beta.writer', project: 'beta', role: 'writer' },
  { name: 'solo', project: null, role: null },
]

test('newMissionChoices: by project, orchestrator first, then by role; temporary agents left out', () => {
  assert.deepEqual(newMissionChoices(AGENTS), [
    { project: 'acme', agents: [{ name: 'acme.lead', role: 'orchestrator' }, { name: 'acme.coder', role: 'coder' }, { name: 'acme.reviewer', role: 'reviewer' }] },
    { project: 'beta', agents: [{ name: 'beta.writer', role: 'writer' }] },
    { project: null, agents: [{ name: 'solo', role: null }] },
  ])
  assert.deepEqual(newMissionChoices(undefined), [])
  // An agent flagged orchestrator heads its project when none holds the role.
  assert.equal(newMissionChoices([{ name: 'b', project: 'p', role: 'coder' }, { name: 'a', project: 'p', role: 'x', orchestrator: true }])[0].agents[0].name, 'a')
})

test('newMissionPath opens a blank conversation with the agent', () => {
  assert.equal(newMissionPath('acme.coder'), '/chat?agent=acme.coder&fresh=1')
  assert.equal(newMissionPath('a b'), '/chat?agent=a%20b&fresh=1')
})

const stub = (agents) => (url) =>
  url === '/api/ui/agents' ? { ok: true, status: 200, json: async () => ({ agents }) } : { ok: true, status: 200, json: async () => ({}) }
const popover = (tree) => find(tree, (x) => x.type === 'AnchoredPopover' && x.props.label === 'newMission.with')[0]
const agentButton = (tree, name) => find(popover(tree), (x) => x.type === 'button' && x.props.title === name)[0]

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: the New mission button sits right after "+" and opens the agent list`, async () => {
    const w = await mountWidget(rel, { fetch: stub(AGENTS) })
    try {
      const button = byLabel(w.rt.tree, 'newMission.label')[0]
      assert.ok(button, 'drawn')
      const group = find(w.rt.tree, (x) => x.props.role === 'group' && x.props['aria-label'] === 'views.title')[0]
      const order = group.children.filter((c) => typeof c === 'object')
      const plus = order.findIndex((c) => c.props['aria-label'] === 'views.add')
      assert.ok(order[plus + 1] === button || ancestors(button).includes(order[plus + 1]), 'right after the "+"')

      await button.props.onClick()
      await w.settle()
      assert.equal(popover(w.rt.tree).props.open, true)
      assert.ok(w.fetched.some((f) => f.url === '/api/ui/agents'), "Timon's agents, with the person's session")
      const names = find(popover(w.rt.tree), (x) => x.type === 'button' && x.props.title).map((x) => x.props.title)
      assert.deepEqual(names, ['acme.lead', 'acme.coder', 'acme.reviewer', 'beta.writer', 'solo'])
      const field = byLabel(popover(w.rt.tree), 'newMission.find')[0]
      assert.equal(field.props.autoFocus, true)

      // Search, then Enter opens the first match.
      field.props.onChange({ target: { value: 'writ' } })
      w.rt.rerender()
      assert.deepEqual(find(popover(w.rt.tree), (x) => x.type === 'button' && x.props.title).map((x) => x.props.title), ['beta.writer'])
      byLabel(popover(w.rt.tree), 'newMission.find')[0].props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} })
      await w.settle()
      assert.equal(w.requests.at(-1).path, '/chat?agent=beta.writer&fresh=1')
      assert.equal(popover(w.rt.tree).props.open, false)

      // A click on an agent does the same.
      await byLabel(w.rt.tree, 'newMission.label')[0].props.onClick()
      await w.settle()
      agentButton(w.rt.tree, 'acme.coder').props.onClick()
      await w.settle()
      assert.equal(w.requests.at(-1).path, '/chat?agent=acme.coder&fresh=1')
    } finally {
      w.dispose()
    }
  })

  test(`${rel}: a single agent opens at once; a failed read says so`, async () => {
    const w = await mountWidget(rel, { fetch: stub([{ name: 'only.one', project: 'x', role: 'coder' }]) })
    try {
      await byLabel(w.rt.tree, 'newMission.label')[0].props.onClick()
      await w.settle()
      assert.equal(w.requests.at(-1).path, '/chat?agent=only.one&fresh=1')
      assert.equal(popover(w.rt.tree).props.open, false)
    } finally {
      w.dispose()
    }
    const w2 = await mountWidget(rel, { fetch: () => ({ ok: false, status: 500, json: async () => ({}) }) })
    try {
      await byLabel(w2.rt.tree, 'newMission.label')[0].props.onClick()
      await w2.settle()
      assert.ok(find(popover(w2.rt.tree), (x) => x.props.role === 'alert' && textOf(x) === 'newMission.failed').length)
    } finally {
      w2.dispose()
    }
  })
}
