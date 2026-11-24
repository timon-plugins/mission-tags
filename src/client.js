// Browser half of the mission-tags plugin (source). `node scripts/build.mjs` inlines
// the helpers and the locale files into lib/client.js, the only file Timon serves.
// React and @timon/* come from the platform: never bundle them.

import React from 'react'
import { Tile, createTranslator, formatRelativeTime, useChatMessage, MessageActionButton, AnchoredPopover } from '@timon/ui'
import { RULE_KINDS, buildListPath, toggleId, pruneIds, readableOn, targetPath, sortTags, validNewTag, DEFAULT_NEW_COLOR, viewFilterOf, stateOfView, sameFilter, moveId, validViewName } from './logic.js'
import en from '../locales/en.json' with { type: 'json' }
import fr from '../locales/fr.json' with { type: 'json' }

const t = createTranslator({ en, fr })
const h = React.createElement

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>'

const MUTED = 'hsl(var(--muted-foreground))'
const BORDER = '1px solid hsl(var(--border))'
const FEATURE_SKILL = 'mission-tags-feature'

const S = {
  root: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, padding: 8 },
  row: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', minWidth: 0 },
  input: {
    flex: '1 1 120px',
    minWidth: 0,
    padding: '4px 8px',
    borderRadius: 6,
    border: BORDER,
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
  },
  small: { fontSize: 12, color: MUTED },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 },
  item: { display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 8px', borderRadius: 6, border: BORDER, minWidth: 0 },
  open: {
    all: 'unset',
    cursor: 'pointer',
    fontWeight: 500,
    minWidth: 0,
    overflowWrap: 'anywhere',
    borderRadius: 4,
  },
  button: {
    padding: '2px 8px',
    borderRadius: 6,
    border: BORDER,
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    fontSize: 12,
    cursor: 'pointer',
  },
}

function Pill({ tag, pressed, onClick }) {
  const style = {
    padding: '1px 8px',
    borderRadius: 999,
    fontSize: 12,
    lineHeight: '18px',
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    background: tag.color,
    color: readableOn(tag.color),
    border: '2px solid transparent',
  }
  if (!onClick) return h('span', { style, title: tag.name }, tag.name)
  return h(
    'button',
    {
      type: 'button',
      style: { ...style, cursor: 'pointer', font: 'inherit', fontSize: 12, borderColor: pressed ? 'hsl(var(--foreground))' : 'transparent' },
      'aria-pressed': !!pressed,
      'aria-label': pressed ? t('tag.selected', { name: tag.name }) : tag.name,
      title: tag.name,
      onClick,
    },
    tag.name,
  )
}

function Tabs({ tab, onChange }) {
  const tabs = ['missions', 'tasks']
  const onKey = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const next = tabs[(tabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
    onChange(next)
    queueMicrotask(() => document.getElementById(`mission-tags-tab-${next}`)?.focus())
  }
  return h(
    'div',
    { role: 'tablist', 'aria-label': t('tabs.label'), style: S.row, onKeyDown: onKey },
    tabs.map((id) =>
      h(
        'button',
        {
          key: id,
          id: `mission-tags-tab-${id}`,
          type: 'button',
          role: 'tab',
          'aria-selected': tab === id,
          tabIndex: tab === id ? 0 : -1,
          style: { ...S.button, fontWeight: tab === id ? 600 : 400, borderColor: tab === id ? 'hsl(var(--foreground))' : undefined },
          onClick: () => onChange(id),
        },
        t(`tabs.${id}`),
      ),
    ),
  )
}

function Row({ tab, item, onOpen }) {
  const title = item.title || t('list.untitled')
  const when = formatRelativeTime(tab === 'tasks' ? (item.updated_at ?? item.created_at) : item.started_at)
  return h(
    'li',
    { style: { ...S.item, opacity: item.archived ? 0.65 : 1 } },
    h('button', { type: 'button', style: S.open, 'aria-label': t('list.open', { title }), onClick: () => onOpen(item) }, title),
    h(
      'div',
      { style: { ...S.row, ...S.small } },
      h('span', null, item.agent ?? t('list.noAgent')),
      when ? h('span', null, `· ${when}`) : null,
      item.status ? h('span', null, `· ${item.status}`) : null,
      item.archived ? h('span', null, `· ${t('list.archived')}`) : null,
    ),
    item.tags.length ? h('div', { style: S.row }, item.tags.map((tag) => h(Pill, { key: tag.id, tag }))) : null,
  )
}

function Settings({ rules, onChange }) {
  return h(
    'section',
    { 'aria-label': t('rules.title'), style: { ...S.item, gap: 8 } },
    h('strong', null, t('rules.title')),
    h('span', { style: S.small }, t('rules.intro')),
    RULE_KINDS.map((kind) => {
      const rule = rules.find((r) => r.kind === kind)
      if (!rule) return null
      const kindLabel = t(`rules.kind.${kind}`)
      return h(
        'div',
        { key: kind, style: { ...S.row, justifyContent: 'space-between' } },
        h(
          'label',
          { style: { ...S.row, flex: '1 1 140px' } },
          h('input', {
            type: 'checkbox',
            checked: !!rule.enabled,
            'aria-label': t('rules.toggle', { kind: kindLabel }),
            onChange: (e) => onChange(kind, { enabled: e.target.checked }),
          }),
          h('span', null, kindLabel, h('br'), h('span', { style: S.small }, t(`rules.help.${kind}`))),
        ),
        h('input', {
          type: 'color',
          // Uncontrolled, re-keyed on the saved colour: saved once the picker loses focus,
          // not on every drag step.
          key: rule.color,
          defaultValue: rule.color,
          'aria-label': t('rules.color', { kind: kindLabel }),
          onBlur: (e) => e.target.value !== rule.color && onChange(kind, { color: e.target.value }),
        }),
      )
    }),
    h(
      'div',
      { style: { ...S.small, borderTop: BORDER, paddingTop: 6 } },
      h('strong', null, t('setup.title')),
      h('div', null, t('setup.body', { skill: FEATURE_SKILL })),
    ),
  )
}

/**
 * Saved views: apply, save the current filters, update, rename, reorder, delete.
 * `call` talks to /views; `current` is the filter of the widget right now.
 */
function Views({ views, current, onApply, call, onChange }) {
  const [name, setName] = React.useState('')
  const [renaming, setRenaming] = React.useState(null) // { id, value }
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const json = { 'content-type': 'application/json' }

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      return true
    } catch (err) {
      setError(String(err?.message) === '409' ? t('views.error.exists') : t('errors.unavailable'))
      return false
    } finally {
      setBusy(false)
    }
  }
  const save = (e) => {
    e.preventDefault()
    const v = validViewName(name, views)
    if (v.error) return setError(t(`views.error.${v.error}`))
    run(async () => {
      const body = await call('views', { method: 'POST', headers: json, body: JSON.stringify({ name: v.name, filter: current }) })
      setName('')
      onChange(body?.view ? [...views, body.view] : views)
    })
  }
  const update = (view) =>
    run(async () => {
      const body = await call(`views/${view.id}`, { method: 'PATCH', headers: json, body: JSON.stringify({ filter: current }) })
      if (body?.view) onChange(views.map((x) => (x.id === view.id ? body.view : x)))
    })
  const rename = (e) => {
    e.preventDefault()
    const v = validViewName(renaming.value, views, renaming.id)
    if (v.error) return setError(t(`views.error.${v.error}`))
    run(async () => {
      const body = await call(`views/${renaming.id}`, { method: 'PATCH', headers: json, body: JSON.stringify({ name: v.name }) })
      if (body?.view) onChange(views.map((x) => (x.id === renaming.id ? body.view : x)))
      setRenaming(null)
    })
  }
  const move = (view, step) => {
    const ids = moveId(views.map((x) => x.id), view.id, step)
    run(async () => {
      const body = await call('views/order', { method: 'PUT', headers: json, body: JSON.stringify({ ids }) })
      if (Array.isArray(body?.views)) onChange(body.views)
    })
  }
  const remove = (view) => {
    if (typeof window !== 'undefined' && window.confirm && !window.confirm(t('views.deleteConfirm', { name: view.name }))) return
    run(async () => {
      await call(`views/${view.id}`, { method: 'DELETE' })
      onChange(views.filter((x) => x.id !== view.id))
    })
  }

  return h(
    'section',
    { 'aria-label': t('views.title'), style: { ...S.item, gap: 6 } },
    h('strong', null, t('views.title')),
    views.length
      ? h(
          'ul',
          { style: S.list },
          views.map((view, i) => {
            const active = sameFilter(view.filter, current)
            if (renaming?.id === view.id) {
              return h(
                'li',
                { key: view.id },
                h(
                  'form',
                  { style: S.row, onSubmit: rename },
                  h('input', { style: S.input, autoFocus: true, value: renaming.value, maxLength: 120, 'aria-label': t('views.name'), onChange: (e) => setRenaming({ id: view.id, value: e.target.value }) }),
                  h('button', { type: 'submit', style: S.button, disabled: busy }, t('views.renameConfirm')),
                  h('button', { type: 'button', style: S.button, onClick: () => (setRenaming(null), setError('')) }, t('views.cancel')),
                ),
              )
            }
            return h(
              'li',
              { key: view.id, style: { ...S.row, flexWrap: 'wrap' } },
              h(
                'button',
                {
                  type: 'button',
                  style: { ...S.button, fontWeight: active ? 600 : 400, borderColor: active ? 'hsl(var(--foreground))' : undefined, overflowWrap: 'anywhere' },
                  'aria-pressed': active,
                  'aria-label': active ? t('views.active', { name: view.name }) : t('views.apply', { name: view.name }),
                  onClick: () => onApply(view),
                },
                view.name,
              ),
              h('button', { type: 'button', style: S.button, disabled: busy, title: t('views.update', { name: view.name }), 'aria-label': t('views.update', { name: view.name }), onClick: () => update(view) }, '↻'),
              h('button', { type: 'button', style: S.button, disabled: busy, title: t('views.rename', { name: view.name }), 'aria-label': t('views.rename', { name: view.name }), onClick: () => setRenaming({ id: view.id, value: view.name }) }, '✎'),
              h('button', { type: 'button', style: S.button, disabled: busy || i === 0, title: t('views.up', { name: view.name }), 'aria-label': t('views.up', { name: view.name }), onClick: () => move(view, -1) }, '↑'),
              h('button', { type: 'button', style: S.button, disabled: busy || i === views.length - 1, title: t('views.down', { name: view.name }), 'aria-label': t('views.down', { name: view.name }), onClick: () => move(view, 1) }, '↓'),
              h('button', { type: 'button', style: S.button, disabled: busy, title: t('views.delete', { name: view.name }), 'aria-label': t('views.delete', { name: view.name }), onClick: () => remove(view) }, '✕'),
            )
          }),
        )
      : h('span', { style: S.small }, t('views.none')),
    h(
      'form',
      { style: S.row, onSubmit: save },
      h('input', { style: S.input, value: name, maxLength: 120, placeholder: t('views.namePlaceholder'), 'aria-label': t('views.save'), onChange: (e) => setName(e.target.value) }),
      h('button', { type: 'submit', style: S.button, disabled: busy }, t('views.saveButton')),
    ),
    error ? h('div', { role: 'alert', style: S.small }, error) : null,
  )
}

const TAG_ICON = h(
  'svg',
  { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
  h('path', { d: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z' }),
  h('circle', { cx: 7.5, cy: 7.5, r: 1.5 }),
)
const ARCHIVE_ICON = h(
  'svg',
  { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
  h('rect', { x: 2, y: 3, width: 20, height: 5, rx: 1 }),
  h('path', { d: 'M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4' }),
)

/**
 * One state per mission ({archived, tags}) shared by every chat button of that mission.
 * Read once through GET /missions/:id, then patched in place by the writes below.
 */
function createMissionStates(call) {
  const states = new Map()
  const entry = (id) => {
    let e = states.get(id)
    if (!e) {
      e = { value: null, listeners: new Set(), loading: false }
      states.set(id, e)
    }
    return e
  }
  const set = (id, patch) => {
    const e = entry(id)
    e.value = { ...(e.value ?? { archived: false, tags: [] }), ...patch }
    e.listeners.forEach((fn) => fn(e.value))
  }
  return {
    get: (id) => entry(id).value,
    subscribe(id, fn) {
      const e = entry(id)
      e.listeners.add(fn)
      return () => e.listeners.delete(fn)
    },
    async refresh(id) {
      const e = entry(id)
      if (e.loading) return
      e.loading = true
      try {
        const body = await call(`missions/${id}`)
        set(id, { archived: !!body?.archived, tags: Array.isArray(body?.tags) ? body.tags : [] })
      } finally {
        e.loading = false
      }
    },
    async setTags(id, tagIds) {
      const body = await call(`missions/${id}/tags`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tagIds }),
      })
      set(id, { tags: Array.isArray(body?.tags) ? body.tags : [] })
    },
    async setArchived(id, archived) {
      await call(`missions/${id}/archive`, { method: archived ? 'POST' : 'DELETE' })
      set(id, { archived })
    },
  }
}

function useMissionState(states, missionId) {
  const [value, setValue] = React.useState(() => states.get(missionId))
  const [failed, setFailed] = React.useState(false)
  React.useEffect(() => {
    setValue(states.get(missionId))
    const off = states.subscribe(missionId, setValue)
    if (!states.get(missionId)) states.refresh(missionId).catch(() => setFailed(true))
    return off
  }, [states, missionId])
  return { value, failed }
}

function TagControl({ states, call, missionId }) {
  const { value } = useMissionState(states, missionId)
  const [open, setOpen] = React.useState(false)
  const [all, setAll] = React.useState([])
  const [name, setName] = React.useState('')
  const [color, setColor] = React.useState(DEFAULT_NEW_COLOR)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const anchor = React.useRef(null)

  const loadTags = () =>
    call('tags')
      .then((b) => setAll(Array.isArray(b?.tags) ? b.tags : []))
      .catch(() => setError(t('errors.unavailable')))

  React.useEffect(() => {
    if (open) loadTags()
  }, [open])

  const current = (value?.tags ?? []).map((x) => x.id)
  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch {
      setError(t('errors.unavailable'))
    } finally {
      setBusy(false)
    }
  }
  const toggle = (id) => run(() => states.setTags(missionId, toggleId(current, id)))
  const create = (e) => {
    e.preventDefault()
    const v = validNewTag(name, all)
    if (v.error) return setError(t(`chat.error.${v.error}`))
    run(async () => {
      let tag
      try {
        const body = await call('tags', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: v.name, color }),
        })
        tag = body?.tag
      } catch (err) {
        if (String(err?.message) === '409') {
          setError(t('chat.error.exists'))
          return
        }
        throw err
      }
      setName('')
      if (tag) {
        setAll((cur) => [...cur, tag])
        await states.setTags(missionId, [...current, tag.id])
      }
    })
  }

  return h(
    React.Fragment,
    null,
    h('span', { ref: anchor, style: { display: 'inline-flex' } }, h(MessageActionButton, { label: t('chat.tag'), pressed: open, active: current.length > 0, onClick: () => setOpen((v) => !v) }, TAG_ICON)),
    h(
      AnchoredPopover,
      { open, onClose: () => setOpen(false), anchorRef: anchor, placement: 'below', label: t('chat.tagTitle'), width: 280, sheet: true },
      h(
        'div',
        { style: { ...S.root, padding: 10 } },
        all.length
          ? h(
              'div',
              { style: S.list },
              sortTags(all, 'missions').map((tag) =>
                h(
                  'label',
                  { key: tag.id, style: { ...S.row, flexWrap: 'nowrap' } },
                  h('input', { type: 'checkbox', checked: current.includes(tag.id), disabled: busy, onChange: () => toggle(tag.id) }),
                  h(Pill, { tag }),
                ),
              ),
            )
          : h('span', { style: S.small }, t('chat.noTags')),
        h(
          'form',
          { style: { ...S.row, borderTop: BORDER, paddingTop: 8 }, onSubmit: create },
          h('input', { style: S.input, value: name, maxLength: 120, placeholder: t('chat.newName'), 'aria-label': t('chat.newName'), onChange: (e) => setName(e.target.value) }),
          h('input', { type: 'color', value: color, 'aria-label': t('chat.newColor'), onChange: (e) => setColor(e.target.value) }),
          h('button', { type: 'submit', style: S.button, disabled: busy }, t('chat.create')),
        ),
        error ? h('div', { role: 'alert', style: S.small }, error) : null,
      ),
    ),
  )
}

function ArchiveControl({ states, call, missionId }) {
  const { value } = useMissionState(states, missionId)
  const [busy, setBusy] = React.useState(false)
  const archived = !!value?.archived
  const onClick = async () => {
    if (busy) return
    setBusy(true)
    try {
      await states.setArchived(missionId, !archived)
    } catch {
      // The state stays as it was: the button simply did not flip.
    } finally {
      setBusy(false)
    }
  }
  return h(MessageActionButton, { label: archived ? t('chat.unarchive') : t('chat.archive'), pressed: archived, active: archived, onClick }, ARCHIVE_ICON)
}

/** @param {any} ctx  Timon ClientContext */
export function apply(ctx) {
  async function call(path, init) {
    const res = await ctx.api(path, init)
    if (!res.ok) throw new Error(String(res.status))
    return res.status === 204 ? null : res.json()
  }

  function MissionTagsWidget({ className, poignee }) {
    const [tab, setTab] = React.useState('missions')
    const [selected, setSelected] = React.useState([])
    const [match, setMatch] = React.useState('all')
    const [text, setText] = React.useState('')
    const [q, setQ] = React.useState('')
    const [archives, setArchives] = React.useState(false)
    const [tags, setTags] = React.useState([])
    const [rules, setRules] = React.useState([])
    const [views, setViews] = React.useState([])
    const [items, setItems] = React.useState([])
    const [truncated, setTruncated] = React.useState(false)
    const [status, setStatus] = React.useState('loading')
    const [settings, setSettings] = React.useState(false)
    const [tick, setTick] = React.useState(0)
    const latest = React.useRef(0)

    // Debounce the search box: one request per pause, not per key.
    React.useEffect(() => {
      const id = setTimeout(() => setQ(text), 250)
      return () => clearTimeout(id)
    }, [text])

    // Tags and rules: on mount and on refresh.
    React.useEffect(() => {
      let live = true
      Promise.all([call('tags'), call('rules'), call('views')])
        .then(([a, b, c]) => {
          if (!live) return
          const list = Array.isArray(a?.tags) ? a.tags : []
          setTags(list)
          setViews(Array.isArray(c?.views) ? c.views : [])
          setRules(Array.isArray(b?.rules) ? b.rules : [])
          setSelected((cur) => pruneIds(cur, list))
        })
        .catch(() => live && setStatus('error'))
      return () => {
        live = false
      }
    }, [tick])

    // The list: whenever the filter changes. A late answer to an old filter is dropped.
    React.useEffect(() => {
      const mine = ++latest.current
      setStatus((s) => (s === 'ready' ? s : 'loading'))
      call(buildListPath(tab, { tags: selected, match, q, archives }))
        .then((body) => {
          if (mine !== latest.current) return
          const list = tab === 'tasks' ? body?.tasks : body?.missions
          setItems(Array.isArray(list) ? list : [])
          setTruncated(!!body?.window?.truncated)
          setStatus('ready')
        })
        .catch(() => mine === latest.current && setStatus('error'))
    }, [tab, selected, match, q, archives, tick])

    const patchRule = (kind, patch) =>
      call(`rules/${kind}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) })
        .then((body) => body?.rule && setRules((cur) => cur.map((r) => (r.kind === kind ? body.rule : r))))
        .catch(() => setStatus('error'))

    const applyView = (view) => {
      const s = stateOfView(view.filter)
      setSelected(pruneIds(s.selected, tags)) // a tag deleted since the view was saved is dropped
      setMatch(s.match)
      setText(s.text)
      setQ(s.text)
      setArchives(s.archives)
      setTab('missions')
    }
    const currentFilter = viewFilterOf({ tags: selected, match, q: text, archives })
    const open = (item) => ctx.navigate(targetPath(tab, item))
    const shown = sortTags(tags, tab).filter((x) => ((tab === 'tasks' ? x.task_count : x.mission_count) ?? 0) > 0 || selected.includes(x.id))
    const filtering = selected.length > 0 || q !== '' || text !== ''

    const actions = h(
      React.Fragment,
      null,
      h('button', { type: 'button', style: S.button, 'aria-pressed': settings, onClick: () => setSettings((v) => !v) }, t('widget.settings')),
      h('button', { type: 'button', style: S.button, onClick: () => setTick((n) => n + 1) }, t('widget.refresh')),
      poignee,
    )

    return h(
      Tile,
      { title: t('widget.title'), actions, className },
      h(
        'div',
        { style: S.root },
        settings ? h(Settings, { rules, onChange: patchRule }) : null,
        h(Views, { views, current: currentFilter, onApply: applyView, call, onChange: setViews }),
        h(Tabs, { tab, onChange: setTab }),
        h('input', {
          type: 'search',
          style: S.input,
          value: text,
          placeholder: t('filter.searchPlaceholder'),
          'aria-label': t('filter.search'),
          onChange: (e) => setText(e.target.value),
        }),
        h(
          'div',
          { role: 'group', 'aria-label': t('filter.tags'), style: S.row },
          shown.length
            ? shown.map((tag) => h(Pill, { key: tag.id, tag, pressed: selected.includes(tag.id), onClick: () => setSelected((cur) => toggleId(cur, tag.id)) }))
            : h('span', { style: S.small }, t('filter.noTags')),
        ),
        h(
          'div',
          { style: S.row },
          selected.length > 1
            ? h(
                'select',
                { style: S.button, value: match, 'aria-label': t('filter.matchLabel'), onChange: (e) => setMatch(e.target.value) },
                h('option', { value: 'all' }, t('filter.matchAll')),
                h('option', { value: 'any' }, t('filter.matchAny')),
              )
            : null,
          tab === 'missions'
            ? h(
                'label',
                { style: { ...S.row, ...S.small } },
                h('input', { type: 'checkbox', role: 'switch', checked: archives, onChange: (e) => setArchives(e.target.checked) }),
                t('filter.archives'),
              )
            : null,
          filtering
            ? h(
                'button',
                {
                  type: 'button',
                  style: S.button,
                  onClick: () => {
                    setSelected([])
                    setText('')
                    setQ('')
                  },
                },
                t('filter.clear'),
              )
            : null,
        ),
        status === 'error'
          ? h('div', { role: 'alert', style: S.small }, t('errors.unavailable'))
          : status === 'loading'
            ? h('div', { role: 'status', style: S.small }, t('widget.loading'))
            : h(
                React.Fragment,
                null,
                h('div', { role: 'status', style: S.small }, t('list.count', { count: items.length })),
                items.length
                  ? h('ul', { style: S.list }, items.map((item) => h(Row, { key: item.id, tab, item, onOpen: open })))
                  : h('div', { style: S.small }, filtering ? t('list.empty') : t('list.emptyAll')),
                truncated ? h('div', { style: S.small }, t('list.truncated')) : null,
              ),
      ),
    )
  }

  const states = createMissionStates(call)
  // Buttons under the agent's messages only: the user's own messages get none.
  const chatButton = (Control) =>
    function ChatButton() {
      const message = useChatMessage()
      if (!message || message.role !== 'agent' || !message.missionId) return null
      return h(Control, { states, call, missionId: message.missionId })
    }

  const disposers = [
    ctx.slots.register(
      {
        slot: 'cockpit.widget',
        widget: { title: t('widget.title'), description: t('widget.description'), icon: ICON, frame: 'none', minHeight: 200 },
      },
      MissionTagsWidget,
    ),
    ctx.slots.register({ slot: 'chat.message.action' }, chatButton(TagControl)),
    ctx.slots.register({ slot: 'chat.message.action' }, chatButton(ArchiveControl)),
  ]
  return () => disposers.forEach((d) => typeof d === 'function' && d())
}
