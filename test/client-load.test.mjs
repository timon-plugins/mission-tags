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

const STUBS = {
  react: `
const createElement = (type, props, ...children) => ({ type, props, children })
export default { createElement, Fragment: 'fragment', useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect() {}, useRef: (v) => ({ current: v }) }`,
  '@timon/ui': `
export const Tile = () => null, MessageActionButton = () => null, AnchoredPopover = () => null
export const createTranslator = () => (key) => key
export const formatRelativeTime = () => ''
export const useChatMessage = () => null`,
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
