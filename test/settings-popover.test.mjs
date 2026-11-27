// 2026-11-27 : le menu « … » des tags dans le popover de l'engrenage s'ouvrait sous le popover
// (z-50 < z-60) et un clic dessus aurait fermé le popover ; rien ne se passait.
//
// The doubles of client-load.test.mjs keep no state, so they could not open anything. This
// file loads the real client with a small stateful React double (useState, useRef, useEffect,
// re-render on change, unmount) and drives the widget like a person: gear, then a tag's "…".
// Kit components stay plain strings; those that render into a portal of their own are listed
// in PORTALS and must never sit inside an AnchoredPopover, whose outside-press handler would
// close it on any click there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const KIT = [
  'Tile', 'Button', 'Input', 'Switch', 'Separator', 'AnchoredPopover', 'MessageActionButton',
  'DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuItem', 'DropdownMenuSeparator',
  'TooltipProvider', 'Tooltip', 'TooltipTrigger', 'TooltipContent',
]
// Kit parts that open a portal on <body> (Tooltip excepted: never clicked, see the brief).
const PORTALS = new Set(['DropdownMenu', 'DropdownMenuContent', 'AnchoredPopover'])

// ---------------------------------------------------------------- stateful React double

function createRuntime() {
  const instances = new Map()
  let current = null
  let hook = 0
  let dirty = false
  let effects = []
  let visited = new Set()
  let rootElement = null
  let tree = null

  const slot = (init) => {
    const i = hook++
    if (!(i in current.hooks)) current.hooks[i] = init()
    return current.hooks[i]
  }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: 'fragment',
    useState(init) {
      const inst = current
      const s = slot(() => ({ value: typeof init === 'function' ? init() : init }))
      const set = (v) => {
        if (instances.get(inst.key) !== inst) return // unmounted: a no-op, as in React 18
        const next = typeof v === 'function' ? v(s.value) : v
        if (!Object.is(next, s.value)) {
          s.value = next
          dirty = true
        }
      }
      return [s.value, set]
    },
    useRef: (v) => slot(() => ({ current: v })),
    useEffect(fn, deps) {
      const s = slot(() => ({ deps: undefined, cleanup: null, fresh: true }))
      const changed = s.fresh || !deps || deps.some((d, j) => !Object.is(d, s.deps[j]))
      s.fresh = false
      if (!changed) return
      s.deps = deps
      effects.push(() => {
        if (typeof s.cleanup === 'function') s.cleanup()
        s.cleanup = fn()
      })
    },
  }

  const isElement = (v) => v && typeof v === 'object' && 'type' in v && 'props' in v
  function walk(node, path, parent, out) {
    if (Array.isArray(node)) {
      node.forEach((n, i) => walk(n, `${path}.${n?.props?.key ?? i}`, parent, out))
      return out
    }
    if (node === null || node === undefined || node === false || node === true) return out
    if (!isElement(node)) {
      out.push(String(node))
      return out
    }
    if (typeof node.type === 'function') {
      const key = `${path}:${node.type.name}`
      let inst = instances.get(key)
      if (!inst) instances.set(key, (inst = { key, hooks: [] }))
      visited.add(key)
      const saved = [current, hook]
      current = inst
      hook = 0
      const rendered = node.type({ ...node.props, children: node.children })
      ;[current, hook] = saved
      return walk(rendered, `${key}>`, parent, out)
    }
    const host = { type: node.type, props: node.props, parent, children: [] }
    out.push(host)
    // Elements handed through props (Tile's `actions`, `handle`) are drawn by the host.
    for (const [name, value] of Object.entries(node.props)) {
      if (isElement(value) || (Array.isArray(value) && value.some(isElement))) walk(value, `${path}@${name}`, host, host.children)
    }
    // A closed AnchoredPopover draws nothing: its content unmounts, as in Timon.
    if (node.type !== 'AnchoredPopover' || node.props.open) walk(node.children, `${path}/`, host, host.children)
    return out
  }
  function renderOnce() {
    visited = new Set()
    effects = []
    dirty = false
    tree = { type: 'root', props: {}, parent: null, children: [] }
    walk(rootElement, 'r', tree, tree.children)
    for (const [key, inst] of instances) {
      if (visited.has(key)) continue
      for (const h of inst.hooks) if (typeof h?.cleanup === 'function') h.cleanup()
      instances.delete(key)
    }
    for (const run of effects) run()
  }
  function rerender() {
    let n = 0
    do {
      renderOnce()
      if (++n > 30) throw new Error('render loop')
    } while (dirty)
    return tree
  }
  return {
    React,
    mount(element) {
      rootElement = element
      return rerender()
    },
    rerender,
    get tree() {
      return tree
    },
    async flush() {
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
      return rerender()
    },
  }
}

// ---------------------------------------------------------------- tree helpers

function* hosts(node) {
  if (!node || typeof node !== 'object') return
  yield node
  for (const c of node.children) yield* hosts(c)
}
const textOf = (node) => (typeof node === 'string' ? node : node.children.map(textOf).join(''))
const find = (node, pred) => [...hosts(node)].filter((x) => typeof x === 'object' && pred(x))
const byLabel = (node, label) => find(node, (x) => x.props['aria-label'] === label)
const ancestors = (node) => {
  const out = []
  for (let p = node.parent; p; p = p.parent) out.push(p)
  return out
}
/** The tag panel's actions: an element whose own text is the label and that can be clicked. */
const action = (node, text) => find(node, (x) => textOf(x) === text && (typeof x.props.onClick === 'function' || typeof x.props.onSelect === 'function'))[0]
const settingsPopover = (tree) => find(tree, (x) => x.type === 'AnchoredPopover' && x.props.label === 'rules.title')[0]
/** A key press bubbling from `target` up through the React handlers of its ancestors. */
function keyDown(target, key) {
  const event = { key, defaultPrevented: false, stopped: false, target: null }
  event.preventDefault = () => (event.defaultPrevented = true)
  event.stopPropagation = () => (event.stopped = true)
  for (let n = target; n && !event.stopped; n = n.parent) n.props?.onKeyDown?.(event)
  return event
}

// ---------------------------------------------------------------- loading the client

const TAGS = [
  { id: 'x1', name: 'alpha', color: '#3b82f6', kind: 'manual', mission_count: 2, task_count: 0 },
  { id: 'x2', name: 'beta', color: '#22c55e', kind: 'manual', mission_count: 1, task_count: 1 },
  { id: 'x3', name: 'gamma', color: '#ec4899', kind: 'manual', mission_count: 0, task_count: 0 },
]
const RULES = ['project', 'agent', 'feature'].map((kind) => ({ kind, color: '#3b82f6', enabled: true }))

async function load(rel, runtime) {
  const dir = mkdtempSync(join(tmpdir(), 'mission-tags-popover-'))
  try {
    const stubs = {
      react: 'export default globalThis.__mtReact',
      '@timon/ui': `
${KIT.map((name) => `export const ${name} = '${name}'`).join('\n')}
export const createTranslator = () => (key) => key
export const formatRelativeTime = () => '3 min'
export const confirmAction = (o) => globalThis.__mtConfirm(o)
export const useChatMessage = () => ({ role: 'agent', missionId: 'm1' })`,
    }
    const urls = {}
    for (const [name, code] of Object.entries(stubs)) {
      const file = join(dir, `stub-${name.replace(/\W/g, '_')}.mjs`)
      writeFileSync(file, code)
      urls[name] = pathToFileURL(file).href
    }
    for (const sub of ['src', 'locales', 'lib']) mkdirSync(join(dir, sub), { recursive: true })
    cpSync(join(root, 'locales'), join(dir, 'locales'), { recursive: true })
    cpSync(join(root, 'src/logic.js'), join(dir, 'src/logic.js'))
    const out = join(dir, rel)
    const source = readFileSync(join(root, rel), 'utf8').replace(/from '(react|@timon\/[a-z]+)'/g, (_, m) => `from '${urls[m] ?? 'data:text/javascript,export default {}'}'`)
    writeFileSync(out, source)
    globalThis.__mtReact = runtime.React
    return await import(pathToFileURL(out).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function openSettings(rel) {
  const rt = createRuntime()
  const mod = await load(rel, rt)
  const requests = []
  const ctx = {
    api: async (path, init) => {
      requests.push(`${init?.method ?? 'GET'} ${path}`)
      const body = path === 'tags' ? { tags: TAGS } : path === 'rules' ? { rules: RULES } : path === 'views' ? { views: [] } : path.startsWith('missions') ? { missions: [] } : {}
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
  const gear = byLabel(rt.tree, 'widget.settings')[0]
  assert.ok(gear, 'the gear button is drawn')
  gear.props.onClick()
  rt.rerender()
  const popover = settingsPopover(rt.tree)
  assert.equal(popover?.props.open, true, 'the gear opens the settings popover')
  return { rt, requests, dispose }
}

/** No kit part with a portal of its own is drawn inside an AnchoredPopover. */
function assertNoNestedPortal(tree) {
  for (const node of find(tree, (x) => PORTALS.has(x.type))) {
    const inside = ancestors(node).find((a) => a.type === 'AnchoredPopover')
    assert.equal(inside, undefined, `${node.type} is drawn inside the AnchoredPopover "${inside?.props.label}": its portal opens under the popover (z-50 < z-60) and a press on it closes the popover`)
  }
}

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: a tag's "…" in the settings popover opens its actions inside the popover`, async () => {
    const { rt, dispose } = await openSettings(rel)
    try {
      const more = byLabel(settingsPopover(rt.tree), 'manage.menu')
      assert.equal(more.length, TAGS.length, 'one "…" per tag')
      // A menu trigger opens through Radix, not onClick: the double draws its content anyway.
      more[0].props.onClick?.()
      rt.rerender()

      // (a) nothing with a portal of its own under any popover
      assertNoNestedPortal(rt.tree)

      // (b) the four actions are in the popover's own subtree and clickable
      assert.equal(typeof more[0].props.onClick, 'function', '"…" opens the actions on its own click')
      const popover = settingsPopover(rt.tree)
      assert.equal(byLabel(popover, 'manage.menu')[0].props['aria-expanded'], true, '"…" says it is expanded')
      for (const key of ['manage.rename', 'manage.color', 'manage.merge', 'manage.delete']) {
        const button = action(popover, key)
        assert.ok(button, `${key} is drawn inside the popover`)
        assert.equal(typeof button.props.onClick, 'function', `${key} is clickable`)
      }
      action(popover, 'manage.rename').props.onClick()
      rt.rerender()
      const field = byLabel(settingsPopover(rt.tree), 'manage.renameLabel')
      assert.equal(field.length, 1, 'Rename shows the field')
      assert.equal(settingsPopover(rt.tree).props.open, true, 'the popover is still open')
    } finally {
      dispose()
    }
  })

  test(`${rel}: one action row at a time, "…" again closes it, Escape closes the row and not the popover`, async () => {
    const { rt, dispose } = await openSettings(rel)
    try {
      const menus = () => byLabel(settingsPopover(rt.tree), 'manage.menu')
      const rows = () => find(settingsPopover(rt.tree), (x) => textOf(x) === 'manage.rename' && typeof x.props.onClick === 'function').length
      menus()[0].props.onClick()
      rt.rerender()
      assert.equal(rows(), 1)
      menus()[1].props.onClick()
      rt.rerender()
      assert.equal(rows(), 1, 'opening a second row closes the first')
      assert.deepEqual(menus().map((m) => m.props['aria-expanded']), [false, true, false])
      menus()[1].props.onClick()
      rt.rerender()
      assert.equal(rows(), 0, '"…" again closes the row')

      // Escape on an action: the row closes, the event stops there (the popover stays open).
      menus()[0].props.onClick()
      rt.rerender()
      let ev = keyDown(action(settingsPopover(rt.tree), 'manage.color'), 'Escape')
      rt.rerender()
      assert.equal(ev.stopped, true, 'Escape in the row does not reach the popover')
      assert.equal(rows(), 0)
      assert.equal(settingsPopover(rt.tree).props.open, true)

      // Escape in the rename field: same.
      menus()[0].props.onClick()
      rt.rerender()
      action(settingsPopover(rt.tree), 'manage.rename').props.onClick()
      rt.rerender()
      ev = keyDown(byLabel(settingsPopover(rt.tree), 'manage.renameLabel')[0], 'Escape')
      rt.rerender()
      assert.equal(ev.stopped, true, 'Escape in the field does not reach the popover')
      assert.equal(byLabel(settingsPopover(rt.tree), 'manage.renameLabel').length, 0)
      assert.equal(rows(), 0)

      // With no row open, Escape on "…" is left to the popover (a second Escape closes it).
      ev = keyDown(menus()[0], 'Escape')
      assert.equal(ev.stopped, false)
    } finally {
      dispose()
    }
  })

  test(`${rel}: a confirmed delete or merge goes through even when the popover closed meanwhile`, async () => {
    const { rt, requests, dispose } = await openSettings(rel)
    try {
      for (const gesture of ['delete', 'merge']) {
        let answer
        globalThis.__mtConfirm = () => new Promise((resolve) => (answer = resolve))
        if (!settingsPopover(rt.tree).props.open) {
          byLabel(rt.tree, 'widget.settings')[0].props.onClick()
          rt.rerender()
        }
        byLabel(settingsPopover(rt.tree), 'manage.menu')[0].props.onClick()
        rt.rerender()
        if (gesture === 'delete') {
          action(settingsPopover(rt.tree), 'manage.delete').props.onClick()
        } else {
          action(settingsPopover(rt.tree), 'manage.merge').props.onClick()
          rt.rerender()
          const target = find(byLabel(settingsPopover(rt.tree), 'manage.mergeLabel')[0], (x) => textOf(x) === 'beta' && typeof x.props.onClick === 'function')[0]
          assert.ok(target, 'the merge list offers the other tags')
          target.props.onClick()
        }
        await rt.flush()
        assert.equal(typeof answer, 'function', `${gesture}: Timon's confirmation is asked`)
        // A press in Timon's dialog is outside the panel: the popover closes, TagManager unmounts.
        settingsPopover(rt.tree).props.onClose()
        rt.rerender()
        assert.equal(settingsPopover(rt.tree).props.open, false)
        assert.equal(byLabel(rt.tree, 'manage.menu').length, 0, 'the tag manager is gone')
        const before = requests.length
        answer(true)
        await rt.flush()
        const after = requests.slice(before)
        const write = gesture === 'delete' ? 'DELETE tags/x1' : 'POST tags/x1/merge'
        assert.ok(after.includes(write), `${gesture}: ${write} is sent (got ${after.join(', ')})`)
        const reload = after.indexOf('GET tags', after.indexOf(write))
        assert.ok(reload > after.indexOf(write), `${gesture}: the widget reloads its tags afterwards`)
        assert.ok(after.slice(after.indexOf(write)).some((r) => r.startsWith('GET missions')), `${gesture}: and its list`)
      }
    } finally {
      delete globalThis.__mtConfirm
      dispose()
    }
  })
}
