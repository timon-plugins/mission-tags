// Regression (2026-11-24): src/client.js called createMissionStates / TagControl / ArchiveControl
// that were never defined, so activate() threw a ReferenceError and even the cockpit widget was lost.
// This loads the real bundle with minimal stand-ins for the host modules and runs apply().
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Kit components are plain strings here, so the test renderer below walks through them
// (popover and menu contents included) instead of stopping at a stub that returns null.
const KIT = [
  'Tile', 'Button', 'Input', 'Switch', 'Separator', 'AnchoredPopover', 'MessageActionButton',
  'DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuItem', 'DropdownMenuSeparator',
  'TooltipProvider', 'Tooltip', 'TooltipTrigger', 'TooltipContent',
]

const STUBS = {
  react: `
const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children })
const useState = (v) => {
  const init = typeof v === 'function' ? v() : v
  return [globalThis.__missionTagsSeed ? globalThis.__missionTagsSeed(init) : init, () => {}]
}
export default { createElement, Fragment: 'fragment', useState, useEffect() {}, useRef: (v) => ({ current: v }) }`,
  '@timon/ui': `
${KIT.map((name) => `export const ${name} = '${name}'`).join('\n')}
export const createTranslator = () => (key) => key
export const formatRelativeTime = () => '3 min'
export const openInIsland = (content, opts) => (globalThis.__mtIsland ? globalThis.__mtIsland(content, opts) : false)
export const confirmAction = async () => true
export const useChatMessage = () => ({ role: 'agent', missionId: 'm1' })`,
  '@timon/api': 'export default {}',
  '@timon/navigate': 'export const navigate = () => {}',
}

function stubDir(dir) {
  const urls = {}
  for (const [name, code] of Object.entries(STUBS)) {
    const file = join(dir, `stub-${name.replace(/\W/g, '_')}.mjs`)
    writeFileSync(file, code)
    urls[name] = pathToFileURL(file).href
  }
  return urls
}

function rewrite(source, urls) {
  return source.replace(/from '(react|@timon\/[a-z]+)'/g, (_, m) => `from '${urls[m] ?? `data:text/javascript,export default {}`}'`)
}

async function load(rel) {
  const dir = mkdtempSync(join(tmpdir(), 'mission-tags-load-'))
  try {
    const urls = stubDir(dir)
    for (const sub of ['src', 'locales', 'lib']) {
      mkdirSync(join(dir, sub), { recursive: true })
    }
    cpSync(join(root, 'locales'), join(dir, 'locales'), { recursive: true })
    cpSync(join(root, 'src/logic.js'), join(dir, 'src/logic.js'))
    const out = join(dir, rel)
    writeFileSync(out, rewrite(readFileSync(join(root, rel), 'utf8'), urls))
    return await import(pathToFileURL(out).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function runApply(mod) {
  const calls = []
  const ctx = {
    api: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    navigate: () => {},
    slots: { register: (entry, component) => (calls.push({ entry, component }), () => {}) },
  }
  const fn = mod.apply ?? mod.activate ?? mod.default
  assert.equal(typeof fn, 'function', 'client exports an entry point')
  const dispose = fn(ctx)
  return { calls, dispose }
}

for (const rel of ['lib/client.js', 'src/client.js']) {
  test(`${rel} activates and registers the widget and both chat buttons`, async () => {
    const { calls, dispose } = runApply(await load(rel))
    const slots = calls.map((c) => c.entry.slot)
    assert.deepEqual(slots, ['cockpit.widget', 'chat.message.action', 'chat.message.action'])
    for (const c of calls) assert.equal(typeof c.component, 'function')
    assert.equal(typeof dispose, 'function')
    dispose()
  })
}

// Regression (2026-11-24, UI rework): the load test above only proved apply() ran. This one
// renders every registered component down to host elements, so a name used in a render
// function but never imported or defined (the 943bd8d kind of bug) fails here too.
const SAMPLE = Array.from({ length: 6 }, (_, i) => ({
  id: `x${i}`,
  name: `tag number ${i}`,
  color: ['#3b82f6', '#22c55e', 'nope'][i % 3],
  mission_count: i + 1,
  task_count: 1,
  title: `[ACME] item ${i}`,
  agent: 'acme.coder',
  status: 'running',
  archived: i === 0,
  started_at: '2026-11-24T10:00:00Z',
  kind: ['project', 'agent', 'feature'][i % 3],
  enabled: true,
  filter: { tags: [], match: 'all', q: '', archived: 'hide' },
  tags: Array.from({ length: i }, (_, j) => ({ id: `t${j}`, name: `t${j}`, color: '#ec4899' })),
}))

function render(node, seen = { hosts: new Set(), labels: new Set(), count: 0 }) {
  if (Array.isArray(node)) {
    for (const n of node) render(n, seen)
    return seen
  }
  if (!node || typeof node !== 'object' || !('type' in node)) return seen
  seen.count++
  if (typeof node.type === 'function') {
    return render(node.type({ ...node.props, children: node.children }), seen)
  }
  seen.hosts.add(node.type)
  if (typeof node.props['aria-label'] === 'string') seen.labels.add(node.props['aria-label'])
  if (typeof node.props.label === 'string') seen.labels.add(node.props.label)
  for (const value of Object.values(node.props)) render(value, seen)
  return render(node.children, seen)
}

for (const rel of ['lib/client.js', 'src/client.js']) {
  test(`${rel} renders the widget, its popovers and both chat buttons`, async () => {
    // Every empty list starts full and the widget starts 'ready', so each branch is drawn.
    globalThis.__missionTagsSeed = (init) => (Array.isArray(init) && init.length === 0 ? SAMPLE : init === 'loading' ? 'ready' : init)
    try {
      const { calls, dispose } = runApply(await load(rel))
      for (const { component } of calls) {
        const seen = render({ type: component, props: { className: 'c', handle: { type: 'span', props: {}, children: [] } }, children: [] })
        assert.ok(seen.count > 1, 'renders something')
      }
      const widget = render({ type: calls[0].component, props: {}, children: [] })
      for (const host of ['Tile', 'TooltipProvider', 'Input', 'AnchoredPopover', 'DropdownMenuItem', 'Switch', 'li']) {
        assert.ok(widget.hosts.has(host), `widget renders ${host}`)
      }
      dispose()
    } finally {
      delete globalThis.__missionTagsSeed
    }
  })
}

// Bulk actions (2026-11-27): with rows picked, the selection bar takes the place of the tabs
// and search line, and the shared tag panel opens over the selection. Rendered through the
// same doubles: a component of the bar used but never defined fails here.
for (const rel of ['lib/client.js', 'src/client.js']) {
  test(`${rel} renders the selection bar and the bulk tag panel`, async () => {
    globalThis.__missionTagsSeed = (init) => {
      if (init && typeof init === 'object' && Array.isArray(init.ids)) return { ids: ['x1', 'x2'], anchor: 'x1' }
      if (Array.isArray(init) && init.length === 0) return SAMPLE
      return init === 'loading' ? 'ready' : init
    }
    try {
      const { calls, dispose } = runApply(await load(rel))
      const widget = render({ type: calls[0].component, props: {}, children: [] })
      for (const label of ['bulk.bar', 'bulk.tag', 'bulk.clear', 'bulk.selectAll', 'bulk.selectRow', 'bulk.tagTitle']) {
        assert.ok(widget.labels.has(label), `widget renders ${label}`)
      }
      // The search field gives way to the bar; the tabs stay in the header (2026-12-02).
      assert.ok(widget.labels.has('tabs.label'))
      assert.ok(!widget.labels.has('filter.search'))
      dispose()
    } finally {
      delete globalThis.__missionTagsSeed
    }
  })

  test(`${rel} without a selection keeps the tabs and search, and offers the row boxes`, async () => {
    globalThis.__missionTagsSeed = (init) => (Array.isArray(init) && init.length === 0 ? SAMPLE : init === 'loading' ? 'ready' : init)
    try {
      const { calls, dispose } = runApply(await load(rel))
      const widget = render({ type: calls[0].component, props: {}, children: [] })
      for (const label of ['tabs.label', 'filter.search', 'bulk.selectRow', 'bulk.selectAll']) assert.ok(widget.labels.has(label), label)
      assert.ok(!widget.labels.has('bulk.bar'))
      dispose()
    } finally {
      delete globalThis.__missionTagsSeed
    }
  })
}

/** Every `aria-label` drawn, through components, props and children. */
function labels(node, out = new Set()) {
  if (Array.isArray(node)) {
    for (const n of node) labels(n, out)
    return out
  }
  if (!node || typeof node !== 'object' || !('type' in node)) return out
  if (typeof node.type === 'function') return labels(node.type({ ...node.props, children: node.children }), out)
  if (typeof node.props['aria-label'] === 'string') out.add(node.props['aria-label'])
  for (const value of Object.values(node.props)) labels(value, out)
  return labels(node.children, out)
}

/** Every host element drawn (through components, props and children), with its parent. */
function hostsOf(node, parent = null, out = []) {
  if (Array.isArray(node)) {
    for (const n of node) hostsOf(n, parent, out)
    return out
  }
  if (!node || typeof node !== 'object' || !('type' in node)) return out
  if (typeof node.type === 'function') return hostsOf(node.type({ ...node.props, children: node.children }), parent, out)
  const host = { type: node.type, props: node.props, parent }
  out.push(host)
  for (const value of Object.values(node.props)) hostsOf(value, host, out)
  return hostsOf(node.children, host, out)
}

// Recette feedback (2026-11-27): in the settings one could not tell which colour was chosen,
// only its hex code. Every palette now starts with a bubble of the current colour, and the
// matching preset swatch carries a check mark on top of its ring.
for (const rel of ['lib/client.js', 'src/client.js']) {
  test(`${rel} palettes show the current colour as a bubble and check its preset`, async () => {
    globalThis.__missionTagsSeed = (init) => (Array.isArray(init) && init.length === 0 ? SAMPLE : init === 'loading' ? 'ready' : init)
    try {
      const { calls, dispose } = runApply(await load(rel))
      const all = hostsOf({ type: calls[0].component, props: {}, children: [] })
      // The rules use SAMPLE's colours: blue, green, and an unreadable one.
      const bubbles = all.filter((x) => x.props['aria-label'] === 'palette.current')
      assert.ok(bubbles.length >= 3, 'one bubble per rule palette')
      assert.ok(bubbles.every((b) => b.props.role === 'img' && b.props.title === 'palette.current'), 'bubble has a tooltip and a label')
      assert.ok(bubbles.some((b) => b.props.style.background === '#3b82f6'), 'bubble filled with the current colour')
      const checks = all.filter((x) => x.props['data-mtg-check'])
      assert.ok(checks.length >= 2, 'the presets of blue and green are checked')
      for (const c of checks) {
        assert.equal(c.parent.type, 'button')
        assert.equal(c.parent.props['aria-pressed'], true, 'a checked swatch is pressed')
      }
      const blue = all.filter((x) => x.type === 'button' && x.props['aria-label'] === 'palette.blue' && x.props['aria-pressed'])
      assert.ok(blue.length >= 1 && blue.every((b) => b.props.style.color === '#ffffff'), 'white check on blue (readableOn)')
      dispose()
    } finally {
      delete globalThis.__missionTagsSeed
    }
  })
}

// Tag management (D17, 2026-11-27): the settings popover renders the tag list with each
// inline editor open in turn (rename field, palette, merge list) and the Data line.
for (const rel of ['lib/client.js', 'src/client.js']) {
  test(`${rel} renders the tag manager in each of its modes and the data line`, async () => {
    try {
      const { calls, dispose } = runApply(await load(rel))
      for (const mode of ['rename', 'color', 'merge']) {
        // Every null state becomes "tag x1 open in <mode>": the manager draws that editor.
        globalThis.__missionTagsSeed = (init) =>
          Array.isArray(init) && init.length === 0 ? SAMPLE : init === 'loading' ? 'ready' : init === null ? { id: 'x1', mode, view: SAMPLE[0] } : init
        const seen = render({ type: calls[0].component, props: {}, children: [] })
        for (const host of ['DropdownMenuTrigger', 'Separator', 'input', 'Button']) assert.ok(seen.hosts.has(host), `${mode}: renders ${host}`)
        // The translator stub returns the key: the editor of that mode is drawn under its label.
        assert.ok(labels({ type: calls[0].component, props: {}, children: [] }).has(`manage.${mode}Label`), `${mode}: editor drawn`)
      }
      dispose()
    } finally {
      delete globalThis.__missionTagsSeed
    }
  })
}
