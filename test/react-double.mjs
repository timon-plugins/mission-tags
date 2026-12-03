// Shared by the widget tests: a small stateful React double (useState, useRef, useEffect,
// re-render on change, unmount), tree helpers, and `load(rel, runtime)` which imports the
// real client against it. Moved out of settings-popover.test.mjs (2026-12-02).
import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const KIT = [
  'Tile', 'Button', 'Input', 'Switch', 'Separator', 'AnchoredPopover', 'MessageActionButton',
  'DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuItem', 'DropdownMenuSeparator',
  'TooltipProvider', 'Tooltip', 'TooltipTrigger', 'TooltipContent',
]
// Kit parts that open a portal on <body> (Tooltip excepted: never clicked, see the brief).
export const PORTALS = new Set(['DropdownMenu', 'DropdownMenuContent', 'AnchoredPopover'])

// ---------------------------------------------------------------- stateful React double

export function createRuntime() {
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

export function* hosts(node) {
  if (!node || typeof node !== 'object') return
  yield node
  for (const c of node.children) yield* hosts(c)
}
export const textOf = (node) => (typeof node === 'string' ? node : node.children.map(textOf).join(''))
export const find = (node, pred) => [...hosts(node)].filter((x) => typeof x === 'object' && pred(x))
export const byLabel = (node, label) => find(node, (x) => x.props['aria-label'] === label)
export const ancestors = (node) => {
  const out = []
  for (let p = node.parent; p; p = p.parent) out.push(p)
  return out
}
/** The tag panel's actions: an element whose own text is the label and that can be clicked. */
export const action = (node, text) => find(node, (x) => textOf(x) === text && (typeof x.props.onClick === 'function' || typeof x.props.onSelect === 'function'))[0]
/** A key press bubbling from `target` up through the React handlers of its ancestors. */
export function keyDown(target, key) {
  const event = { key, defaultPrevented: false, stopped: false, target: null }
  event.preventDefault = () => (event.defaultPrevented = true)
  event.stopPropagation = () => (event.stopped = true)
  for (let n = target; n && !event.stopped; n = n.parent) n.props?.onKeyDown?.(event)
  return event
}

// ---------------------------------------------------------------- loading the client
export async function load(rel, runtime) {
  const dir = mkdtempSync(join(tmpdir(), 'mission-tags-popover-'))
  try {
    const stubs = {
      react: 'export default globalThis.__mtReact',
      '@timon/ui': `
${KIT.map((name) => `export const ${name} = '${name}'`).join('\n')}
export const createTranslator = () => (key) => key
export const formatRelativeTime = () => '3 min'
export const openInIsland = (content, opts) => (globalThis.__mtIsland ? globalThis.__mtIsland(content, opts) : false)
export const confirmAction = (o) => globalThis.__mtConfirm(o)
export const useChatMessage = () => ({ role: 'agent', missionId: 'm1' })
// Client API 22: present only when a test sets globalThis.__mtOpenChat before loading.
export const openChat = globalThis.__mtOpenChat`,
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


/**
 * Mounts the real widget over a fake `ctx.api`: `missions` (rows, filtered by `?agents=`),
 * `agents` (the picker's choices), `tags`, and `fetch` for Timon's own routes. Every request
 * is recorded in `requests`.
 */
export async function mountWidget(rel, { missions = [], tasks = [], agents = [], tags = [], views = [], fetch: fetchStub } = {}) {
  const rt = createRuntime()
  const mod = await load(rel, rt)
  const requests = []
  const fetched = []
  globalThis.fetch = async (url, init) => {
    fetched.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined })
    return fetchStub ? fetchStub(String(url), init) : { ok: true, status: 200, json: async () => ({}) }
  }
  const ctx = {
    api: async (path, init) => {
      requests.push({ method: init?.method ?? 'GET', path, body: init?.body ? JSON.parse(init.body) : undefined })
      let body = {}
      if (path === 'tags' && init?.method === 'POST') {
        const tag = { id: `t-new-${tags.length + 1}`, kind: 'manual', mission_count: 0, task_count: 0, ...JSON.parse(init.body) }
        tags.push(tag)
        body = { tag }
      } else if (path === 'tags') body = { tags }
      else if (path === 'rules') body = { rules: [] }
      else if (path === 'tasks' || path.startsWith('tasks?')) body = { tasks }
      else if (path === 'views' && !init?.method) body = { views }
      else if (path === 'views') body = { view: { id: 'v1', name: 'Saved', filter: JSON.parse(init.body).filter } }
      else if (path === 'missions/bulk') {
        // Like the server: tags added or removed on each listed mission, which comes back updated.
        const req = JSON.parse(init.body)
        const updated = []
        for (const m of missions.filter((x) => req.ids.includes(x.id))) {
          const add = (req.addTagIds ?? []).map((id) => tags.find((x) => x.id === id)).filter(Boolean)
          m.tags = [...(m.tags ?? []).filter((x) => !(req.removeTagIds ?? []).includes(x.id)), ...add.filter((x) => !(m.tags ?? []).some((y) => y.id === x.id))]
          updated.push({ id: m.id, tags: m.tags, archived: !!m.archived })
        }
        body = { updated, skipped: [] }
      } else if (path.startsWith('missions')) {
        const query = new URLSearchParams(path.split('?')[1] ?? '')
        const picked = query.get('agents')?.split(',') ?? []
        const tagIds = query.get('tags')?.split(',') ?? []
        body = {
          missions: missions.filter((m) => (!picked.length || picked.includes(m.agent)) && tagIds.every((id) => (m.tags ?? []).some((x) => x.id === id))),
          agents,
        }
      }
      return { ok: true, status: 200, json: async () => body }
    },
    navigate: (to) => requests.push({ method: 'NAVIGATE', path: to }),
    slots: { register: (entry, component) => (registered.push({ entry, component }), () => {}) },
  }
  const registered = []
  const dispose = mod.apply(ctx)
  const widget = registered.find((r) => r.entry.slot === 'cockpit.widget').component
  rt.mount({ type: widget, props: {}, children: [] })
  await rt.flush()
  /** A gesture re-renders, its effect sends the request, then the answer is drawn. */
  const settle = async () => {
    rt.rerender()
    await rt.flush()
  }
  return { rt, requests, fetched, dispose, settle }
}
