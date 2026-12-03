// Browser half of the mission-tags plugin (source). `node scripts/build.mjs` inlines
// the helpers and the locale files into lib/client.js, the only file Timon serves.
// React and @timon/* come from the platform: never bundle them.
//
// Look: kit components (Button, Input, Switch, DropdownMenu*, Tooltip*, AnchoredPopover),
// theme tokens in inline styles, icons drawn here. No Tailwind class is written by this file:
// the host stylesheet is compiled without it. Hover and focus states that inline styles
// cannot express live in one small stylesheet with `mtg-` classes (see STYLES).

import React from 'react'
import {
  Tile,
  Button,
  Input,
  Switch,
  Separator,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  AnchoredPopover,
  MessageActionButton,
  useChatMessage,
  confirmAction,
  openInIsland,
  createTranslator,
  formatRelativeTime,
} from '@timon/ui'
// Optional exports, read off the namespace: a named import of a name the host does not
// serve (an older Timon) is a link error that would stop the whole plugin from loading.
import * as timonUi from '@timon/ui'
import { RULE_KINDS, buildListPath, toggleId, pruneIds, targetPath, chatNavigationMode, openMode, sortTags, validNewTag, DEFAULT_NEW_COLOR, viewFilterOf, stateOfView, sameFilter, moveId, validViewName, PALETTE, normalizeHex, paletteState, readableOn, tint, splitOverflow, NO_SELECTION, pickRange, visibleState, toggleVisible, tagState, bulkTagBody, bulkArchiveTo, applyBulk, keepListed, exportFileName, mergeTargets, readExport, agentOptions, groupByMainChat, visibleRows, matchOptions, filterSummary, newMissionChoices, newMissionPath } from './logic.js'
import en from '../locales/en.json' with { type: 'json' }
import fr from '../locales/fr.json' with { type: 'json' }

const t = createTranslator({ en, fr })
const h = React.createElement

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>'

const MUTED = 'hsl(var(--muted-foreground))'
const FG = 'hsl(var(--foreground))'
const HAIRLINE = '1px solid hsl(var(--border))'
const FEATURE_SKILL = 'mission-tags-feature'
const ROW_TAGS = 3
const NO_FILTER = viewFilterOf({})

// ---------------------------------------------------------------- icons (14-16 px)

function icon(size, ...parts) {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, style: { flex: 'none' } },
    ...parts,
  )
}
const path = (d) => h('path', { key: d, d })
const REFRESH_ICON = icon(14, path('M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8'), path('M21 3v5h-5'), path('M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16'), path('M8 16H3v5'))
const GEAR_ICON = icon(
  14,
  path('M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z'),
  h('circle', { key: 'c', cx: 12, cy: 12, r: 3 }),
)
const PLUS_ICON = icon(14, path('M5 12h14'), path('M12 5v14'))
const SEARCH_ICON = icon(13, h('circle', { key: 'c', cx: 11, cy: 11, r: 8 }), path('m21 21-4.3-4.3'))
const CLOSE_ICON = icon(12, path('M18 6 6 18'), path('m6 6 12 12'))
const MORE_ICON = icon(14, h('circle', { key: 'a', cx: 5, cy: 12, r: 1 }), h('circle', { key: 'b', cx: 12, cy: 12, r: 1 }), h('circle', { key: 'c', cx: 19, cy: 12, r: 1 }))
const CHECK_ICON = icon(14, path('M20 6 9 17l-5-5'))
const TAG_ICON = icon(16, path('M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z'), h('circle', { key: 'c', cx: 7.5, cy: 7.5, r: 1.5 }))
const SMALL_TAG_ICON = icon(14, path('M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z'), h('circle', { key: 'c', cx: 7.5, cy: 7.5, r: 1.5 }))
const DASH_ICON = icon(14, path('M5 12h14'))
const CHEVRON_DOWN = icon(12, path('m6 9 6 6 6-6'))
const PENCIL_ICON = icon(14, path('M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z'))
const FORK_ICON = icon(14, h('circle', { key: 'a', cx: 6, cy: 6, r: 2 }), h('circle', { key: 'b', cx: 18, cy: 6, r: 2 }), h('circle', { key: 'c', cx: 12, cy: 18, r: 2 }), path('M6 8v1a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V8'), path('M12 12v4'))
const COPY_ICON = icon(14, h('rect', { key: 'r', x: 8, y: 8, width: 14, height: 14, rx: 2 }), path('M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2'))
const PIN_ICON = icon(14, path('M12 17v5'), path('M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'))
const TRASH_ICON = icon(14, path('M3 6h18'), path('M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6'), path('M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'))
const STOP_ICON = icon(14, h('rect', { key: 'r', x: 6, y: 6, width: 12, height: 12, rx: 1 }))
const OPEN_HERE_ICON = icon(14, path('M15 3h6v6'), path('M10 14 21 3'), path('M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'))
const PANEL_RIGHT_ICON = icon(14, h('rect', { key: 'r', x: 3, y: 3, width: 18, height: 18, rx: 2 }), path('M15 3v18'))
const PANEL_LEFT_ICON = icon(14, h('rect', { key: 'r', x: 3, y: 3, width: 18, height: 18, rx: 2 }), path('M9 3v18'))
const PEN_ICON = icon(13, path('M12 20h9'), path('M16.38 3.62a1 1 0 0 1 3 3L7.37 18.64a2 2 0 0 1-.86.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.86z'))
const FILTER_ICON = icon(14, path('M22 3H2l8 9.46V19l4 2v-8.54L22 3z'))
const CHEVRON_UP = icon(12, path('m18 15-6-6-6 6'))
const CHEVRON_RIGHT = icon(12, path('m9 18 6-6-6-6'))
const BOX_CHECK = icon(10, path('M20 6 9 17l-5-5'))
const BOX_DASH = icon(10, path('M6 12h12'))
const archiveIcon = (size) => icon(size, h('rect', { key: 'r', x: 2, y: 3, width: 20, height: 5, rx: 1 }), path('M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4'))

// ---------------------------------------------------------------- stylesheet

// Only what inline styles cannot say: hover, focus-within, touch screens. Injected once
// in <head> (it must reach the popovers, which render in a portal) and removed on unload.
const STYLES = `
.mtg-hover:hover{background:hsl(var(--muted))}
.mtg-open:active{background:hsl(var(--primary) / 0.18)}
@keyframes mtg-ping{75%,100%{transform:scale(2);opacity:0}}
.mtg-ping{animation:mtg-ping 1.6s cubic-bezier(0,0,.2,1) infinite}
@media (prefers-reduced-motion:reduce){.mtg-ping{display:none}}
.mtg-chip .mtg-more{opacity:0}
.mtg-chip:hover .mtg-more,.mtg-chip:focus-within .mtg-more,.mtg-more[data-state=open],.mtg-more[aria-expanded=true]{opacity:1}
@media (hover:none){.mtg-chip .mtg-more{opacity:1}}
.mtg-pill:hover{filter:brightness(0.97)}
.mtg-plain:focus-visible,.mtg-hover:focus-visible{outline:2px solid hsl(var(--ring));outline-offset:1px}
.mtg-row .mtg-check{opacity:0}
.mtg-row:hover .mtg-check,.mtg-row:focus-within .mtg-check,.mtg-selecting .mtg-check,.mtg-check[aria-checked=true]{opacity:1}
@media (hover:none){.mtg-row .mtg-check{opacity:1}}
`
const STYLE_ID = 'mission-tags-styles'

function injectStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return () => {}
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = STYLES
  document.head.appendChild(el)
  return () => el.remove()
}

// ---------------------------------------------------------------- small pieces

const S = {
  root: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, padding: '0 10px 10px' },
  line: { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 },
  wrap: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, minWidth: 0 },
  note: { fontSize: 11, lineHeight: '16px', color: MUTED },
  plain: { all: 'unset', boxSizing: 'border-box', cursor: 'pointer' },
  ellipsis: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  iconButton: { width: 24, height: 24, padding: 0, flex: 'none' },
  field: { height: 26, fontSize: 12, padding: '0 8px' },
  popover: { display: 'flex', flexDirection: 'column', gap: 6, padding: 8 },
  sticky: { position: 'sticky', top: 0, zIndex: 2, display: 'flex', flexDirection: 'column', gap: 6, margin: '0 -10px', padding: '8px 10px 6px', background: 'hsl(var(--card))', borderBottom: HAIRLINE },
}

/**
 * A display preference of this widget, kept in the browser (a person's layout, not data):
 * `[value, set]` like useState. Without storage it lives for the page only.
 * `area` 'sessionStorage' keeps it for the browser tab only (the filter on screen).
 */
function usePref(name, initial, area = 'localStorage') {
  const key = `mission-tags:${name}`
  const [value, setValue] = React.useState(() => {
    try {
      const raw = globalThis[area]?.getItem(key)
      return raw === null || raw === undefined ? initial : JSON.parse(raw)
    } catch {
      return initial
    }
  })
  const set = (next) =>
    setValue((cur) => {
      const v = typeof next === 'function' ? next(cur) : next
      try {
        globalThis[area]?.setItem(key, JSON.stringify(v))
      } catch {}
      return v
    })
  return [value, set]
}

/** Icon-only button; the tooltip shows the same text as its accessible name. */
function IconButton({ label, onClick, pressed, buttonRef, expanded, children }) {
  return h(
    Tooltip,
    null,
    h(
      TooltipTrigger,
      { asChild: true },
      h(
        Button,
        {
          ref: buttonRef,
          type: 'button',
          variant: 'ghost',
          size: 'icon',
          'aria-label': label,
          'aria-pressed': pressed === undefined ? undefined : !!pressed,
          'aria-expanded': expanded,
          onClick,
          style: { ...S.iconButton, color: pressed || expanded ? FG : MUTED, background: pressed ? 'hsl(var(--muted))' : undefined },
        },
        children,
      ),
    ),
    h(TooltipContent, { side: 'top', sideOffset: 4 }, label),
  )
}

const dot = (color, size = 6) => h('span', { 'aria-hidden': true, style: { width: size, height: size, borderRadius: 999, background: color, flex: 'none' } })

/** A tag: dot + name on a light tint. A button when `onClick` is given (filter bar). */
function Pill({ tag, pressed, onClick, small }) {
  const style = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    height: small ? 16 : 18,
    padding: '0 6px',
    borderRadius: 999,
    fontSize: small ? 10.5 : 11,
    lineHeight: small ? '16px' : '18px',
    maxWidth: small ? 96 : 140,
    minWidth: 0,
    flex: 'none',
    background: tint(tag.color, pressed ? 0.3 : 0.13),
    boxShadow: pressed ? `inset 0 0 0 1px ${tag.color}` : 'none',
    color: FG,
    fontWeight: pressed ? 600 : 400,
  }
  const body = [dot(tag.color), h('span', { key: 'n', style: S.ellipsis }, tag.name)]
  if (!onClick) return h('span', { style, title: tag.name }, ...body)
  return h('button', { type: 'button', className: 'mtg-pill mtg-plain', style: { ...S.plain, ...style }, 'aria-pressed': !!pressed, title: tag.name, onClick }, ...body)
}

/** "+N" chip next to pills. A button when `onClick` is given. */
function More({ count, label, onClick, pressed, buttonRef, small }) {
  const style = {
    display: 'inline-flex',
    alignItems: 'center',
    height: small ? 16 : 18,
    padding: '0 6px',
    borderRadius: 999,
    fontSize: small ? 10.5 : 11,
    flex: 'none',
    color: pressed ? FG : MUTED,
    background: 'hsl(var(--muted))',
    boxShadow: pressed ? `inset 0 0 0 1px ${FG}` : 'none',
  }
  const text = t('filter.more', { count })
  if (!onClick) return h('span', { style, title: label }, text)
  return h('button', { ref: buttonRef, type: 'button', className: 'mtg-plain', style: { ...S.plain, ...style }, 'aria-label': label, 'aria-haspopup': 'dialog', onClick }, text)
}

/**
 * One line of a tag list in a popover: dot, name, check mark; the whole line toggles.
 * `checked: 'mixed'` (a tag on some of the picked rows) shows a dash.
 */
function TagOption({ tag, checked, disabled, onToggle }) {
  const mixed = checked === 'mixed'
  return h(
    'button',
    {
      type: 'button',
      className: 'mtg-hover',
      style: { ...S.plain, ...S.line, gap: 8, width: '100%', height: 26, padding: '0 6px', borderRadius: 4, fontSize: 12, opacity: disabled ? 0.6 : 1 },
      'aria-pressed': mixed ? 'mixed' : !!checked,
      disabled,
      onClick: onToggle,
    },
    dot(tag.color, 8),
    h('span', { style: { ...S.ellipsis, flex: 1 } }, tag.name),
    h('span', { style: { width: 14, display: 'inline-flex', color: mixed ? MUTED : FG } }, mixed ? DASH_ICON : checked ? CHECK_ICON : null),
  )
}

/**
 * Small selection box drawn with theme tokens (the kit has no checkbox). `checked` is
 * true, false or 'mixed'. It stays invisible until its row is hovered or focused, or a
 * selection is under way (`mtg-check`, see STYLES).
 */
function CheckBox({ checked, label, onClick }) {
  const mixed = checked === 'mixed'
  const filled = mixed || checked === true
  return h(
    'button',
    {
      type: 'button',
      role: 'checkbox',
      className: 'mtg-check mtg-plain',
      'aria-checked': mixed ? 'mixed' : !!checked,
      'aria-label': label,
      title: label,
      // Shift+click must not select the text of the rows in between.
      onMouseDown: (e) => e.shiftKey && e.preventDefault(),
      onClick,
      style: {
        ...S.plain,
        width: 14,
        height: 14,
        flex: 'none',
        borderRadius: 3,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'hsl(var(--primary-foreground))',
        background: filled ? 'hsl(var(--primary))' : 'hsl(var(--background))',
        boxShadow: filled ? 'none' : 'inset 0 0 0 1px hsl(var(--muted-foreground) / 0.55)',
      },
    },
    mixed ? BOX_DASH : checked === true ? BOX_CHECK : null,
  )
}

/**
 * A bubble of the current colour (also for a colour outside the presets), the 8 preset
 * colours as swatches (the current one ringed and checked), and, with `custom`, a small hex
 * field (Enter or leaving it applies a readable value, then it empties again).
 */
function Palette({ value, onPick, label, custom }) {
  const [text, setText] = React.useState('')
  const { current, preset } = paletteState(value)
  const currentLabel = t('palette.current', { hex: current ?? '—' })
  const commit = () => {
    if (!text.trim()) return
    const hex = normalizeHex(text)
    if (!hex) return
    setText('')
    if (hex !== current) onPick(hex)
  }
  const invalid = text.trim() !== '' && !normalizeHex(text)
  return h(
    'div',
    { role: 'group', 'aria-label': label, style: S.wrap },
    h('span', {
      key: 'current',
      role: 'img',
      'aria-label': currentLabel,
      title: currentLabel,
      style: {
        width: 18,
        height: 18,
        marginRight: 4,
        borderRadius: 999,
        flex: 'none',
        background: current ?? 'transparent',
        boxShadow: 'inset 0 0 0 1px hsl(var(--border)), 0 0 0 1px hsl(var(--border))',
      },
    }),
    PALETTE.map((p) => {
      const on = preset === p.name
      return h(
        'button',
        {
          key: p.hex,
          type: 'button',
          className: 'mtg-plain',
          'aria-pressed': on,
          'aria-label': t(`palette.${p.name}`),
          title: t(`palette.${p.name}`),
          onClick: () => onPick(p.hex),
          style: {
            ...S.plain,
            width: 16,
            height: 16,
            borderRadius: 999,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: readableOn(p.hex),
            background: p.hex,
            boxShadow: on ? `0 0 0 2px hsl(var(--background)), 0 0 0 3.5px ${p.hex}` : 'inset 0 0 0 1px rgba(0,0,0,0.12)',
          },
        },
        on ? h('span', { 'data-mtg-check': true, style: { display: 'inline-flex' } }, BOX_CHECK) : null,
      )
    }),
    custom
      ? h(Input, {
          value: text,
          placeholder: current ?? '#rrggbb',
          maxLength: 7,
          spellCheck: false,
          'aria-label': t('palette.hex'),
          'aria-invalid': invalid || undefined,
          onChange: (e) => setText(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit()
            }
          },
          onBlur: commit,
          style: { ...S.field, height: 22, width: 72, fontSize: 11, padding: '0 6px', fontFamily: 'ui-monospace, monospace', borderColor: invalid ? 'hsl(var(--destructive))' : undefined },
        })
      : null,
  )
}

// ---------------------------------------------------------------- widget parts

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
    'span',
    { role: 'tablist', 'aria-label': t('tabs.label'), style: { ...S.line, display: 'inline-flex', gap: 2, padding: 2, borderRadius: 6, background: 'hsl(var(--muted))', flex: 'none' }, onKeyDown: onKey },
    tabs.map((id) =>
      h(
        'button',
        {
          key: id,
          id: `mission-tags-tab-${id}`,
          type: 'button',
          role: 'tab',
          className: 'mtg-plain',
          'aria-selected': tab === id,
          tabIndex: tab === id ? 0 : -1,
          style: {
            ...S.plain,
            height: 22,
            padding: '0 8px',
            borderRadius: 4,
            fontSize: 12,
            color: tab === id ? FG : MUTED,
            fontWeight: tab === id ? 500 : 400,
            background: tab === id ? 'hsl(var(--background))' : 'transparent',
            boxShadow: tab === id ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
          },
          onClick: () => onChange(id),
        },
        t(`tabs.${id}`),
      ),
    ),
  )
}

function SearchBox({ value, onChange }) {
  return h(
    'div',
    { style: { position: 'relative', flex: '1 1 90px', minWidth: 72 } },
    h('span', { style: { position: 'absolute', left: 7, top: 0, bottom: 0, display: 'flex', alignItems: 'center', color: MUTED, pointerEvents: 'none' } }, SEARCH_ICON),
    h(Input, {
      value,
      placeholder: t('filter.searchPlaceholder'),
      'aria-label': t('filter.search'),
      onChange: (e) => onChange(e.target.value),
      onKeyDown: (e) => {
        if (e.key === 'Escape' && value) {
          e.preventDefault()
          onChange('')
        }
      },
      style: { ...S.field, paddingLeft: 24, paddingRight: value ? 22 : 8, width: '100%' },
    }),
    value
      ? h(
          'button',
          {
            type: 'button',
            className: 'mtg-plain',
            'aria-label': t('filter.clearSearch'),
            title: t('filter.clearSearch'),
            onClick: () => onChange(''),
            style: { ...S.plain, position: 'absolute', right: 5, top: 7, width: 12, height: 12, display: 'flex', color: MUTED },
          },
          CLOSE_ICON,
        )
      : null,
  )
}

/**
 * One filter as a dropdown: a compact button ("Tags ▾", with the count picked) that opens the
 * list to tick, several at once. Inline rows in the popover, never a menu (D19).
 */
function FilterMenu({ label, title, options, selected, onToggle, onClear, empty, children }) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const ref = React.useRef(null)
  const count = selected.length
  const shown = matchOptions(options, query)
  const toggleOpen = () => {
    setQuery('')
    setOpen((v) => !v)
  }
  return h(
    React.Fragment,
    null,
    h(
      'button',
      {
        ref,
        type: 'button',
        className: 'mtg-hover',
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-label': count ? t('filter.menuActive', { name: title, count }) : title,
        title,
        onClick: toggleOpen,
        style: {
          ...S.plain,
          ...S.line,
          gap: 3,
          flex: 'none',
          height: 22,
          padding: '0 5px 0 8px',
          borderRadius: 6,
          fontSize: 12,
          color: count || open ? FG : MUTED,
          fontWeight: count ? 500 : 400,
          boxShadow: 'inset 0 0 0 1px hsl(var(--border))',
          background: open ? 'hsl(var(--muted))' : 'transparent',
        },
      },
      h('span', null, label),
      count ? h('span', { style: { fontSize: 10.5, padding: '0 5px', borderRadius: 999, background: 'hsl(var(--muted))', color: FG } }, String(count)) : null,
      CHEVRON_DOWN,
    ),
    h(
      AnchoredPopover,
      { open, onClose: () => setOpen(false), anchorRef: ref, placement: 'below', label: title, width: 220, maxHeight: 320 },
      h(
        'div',
        { style: { ...S.popover, gap: 0, padding: 4 } },
        // Search by name, focused as the list opens; Enter ticks the first match.
        h(Input, {
          autoFocus: true,
          value: query,
          placeholder: t('filter.find'),
          'aria-label': t('filter.findIn', { name: title }),
          onChange: (e) => setQuery(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter' && shown.length) {
              e.preventDefault()
              onToggle(shown[0].id)
            } else if (e.key === 'Escape' && query) {
              // Escape empties the field first, then closes the list.
              e.preventDefault()
              e.stopPropagation()
              setQuery('')
            }
          },
          style: { ...S.field, marginBottom: 4 },
        }),
        shown.length
          ? shown.map((opt) =>
              h(
                'button',
                {
                  key: opt.id,
                  type: 'button',
                  className: 'mtg-hover',
                  'aria-pressed': selected.includes(opt.id),
                  onClick: () => onToggle(opt.id),
                  style: { ...S.plain, ...S.line, gap: 8, width: '100%', height: 26, padding: '0 6px', borderRadius: 4, fontSize: 12 },
                },
                opt.color ? dot(opt.color, 8) : null,
                h('span', { style: { ...S.ellipsis, flex: 1 }, title: opt.name }, opt.name),
                h('span', { style: { width: 14, display: 'inline-flex', color: FG } }, selected.includes(opt.id) ? CHECK_ICON : null),
              ),
            )
          : h('span', { style: { ...S.note, padding: '4px 6px' } }, options.length ? t('filter.noMatch') : empty),
        children,
        count
          ? h(
              'button',
              { type: 'button', className: 'mtg-hover', onClick: onClear, style: { ...S.plain, ...S.note, width: '100%', height: 24, padding: '0 6px', borderRadius: 4 } },
              t('filter.clear'),
            )
          : null,
      ),
    ),
  )
}

/** A picked filter value as a pill; a click on it removes it from the filter. */
function FilterPill({ name, color, onRemove }) {
  return h(
    'button',
    {
      type: 'button',
      className: 'mtg-pill mtg-plain',
      'aria-label': t('filter.remove', { name }),
      title: t('filter.remove', { name }),
      onClick: onRemove,
      style: {
        ...S.plain,
        ...S.line,
        gap: 4,
        flex: 'none',
        height: 18,
        maxWidth: 160,
        padding: '0 4px 0 6px',
        borderRadius: 999,
        fontSize: 11,
        color: FG,
        background: color ? tint(color, 0.18) : 'hsl(var(--muted))',
        boxShadow: color ? `inset 0 0 0 1px ${tint(color, 0.45)}` : 'inset 0 0 0 1px hsl(var(--border))',
      },
    },
    color ? dot(color) : null,
    h('span', { style: S.ellipsis }, name),
    h('span', { 'aria-hidden': true, style: { display: 'inline-flex', color: MUTED } }, CLOSE_ICON),
  )
}

/** The all / any switch of the tag filter, shown with two tags or more. */
function MatchToggle({ match, onMatch }) {
  return h(
    'span',
    { style: { ...S.line, ...S.note, flex: 'none' } },
    h('span', null, t('filter.matchPrefix')),
    h(
      'button',
      {
        type: 'button',
        className: 'mtg-plain',
        style: { ...S.plain, color: FG, textDecoration: 'underline dotted', textUnderlineOffset: 2 },
        'aria-label': match === 'any' ? t('filter.matchAnyLabel') : t('filter.matchAllLabel'),
        onClick: () => onMatch(match === 'any' ? 'all' : 'any'),
      },
      match === 'any' ? t('filter.matchAny') : t('filter.matchAll'),
    ),
  )
}

/** A running mission's dot and its halo, as Timon's Missions rail draws one (`WorkingDot`). */
function WorkingDot() {
  const color = 'hsl(var(--warning))'
  return h(
    'span',
    { role: 'img', 'aria-label': t('list.working'), title: t('list.working'), style: { position: 'relative', display: 'inline-grid', width: 8, height: 8, flex: 'none' } },
    h('span', { 'aria-hidden': true, className: 'mtg-ping', style: { position: 'absolute', inset: 0, borderRadius: 999, opacity: 0.7, background: color } }),
    h('span', { 'aria-hidden': true, style: { position: 'relative', width: 8, height: 8, borderRadius: 999, background: color } }),
  )
}

/** Background of the row on screen in the chat, or whose menu is open: the click shows. */
const ROW_ACTIVE = 'hsl(var(--primary) / 0.12)'

function Row({ tab, item, onOpen, picked, onPick, depth = 0, count = 0, expanded = false, onExpand, onMenu, active = false }) {
  const title = item.title || t('list.untitled')
  const when = formatRelativeTime(tab === 'tasks' ? (item.updated_at ?? item.created_at) : item.started_at)
  const meta = [item.agent ?? t('list.noAgent'), when, item.status, item.archived ? t('list.archived') : null].filter(Boolean).join(' · ')
  const { shown, rest } = splitOverflow(item.tags ?? [], ROW_TAGS)
  const others = (item.tags ?? []).slice(shown.length).map((x) => x.name).join(', ')
  return h(
    'li',
    {
      className: 'mtg-row',
      'data-active': active ? 'true' : undefined,
      // The same right-click menu as Timon's own Missions list (missions only).
      onContextMenu: onMenu
        ? (e) => {
            e.preventDefault()
            onMenu(item, { x: e.clientX, y: e.clientY })
          }
        : undefined,
      style: {
        ...S.line,
        gap: 2,
        paddingLeft: 4,
        borderRadius: 6,
        background: active ? ROW_ACTIVE : picked ? 'hsl(var(--muted))' : undefined,
        // A mission launched from another one sits under its main chat.
        ...(depth ? { marginLeft: 14, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, boxShadow: 'inset 1px 0 0 hsl(var(--border))' } : null),
      },
    },
    h(CheckBox, { checked: !!picked, label: t('bulk.selectRow', { title }), onClick: (e) => onPick(item, !!e?.shiftKey) }),
    h(
      'button',
      {
        type: 'button',
        className: active ? 'mtg-open' : 'mtg-hover mtg-open',
        'aria-current': active ? 'true' : undefined,
        style: { ...S.plain, display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0, padding: '4px 6px 4px 4px', borderRadius: 6, opacity: item.archived ? 0.6 : 1 },
        title,
        onClick: () => onOpen(item),
        // The keyboard's menu key or Shift+F10 opens the same menu, under the row.
        onKeyDown: onMenu
          ? (e) => {
              if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
              e.preventDefault()
              const r = e.currentTarget?.getBoundingClientRect?.()
              onMenu(item, r ? { x: r.left + 8, y: r.bottom } : { x: 0, y: 0 })
            }
          : undefined,
      },
      h(
        'span',
        { style: { ...S.line, gap: 6 } },
        tab === 'missions' && item.status === 'running' ? h(WorkingDot) : null,
        h('span', { style: { ...S.ellipsis, display: 'block', fontSize: 13, lineHeight: '18px', fontWeight: 500 } }, title),
      ),
      // Found inside the conversation: what it says around the words searched.
      item.match ? h('span', { title: item.match, style: { ...S.ellipsis, ...S.note, display: 'block', fontStyle: 'italic' } }, item.match) : null,
      h(
        'span',
        { style: { ...S.wrap, rowGap: 2 } },
        h('span', { style: { ...S.ellipsis, ...S.note, flex: '0 1 auto' } }, meta),
        ...shown.map((tag) => h(Pill, { key: tag.id, tag, small: true })),
        rest ? h(More, { key: 'more', count: rest, label: t('list.moreTags', { names: others }), small: true }) : null,
      ),
    ),
    count
      ? h(
          'button',
          {
            type: 'button',
            className: 'mtg-hover',
            'aria-expanded': !!expanded,
            'aria-label': expanded ? t('group.hide', { count }) : t('group.show', { count }),
            title: expanded ? t('group.hide', { count }) : t('group.show', { count }),
            onClick: () => onExpand(item.id),
            style: { ...S.plain, ...S.line, gap: 2, flex: 'none', height: 20, padding: '0 4px 0 6px', marginRight: 2, borderRadius: 999, fontSize: 11, color: expanded ? FG : MUTED, background: 'hsl(var(--muted))' },
          },
          h('span', null, String(count)),
          expanded ? CHEVRON_DOWN : CHEVRON_RIGHT,
        )
      : null,
  )
}

// ---------------------------------------------------------------- right-click menu

/** Timon's own route for a mission, as its Missions list calls it (same session, same rights). */
const missionRoute = (id, rest = '') => `/api/ui/missions/${encodeURIComponent(id)}${rest}`

/** Where Timon opens a conversation in an island: the same content its Missions list opens. */
const chatIsland = (agent, missionId) => ({ type: '@timon/missions:chat', params: { agent, missionId, fresh: false } })

/** Shortened id shown beside "Copy CLI session ID", like Timon's menu. */
const shortId = (id, n = 8) => (id.length > n + 1 ? `${id.slice(0, n)}…` : id)

/**
 * The menu of a mission's row, opened by a right click or the menu key: the entries of
 * Timon's own Missions list (open here or in an island, rename, fork, copy the ids, pin,
 * archive, delete, stop), drawn as inline rows in the panel (D19). `act` runs a gesture
 * and reports its outcome; `pinned` is null while Timon's answer is awaited.
 */
function MissionMenu({ item, pinned, act, onClose }) {
  const [renaming, setRenaming] = React.useState(false)
  const [name, setName] = React.useState(item.title ?? '')
  const running = item.status === 'running'
  const entry = (key, label, iconNode, onSelect, opts = {}) =>
    h(
      'button',
      {
        key,
        type: 'button',
        role: 'menuitem',
        className: 'mtg-hover',
        disabled: opts.disabled,
        title: opts.title,
        onClick: onSelect,
        style: {
          ...S.plain,
          ...S.line,
          gap: 8,
          width: '100%',
          height: 26,
          padding: '0 6px',
          borderRadius: 4,
          fontSize: 12,
          color: opts.danger ? 'hsl(var(--destructive))' : FG,
          opacity: opts.disabled ? 0.5 : 1,
        },
      },
      h('span', { 'aria-hidden': true, style: { display: 'inline-flex', width: 14, color: opts.danger ? 'inherit' : MUTED } }, iconNode),
      h('span', { style: { ...S.ellipsis, flex: 1 } }, label),
      opts.detail ? h('span', { style: { ...S.note, fontFamily: 'ui-monospace, monospace' } }, opts.detail) : null,
    )
  const openButton = (key, label, iconNode, onClick) =>
    h(IconButton, { key, label, onClick }, iconNode)
  const submitRename = (e) => {
    e.preventDefault()
    act('rename', { title: name })
  }
  return h(
    'div',
    { role: 'menu', 'aria-label': t('menu.label', { title: item.title || t('list.untitled') }), style: { ...S.popover, gap: 0, padding: 4 } },
    h(
      'div',
      { style: { ...S.line, gap: 8, height: 28, padding: '0 2px 0 6px' } },
      h('span', { style: { flex: 1, fontSize: 12 } }, t('menu.open')),
      openButton('here', t('menu.openHere'), OPEN_HERE_ICON, () => act('open')),
      openButton('right', t('menu.openRight'), PANEL_RIGHT_ICON, () => act('open', { edge: 'right' })),
      openButton('left', t('menu.openLeft'), PANEL_LEFT_ICON, () => act('open', { edge: 'left' })),
    ),
    renaming
      ? h(
          'form',
          { onSubmit: submitRename, style: { padding: '2px 4px' } },
          h(Input, {
            autoFocus: true,
            value: name,
            maxLength: 200,
            'aria-label': t('menu.renameLabel'),
            placeholder: t('menu.renamePlaceholder'),
            onChange: (e) => setName(e.target.value),
            onKeyDown: (e) => {
              if (e.key !== 'Escape') return
              // Escape leaves the field, not the menu.
              e.preventDefault()
              e.stopPropagation()
              setRenaming(false)
            },
            style: S.field,
          }),
        )
      : entry('rename', t('menu.rename'), PENCIL_ICON, () => setRenaming(true)),
    entry('tags', t('menu.tags'), SMALL_TAG_ICON, () => act('tags')),
    entry('fork', t('menu.fork'), FORK_ICON, () => act('fork')),
    entry('copy-id', t('menu.copyId'), COPY_ICON, () => act('copy', { text: item.id })),
    item.session_id ? entry('copy-session', t('menu.copySession'), COPY_ICON, () => act('copy', { text: item.session_id }), { detail: shortId(item.session_id), title: item.session_id }) : null,
    h(Separator, { key: 'sep' }),
    pinned === true
      ? entry('unpin', t('menu.unpin'), PIN_ICON, () => act('pin', { on: false }))
      : entry('pin', t('menu.pin'), PIN_ICON, () => act('pin', { on: true }), { disabled: pinned === null }),
    item.archived ? entry('restore', t('menu.restore'), archiveIcon(14), () => act('archive', { on: false })) : entry('archive', t('menu.archive'), archiveIcon(14), () => act('archive', { on: true })),
    running ? null : entry('delete', t('menu.delete'), TRASH_ICON, () => act('delete'), { danger: true }),
    running ? entry('stop', t('menu.stop'), STOP_ICON, () => act('stop'), { danger: true }) : null,
  )
}

/**
 * "New mission", like the pen of Timon's Missions list: the list of agents to start a blank
 * conversation with (by project, orchestrator first), searched by name; a single agent opens
 * straight away. The agents come from Timon's own route, with the person's session.
 */
function NewMission({ onStart }) {
  const [open, setOpen] = React.useState(false)
  const [groups, setGroups] = React.useState(null)
  const [query, setQuery] = React.useState('')
  const [failed, setFailed] = React.useState(false)
  const ref = React.useRef(null)
  const load = () =>
    fetch('/api/ui/agents', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body) => newMissionChoices(body?.agents))
  const click = async () => {
    if (open) return setOpen(false)
    setQuery('')
    setFailed(false)
    try {
      const list = await load()
      const all = list.flatMap((g) => g.agents)
      if (all.length === 1) return onStart(all[0].name)
      setGroups(list)
    } catch {
      setGroups([])
      setFailed(true)
    }
    setOpen(true)
  }
  const shown = (Array.isArray(groups) ? groups : [])
    .map((g) => ({ ...g, agents: matchOptions(g.agents.map((a) => ({ ...a, id: a.name })), query) }))
    .filter((g) => g.agents.length)
  const first = shown[0]?.agents[0]
  const pick = (name) => {
    setOpen(false)
    onStart(name)
  }
  return h(
    React.Fragment,
    null,
    h(
      'button',
      {
        ref,
        type: 'button',
        className: 'mtg-hover',
        'aria-label': t('newMission.label'),
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        title: t('newMission.label'),
        onClick: click,
        style: { ...S.plain, width: 22, height: 22, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: MUTED, boxShadow: 'inset 0 0 0 1px hsl(var(--border))' },
      },
      PEN_ICON,
    ),
    h(
      AnchoredPopover,
      { open, onClose: () => setOpen(false), anchorRef: ref, placement: 'below', label: t('newMission.with'), width: 240, maxHeight: 360 },
      h(
        'div',
        { style: { ...S.popover, gap: 0, padding: 4 } },
        h('span', { style: { ...S.note, padding: '2px 6px 4px', fontWeight: 500 } }, t('newMission.with')),
        h(Input, {
          autoFocus: true,
          value: query,
          placeholder: t('filter.find'),
          'aria-label': t('newMission.find'),
          onChange: (e) => setQuery(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter' && first) {
              e.preventDefault()
              pick(first.name)
            } else if (e.key === 'Escape' && query) {
              e.preventDefault()
              e.stopPropagation()
              setQuery('')
            }
          },
          style: { ...S.field, marginBottom: 4 },
        }),
        failed
          ? h('span', { role: 'alert', style: { ...S.note, padding: '4px 6px' } }, t('newMission.failed'))
          : shown.length
            ? shown.map((g) =>
                h(
                  'div',
                  { key: g.project ?? '', role: 'group', 'aria-label': g.project ?? t('newMission.noProject'), style: { display: 'flex', flexDirection: 'column' } },
                  h('span', { style: { ...S.note, padding: '4px 6px 2px', fontSize: 10.5 } }, g.project ?? t('newMission.noProject')),
                  g.agents.map((a) =>
                    h(
                      'button',
                      {
                        key: a.name,
                        type: 'button',
                        className: 'mtg-hover',
                        onClick: () => pick(a.name),
                        title: a.name,
                        style: { ...S.plain, display: 'flex', flexDirection: 'column', width: '100%', padding: '4px 6px', borderRadius: 4 },
                      },
                      h('span', { style: { ...S.ellipsis, fontSize: 12, fontWeight: 500 } }, a.name),
                      a.role ? h('span', { style: { ...S.ellipsis, ...S.note, fontSize: 10.5 } }, a.role) : null,
                    ),
                  ),
                ),
              )
            : h('span', { style: { ...S.note, padding: '4px 6px' } }, Array.isArray(groups) && groups.length ? t('filter.noMatch') : t('newMission.none')),
      ),
    ),
  )
}

/**
 * Takes the place of the tabs and search line while rows are picked: "N selected", Tag
 * (opens the tag panel), Archive / Unarchive (missions only) and ✕ (Escape does the same).
 */
function SelectionBar({ count, tab, busy, tagRef, tagOpen, onTag, archiveTo, onArchive, onClear }) {
  return h(
    'div',
    { role: 'group', 'aria-label': t('bulk.bar'), style: { ...S.line, gap: 2, height: 26, minWidth: 0, flex: '1 1 100%' } },
    h('span', { role: 'status', style: { ...S.ellipsis, flex: 1, fontSize: 12, fontWeight: 500, paddingLeft: 2 } }, t('bulk.count', { count })),
    h(IconButton, { label: t('bulk.tag'), buttonRef: tagRef, expanded: tagOpen, onClick: busy ? undefined : onTag }, SMALL_TAG_ICON),
    tab === 'missions'
      ? h(IconButton, { label: archiveTo ? t('bulk.archive') : t('bulk.unarchive'), pressed: !archiveTo, onClick: busy ? undefined : onArchive }, archiveIcon(14))
      : null,
    h(IconButton, { label: t('bulk.clear'), onClick: onClear }, CLOSE_ICON),
  )
}

function Settings({ rules, onChange, tags, call, onTagsChanged, chatCard, onChatCard }) {
  return h(
    'div',
    { style: { ...S.popover, gap: 10, padding: 10, fontSize: 12 } },
    h(
      'div',
      { style: { ...S.line, gap: 8 } },
      h(Switch, { checked: !!chatCard, 'aria-label': t('open.chatCard'), onCheckedChange: (v) => onChatCard(!!v) }),
      h('span', { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } }, h('span', null, t('open.chatCard')), h('span', { style: S.note }, t('open.chatCardHint'))),
    ),
    h(Separator, null),
    h('strong', { style: { fontSize: 12, fontWeight: 600 } }, t('rules.title')),
    RULE_KINDS.map((kind) => {
      const rule = rules.find((r) => r.kind === kind)
      if (!rule) return null
      const kindLabel = t(`rules.kind.${kind}`)
      return h(
        'div',
        { key: kind, style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        h(
          'div',
          { style: { ...S.line, gap: 8 } },
          h(Switch, { checked: !!rule.enabled, 'aria-label': t('rules.toggle', { kind: kindLabel }), onCheckedChange: (v) => onChange(kind, { enabled: !!v }) }),
          h('span', { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } }, h('span', null, kindLabel), h('span', { style: S.note }, t(`rules.help.${kind}`))),
        ),
        h(Palette, { value: rule.color, custom: true, label: t('rules.color', { kind: kindLabel }), onPick: (color) => onChange(kind, { color }) }),
      )
    }),
    h('span', { style: S.note }, t('rules.intro')),
    h(Separator, null),
    h(TagManager, { tags: tags ?? [], call, onChanged: onTagsChanged }),
    h(Separator, null),
    h(DataLine, { call, onImported: onTagsChanged }),
    h(Separator, null),
    h('div', { style: S.note }, h('strong', { style: { color: FG, fontWeight: 500 } }, t('setup.title')), h('div', null, t('setup.body', { skill: FEATURE_SKILL }))),
  )
}

/** Asks before a destructive gesture, in Timon's own dialog when the host has it. */
async function confirmDelete(name) {
  if (typeof confirmAction === 'function') {
    return confirmAction({ title: t('views.deleteTitle', { name }), description: t('views.deleteConfirm'), confirmLabel: t('views.delete'), destructive: true })
  }
  return typeof window === 'undefined' || !window.confirm || window.confirm(`${t('views.deleteTitle', { name })} ${t('views.deleteConfirm')}`)
}

/**
 * Saved views as compact chips: "All", each view (its "…" menu shows on hover or focus),
 * then "+" which saves the current filters under a name typed in a small popover.
 */
function Views({ views, current, onApply, onReset, call, onChange, trailing, after }) {
  const [editor, setEditor] = React.useState(null) // { mode: 'create' } | { mode: 'rename', view }
  const [name, setName] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const plusRef = React.useRef(null)
  const renameRef = React.useRef(null)
  const chips = React.useRef({})
  const keepFocus = React.useRef(false) // rename chosen in a menu: the menu must not take the focus back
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
  const close = () => {
    setEditor(null)
    setError('')
  }
  const openCreate = () => {
    setName('')
    setError('')
    setEditor((cur) => (cur?.mode === 'create' ? null : { mode: 'create' }))
  }
  const openRename = (view) => {
    renameRef.current = chips.current[view.id] ?? null
    keepFocus.current = true
    setName(view.name)
    setError('')
    // After the menu has closed and given its focus back, so the field keeps it.
    setTimeout(() => setEditor({ mode: 'rename', view }), 0)
  }
  const submit = (e) => {
    e.preventDefault()
    if (busy || !editor) return
    const renaming = editor.mode === 'rename' ? editor.view : null
    const v = validViewName(name, views, renaming?.id)
    if (v.error) return setError(t(`views.error.${v.error}`))
    run(async () => {
      if (renaming) {
        const body = await call(`views/${renaming.id}`, { method: 'PATCH', headers: json, body: JSON.stringify({ name: v.name }) })
        if (body?.view) onChange(views.map((x) => (x.id === renaming.id ? body.view : x)))
      } else {
        const body = await call('views', { method: 'POST', headers: json, body: JSON.stringify({ name: v.name, filter: current }) })
        onChange(body?.view ? [...views, body.view] : views)
      }
      setName('')
      setEditor(null)
    })
  }
  const update = (view) =>
    run(async () => {
      const body = await call(`views/${view.id}`, { method: 'PATCH', headers: json, body: JSON.stringify({ filter: current }) })
      if (body?.view) onChange(views.map((x) => (x.id === view.id ? body.view : x)))
    })
  const move = (view, step) => {
    const ids = moveId(views.map((x) => x.id), view.id, step)
    run(async () => {
      const body = await call('views/order', { method: 'PUT', headers: json, body: JSON.stringify({ ids }) })
      if (Array.isArray(body?.views)) onChange(body.views)
    })
  }
  const remove = async (view) => {
    if (!(await confirmDelete(view.name))) return
    run(async () => {
      await call(`views/${view.id}`, { method: 'DELETE' })
      onChange(views.filter((x) => x.id !== view.id))
    })
  }

  const chipStyle = (active) => ({
    ...S.line,
    gap: 0,
    height: 22,
    maxWidth: 160,
    borderRadius: 999,
    fontSize: 12,
    color: active ? FG : MUTED,
    background: active ? 'hsl(var(--muted))' : 'transparent',
    boxShadow: `inset 0 0 0 1px hsl(var(--border))`,
  })
  const chipButton = (active) => ({ ...S.plain, ...S.ellipsis, height: 22, lineHeight: '22px', padding: '0 8px', borderRadius: 999, fontWeight: active ? 500 : 400 })
  const allActive = sameFilter(current, NO_FILTER)

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
    h(
      'div',
      { style: { ...S.line, alignItems: 'flex-start', gap: 6 } },
      h(
      'div',
      { role: 'group', 'aria-label': t('views.title'), style: { ...S.wrap, flex: 1 } },
      h(
        'span',
        { style: chipStyle(allActive) },
        h('button', { type: 'button', className: 'mtg-plain', style: chipButton(allActive), 'aria-pressed': allActive, 'aria-label': t('views.allLabel'), onClick: onReset }, t('views.all')),
      ),
      views.map((view, i) => {
        const active = !allActive && sameFilter(view.filter, current)
        return h(
          'span',
          { key: view.id, className: 'mtg-chip', ref: (el) => (chips.current[view.id] = el), style: { ...chipStyle(active), paddingRight: 2 } },
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-plain',
              style: { ...chipButton(active), paddingRight: 2 },
              'aria-pressed': active,
              'aria-label': active ? t('views.active', { name: view.name }) : t('views.apply', { name: view.name }),
              title: view.name,
              onClick: () => onApply(view),
            },
            view.name,
          ),
          h(
            DropdownMenu,
            null,
            h(
              DropdownMenuTrigger,
              { asChild: true },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-more mtg-plain',
                  disabled: busy,
                  'aria-label': t('views.menu', { name: view.name }),
                  style: { ...S.plain, width: 18, height: 18, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: MUTED, flex: 'none' },
                },
                MORE_ICON,
              ),
            ),
            h(
              DropdownMenuContent,
              {
                align: 'start',
                sideOffset: 4,
                style: { minWidth: 180, fontSize: 12 },
                onCloseAutoFocus: (e) => {
                  if (!keepFocus.current) return
                  keepFocus.current = false
                  e.preventDefault()
                },
              },
              h(DropdownMenuItem, { onSelect: () => update(view) }, t('views.update')),
              h(DropdownMenuItem, { onSelect: () => openRename(view) }, t('views.rename')),
              h(DropdownMenuItem, { disabled: i === 0, onSelect: () => move(view, -1) }, t('views.up')),
              h(DropdownMenuItem, { disabled: i === views.length - 1, onSelect: () => move(view, 1) }, t('views.down')),
              h(DropdownMenuSeparator, null),
              h(DropdownMenuItem, { style: { color: 'hsl(var(--destructive))' }, onSelect: () => remove(view) }, t('views.delete')),
            ),
          ),
        )
      }),
      h(
        'button',
        {
          ref: plusRef,
          type: 'button',
          className: 'mtg-hover',
          'aria-label': t('views.add'),
          'aria-expanded': editor?.mode === 'create',
          title: t('views.add'),
          onClick: openCreate,
          style: { ...S.plain, width: 22, height: 22, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: MUTED, boxShadow: 'inset 0 0 0 1px hsl(var(--border))' },
        },
        PLUS_ICON,
      ),
      after ?? null,
      ),
      trailing ? h('div', { style: { ...S.line, gap: 0, flex: 'none' } }, trailing) : null,
    ),
    error && !editor ? h('div', { role: 'alert', style: S.note }, error) : null,
    h(
      AnchoredPopover,
      {
        open: !!editor,
        onClose: close,
        anchorRef: editor?.mode === 'rename' ? renameRef : plusRef,
        placement: 'below',
        label: editor?.mode === 'rename' ? t('views.renameTitle') : t('views.add'),
        width: 220,
        sheet: true,
      },
      h(
        'form',
        { style: S.popover, onSubmit: submit },
        h(Input, {
          autoFocus: true,
          value: name,
          maxLength: 120,
          placeholder: t('views.namePlaceholder'),
          'aria-label': t('views.name'),
          onChange: (e) => setName(e.target.value),
          style: S.field,
        }),
        h('span', { style: S.note }, editor?.mode === 'rename' ? t('views.renameHint') : t('views.saveHint')),
        error ? h('div', { role: 'alert', style: { ...S.note, color: 'hsl(var(--destructive))' } }, error) : null,
      ),
    ),
  )
}

// ---------------------------------------------------------------- tag management and data (D17)

const JSON_HEADERS = { 'content-type': 'application/json' }
const countsOf = (tag) => ({ missions: t('manage.missions', { count: tag.mission_count ?? 0 }), tasks: t('manage.tasks', { count: tag.task_count ?? 0 }) })

/** Asks before a gesture, in Timon's own dialog when the host has it. */
async function confirmWith({ title, description, confirmLabel, destructive }) {
  if (typeof confirmAction === 'function') return confirmAction({ title, description, confirmLabel, destructive })
  return typeof window === 'undefined' || !window.confirm || window.confirm(`${title} ${description}`)
}

/**
 * Every tag on one line: dot, name, "missions·tasks" in grey, and a "…" (shown on hover or
 * focus) that opens a row of actions under the line: rename in place, recolour, merge into
 * another tag, delete. The row lives in the panel itself, never in a menu: this list sits in
 * the gear's AnchoredPopover, and a DropdownMenu there opened under it (z-50 < z-60) and
 * closed it on any press (D19). One row open at a time; Escape closes it, not the popover.
 *
 * A merge or delete asks through `confirmAction`, whose dialog is outside the panel: a press
 * in it closes the popover and unmounts this list. What follows the answer only uses `call`
 * and `onChanged` (the widget's), so the request and the reload still run; the state setters
 * left over are no-ops once unmounted.
 */
function TagManager({ tags, call, onChanged }) {
  const [open, setOpen] = React.useState(null) // { id, mode: 'actions' | 'rename' | 'color' | 'merge' }
  const [name, setName] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const moreButtons = React.useRef({}) // tag id -> its "…", which gets the focus back on Escape
  const sorted = mergeTargets(tags, null)

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(String(err?.message) === '409' ? t('chat.error.exists') : t('errors.unavailable'))
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    setOpen(null)
    setError('')
  }
  /** "…": opens this tag's row (closing any other), or closes it when it is open. */
  const toggleRow = (tag) => {
    setError('')
    setOpen((cur) => (cur?.id === tag.id ? null : { id: tag.id, mode: 'actions' }))
  }
  /** An action of the row: opens its editor under the line, or folds it back when open. */
  const choose = (tag, mode) => {
    setName(tag.name)
    setError('')
    setOpen((cur) => ({ id: tag.id, mode: cur?.id === tag.id && cur.mode === mode ? 'actions' : mode }))
  }
  // Escape anywhere in an open row (actions, rename field, palette, merge list) closes the
  // row only: it must not reach the popover, which a second Escape then closes.
  const onRowKey = (tag) => (e) => {
    if (e.key !== 'Escape' || open?.id !== tag.id) return
    e.preventDefault()
    e.stopPropagation()
    close()
    moreButtons.current[tag.id]?.focus?.()
  }
  const done = () => {
    close()
    onChanged()
  }
  const patch = (tag, body) => run(async () => {
    await call(`tags/${tag.id}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(body) })
    done()
  })
  const rename = (tag) => {
    const v = validNewTag(name, tags.filter((x) => x.id !== tag.id))
    if (v.error) return setError(t(`chat.error.${v.error}`))
    if (v.name === tag.name) return close()
    patch(tag, { name: v.name })
  }
  const merge = async (from, into) => {
    const { missions, tasks } = countsOf(from)
    const ok = await confirmWith({
      title: t('manage.mergeTitle', { from: from.name, into: into.name }),
      description: t('manage.mergeBody', { missions, tasks, from: from.name, into: into.name }),
      confirmLabel: t('manage.mergeConfirm'),
    })
    if (!ok) return
    run(async () => {
      await call(`tags/${from.id}/merge`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ intoId: into.id }) })
      done()
    })
  }
  const remove = async (tag) => {
    const { missions, tasks } = countsOf(tag)
    const ok = await confirmWith({ title: t('manage.deleteTitle', { name: tag.name }), description: t('manage.deleteBody', { missions, tasks }), confirmLabel: t('manage.delete'), destructive: true })
    if (!ok) return
    run(async () => {
      await call(`tags/${tag.id}`, { method: 'DELETE' })
      done()
    })
  }

  /** A compact text button of the action row; `pressed` while its editor is open. */
  const actionButton = (label, onClick, { pressed, disabled, danger } = {}) =>
    h(
      'button',
      {
        type: 'button',
        className: 'mtg-hover',
        'aria-pressed': pressed === undefined ? undefined : pressed,
        disabled,
        onClick,
        style: {
          ...S.plain,
          height: 20,
          padding: '0 6px',
          borderRadius: 4,
          fontSize: 11.5,
          lineHeight: '20px',
          whiteSpace: 'nowrap',
          color: danger ? 'hsl(var(--destructive))' : pressed ? FG : MUTED,
          fontWeight: pressed ? 500 : 400,
          background: pressed ? 'hsl(var(--muted))' : undefined,
          opacity: disabled ? 0.5 : 1,
          cursor: disabled ? 'default' : 'pointer',
        },
      },
      label,
    )

  const row = (tag) => {
    const mode = open?.id === tag.id ? open.mode : null
    const { missions, tasks } = countsOf(tag)
    const countLabel = t('manage.countLabel', { missions, tasks })
    const rowId = `mission-tags-actions-${tag.id}`
    return h(
      'div',
      { key: tag.id, style: { display: 'flex', flexDirection: 'column', gap: 2 }, onKeyDown: onRowKey(tag) },
      h(
        'div',
        { className: 'mtg-chip mtg-hover', style: { ...S.line, gap: 6, height: 24, padding: '0 2px 0 6px', borderRadius: 4, fontSize: 12, background: mode ? 'hsl(var(--muted))' : undefined } },
        dot(tag.color, 8),
        mode === 'rename'
          ? h(Input, {
              autoFocus: true,
              value: name,
              maxLength: 120,
              'aria-label': t('manage.renameLabel', { name: tag.name }),
              onChange: (e) => setName(e.target.value),
              // Enter renames; Escape bubbles to the row, which closes without closing the popover.
              onKeyDown: (e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  rename(tag)
                }
              },
              style: { ...S.field, height: 22, flex: 1, minWidth: 0 },
            })
          : h('span', { style: { ...S.ellipsis, flex: 1 }, title: tag.name }, tag.name),
        h('span', { style: { ...S.note, flex: 'none' }, title: countLabel, 'aria-label': countLabel }, t('manage.count', { missions: tag.mission_count ?? 0, tasks: tag.task_count ?? 0 })),
        h(
          'button',
          {
            ref: (el) => {
              moreButtons.current[tag.id] = el
            },
            type: 'button',
            className: 'mtg-more mtg-plain',
            disabled: busy,
            'aria-label': t('manage.menu', { name: tag.name }),
            'aria-expanded': !!mode,
            'aria-controls': mode ? rowId : undefined,
            onClick: () => toggleRow(tag),
            style: { ...S.plain, width: 18, height: 18, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: mode ? FG : MUTED, flex: 'none' },
          },
          MORE_ICON,
        ),
      ),
      mode
        ? h(
            'div',
            { id: rowId, role: 'group', 'aria-label': t('manage.actions', { name: tag.name }), style: { ...S.wrap, gap: 2, padding: '0 0 2px 16px' } },
            actionButton(t('manage.rename'), () => choose(tag, 'rename'), { pressed: mode === 'rename', disabled: busy }),
            actionButton(t('manage.color'), () => choose(tag, 'color'), { pressed: mode === 'color', disabled: busy }),
            actionButton(t('manage.merge'), () => choose(tag, 'merge'), { pressed: mode === 'merge', disabled: busy || tags.length < 2 }),
            actionButton(t('manage.delete'), () => remove(tag), { danger: true, disabled: busy }),
          )
        : null,
      mode === 'rename' ? h('span', { style: { ...S.note, paddingLeft: 20 } }, t('manage.renameHint')) : null,
      mode === 'color'
        ? h('div', { style: { padding: '2px 0 4px 20px' } }, h(Palette, { value: tag.color, label: t('manage.colorLabel', { name: tag.name }), onPick: (color) => patch(tag, { color }) }))
        : null,
      mode === 'merge'
        ? h(
            'div',
            { role: 'group', 'aria-label': t('manage.mergeLabel', { name: tag.name }), style: { display: 'flex', flexDirection: 'column', margin: '0 0 4px 14px', paddingLeft: 4, borderLeft: HAIRLINE } },
            mergeTargets(tags, tag.id).length
              ? mergeTargets(tags, tag.id).map((into) => h(TagOption, { key: into.id, tag: into, checked: false, disabled: busy, onToggle: () => merge(tag, into) }))
              : h('span', { style: S.note }, t('manage.mergeNone')),
          )
        : null,
    )
  }

  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
    h('strong', { style: { fontSize: 12, fontWeight: 600 } }, t('manage.title')),
    sorted.length
      ? h('div', { style: { display: 'flex', flexDirection: 'column', maxHeight: 220, overflowY: 'auto', margin: '0 -4px', padding: '0 4px' } }, sorted.map(row))
      : h('span', { style: S.note }, t('manage.empty')),
    error ? h('div', { role: 'alert', style: { ...S.note, color: 'hsl(var(--destructive))' } }, error) : null,
  )
}

/** "Data" line: Export downloads the account's tagging as JSON; Import… merges a file in. */
function DataLine({ call, onImported }) {
  const [message, setMessage] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const file = React.useRef(null)

  const download = async () => {
    setBusy(true)
    setMessage('')
    try {
      const data = await call('export')
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = exportFileName()
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setMessage(t('errors.unavailable'))
    } finally {
      setBusy(false)
    }
  }
  const pick = async (e) => {
    const chosen = e.target.files?.[0]
    e.target.value = ''
    if (!chosen) return
    const data = readExport(await chosen.text())
    if (!data) return setMessage(t('data.error.file'))
    setBusy(true)
    setMessage(t('data.importing'))
    try {
      const body = await call('import', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ data, mode: 'merge' }) })
      setMessage(t('data.summary', { created: body?.created ?? 0, merged: body?.merged ?? 0, assigned: body?.assigned ?? 0, skipped: body?.skipped ?? 0 }))
      onImported()
    } catch (err) {
      const status = String(err?.message)
      setMessage(status === '400' ? t('data.error.format') : status === '413' ? t('data.error.large') : t('errors.unavailable'))
    } finally {
      setBusy(false)
    }
  }
  const small = { height: 22, padding: '0 8px', fontSize: 12 }
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
    h(
      'div',
      { style: { ...S.line, gap: 4 } },
      h('strong', { style: { fontSize: 12, fontWeight: 600, flex: 1 } }, t('data.title')),
      h(Button, { type: 'button', variant: 'ghost', size: 'sm', disabled: busy, title: t('data.exportLabel'), onClick: download, style: small }, t('data.export')),
      h(Button, { type: 'button', variant: 'ghost', size: 'sm', disabled: busy, title: t('data.importLabel'), onClick: () => file.current?.click(), style: small }, t('data.import')),
      h('input', { ref: file, type: 'file', accept: 'application/json,.json', tabIndex: -1, 'aria-hidden': true, style: { display: 'none' }, onChange: pick }),
    ),
    message ? h('div', { role: 'status', style: S.note }, message) : null,
  )
}

// ---------------------------------------------------------------- chat buttons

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

/**
 * Narrow tag panel: every tag on one clickable line (dot, name, check), then one
 * "New tag…" field with its colour dot. Enter creates the tag and hands it to `onCreated`.
 * Shared by the chat's Tag button (one mission) and the widget's selection bar (many rows):
 * `stateOf(tagId)` gives true, false or 'mixed'; `onToggle(tag)` writes.
 */
function TagPanel({ open, onClose, anchorRef, call, label, tab = 'missions', stateOf, onToggle, onCreated }) {
  const [all, setAll] = React.useState([])
  const [name, setName] = React.useState('')
  const [color, setColor] = React.useState(DEFAULT_NEW_COLOR)
  const [colors, setColors] = React.useState(false)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)

  const loadTags = () =>
    call('tags')
      .then((b) => setAll(Array.isArray(b?.tags) ? b.tags : []))
      .catch(() => setError(t('errors.unavailable')))

  React.useEffect(() => {
    if (open) loadTags()
    else setColors(false)
  }, [open])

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
  const create = (e) => {
    e.preventDefault()
    if (busy) return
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
      setColors(false)
      if (tag) {
        setAll((cur) => [...cur, tag])
        await onCreated(tag)
      }
    })
  }

  return h(
    AnchoredPopover,
    { open, onClose, anchorRef, placement: 'below', label, width: 240, sheet: true },
    h(
      'div',
      { style: { ...S.popover, padding: 4, gap: 4 } },
      all.length
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', maxHeight: 240, overflowY: 'auto' } },
            sortTags(all, tab).map((tag) => h(TagOption, { key: tag.id, tag, checked: stateOf(tag.id), disabled: busy, onToggle: () => run(() => onToggle(tag)) })),
          )
        : h('span', { style: { ...S.note, padding: '4px 6px' } }, t('chat.noTags')),
      h(
        'form',
        { style: { ...S.line, gap: 6, padding: '4px 4px 2px', borderTop: all.length ? HAIRLINE : 'none' }, onSubmit: create },
        h('button', {
          type: 'button',
          className: 'mtg-plain',
          'aria-label': t('chat.newColor'),
          'aria-expanded': colors,
          title: t('chat.newColor'),
          onClick: () => setColors((v) => !v),
          style: { ...S.plain, width: 14, height: 14, borderRadius: 999, background: color, flex: 'none', boxShadow: colors ? `0 0 0 2px hsl(var(--background)), 0 0 0 3.5px ${color}` : 'none' },
        }),
        h(Input, {
          value: name,
          maxLength: 120,
          placeholder: t('chat.newName'),
          'aria-label': t('chat.newName'),
          onChange: (e) => setName(e.target.value),
          style: { ...S.field, flex: 1, minWidth: 0 },
        }),
      ),
      colors
        ? h(
            'div',
            { style: { padding: '2px 4px 4px 24px' } },
            h(Palette, {
              value: color,
              label: t('chat.newColor'),
              onPick: (c) => {
                setColor(c)
                setColors(false)
              },
            }),
          )
        : null,
      error ? h('div', { role: 'alert', style: { ...S.note, padding: '0 6px 4px', color: 'hsl(var(--destructive))' } }, error) : null,
    ),
  )
}

/** The chat's Tag button: the tag panel over the one mission of the conversation. */
function TagControl({ states, call, missionId }) {
  const { value } = useMissionState(states, missionId)
  const [open, setOpen] = React.useState(false)
  const anchor = React.useRef(null)
  const current = (value?.tags ?? []).map((x) => x.id)
  return h(
    React.Fragment,
    null,
    h('span', { ref: anchor, style: { display: 'inline-flex' } }, h(MessageActionButton, { label: t('chat.tag'), pressed: open, active: current.length > 0, onClick: () => setOpen((v) => !v) }, TAG_ICON)),
    h(TagPanel, {
      open,
      onClose: () => setOpen(false),
      anchorRef: anchor,
      call,
      label: t('chat.tagTitle'),
      stateOf: (id) => current.includes(id),
      onToggle: (tag) => states.setTags(missionId, toggleId(current, tag.id)),
      onCreated: (tag) => states.setTags(missionId, [...current, tag.id]),
    }),
  )
}

function ArchiveControl({ states, missionId }) {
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
  return h(MessageActionButton, { label: archived ? t('chat.unarchive') : t('chat.archive'), pressed: archived, active: archived, onClick }, archiveIcon(16))
}

// ---------------------------------------------------------------- entry point

/** @param {any} ctx  Timon ClientContext */
export function apply(ctx) {
  async function call(path, init) {
    const res = await ctx.api(path, init)
    if (!res.ok) throw new Error(String(res.status))
    return res.status === 204 ? null : res.json()
  }

  // A pushState fires no event: the widgets learn of it through this one.
  const MOVED = 'mission-tags:moved'
  /** The mission named by an address on the chat page, or null. */
  const missionOf = (href) => {
    try {
      const u = new URL(href, 'http://x')
      return u.pathname === '/chat' ? u.searchParams.get('mission') : null
    } catch {
      return null
    }
  }
  const pageOf = (href) => {
    try {
      return new URL(href).pathname
    } catch {
      return null
    }
  }
  const missionOnScreen = () => {
    const here = globalThis.window?.location?.href
    if (!here) return lastOpened
    return missionOf(here) ?? (inCard && pageOf(here) === inCard.page ? inCard.id : null)
  }
  /** Without a page (tests), the last mission opened stands for the one on screen. */
  let lastOpened = null
  /** The mission the cockpit's chat card took, on the page it was taken from. */
  let inCard = null

  /**
   * Shows a row's mission: in the cockpit's agent-chat card when the person wants it and
   * the host has `openChat` (client API 22) and takes it, else on the chat page.
   */
  function openRow(tab, item, setting) {
    if (openMode({ setting, available: typeof timonUi.openChat === 'function', tab, item }) === 'chat-card') {
      const missionId = tab === 'missions' ? item.id : item.mission_id
      let taken = false
      try {
        taken = timonUi.openChat({ agent: item.agent, missionId }) === true
      } catch {
        taken = false
      }
      if (taken) {
        lastOpened = missionId
        const here = globalThis.window?.location?.href
        inCard = here ? { id: missionId, page: pageOf(here) } : null
        return
      }
    }
    openHref(targetPath(tab, item))
  }

  /**
   * Opens a Timon address the way Timon's own Missions list does: from a chat to another
   * chat, a `pushState` (Next follows it, only the conversation is re-keyed, the islands
   * and this widget stay mounted); the same address, nothing; anything else, `ctx.navigate`.
   */
  function openHref(href) {
    lastOpened = missionOf(href) ?? lastOpened
    inCard = null
    const win = globalThis.window
    const here = win?.location?.href
    const mode = here && win.history ? chatNavigationMode(href, here) : 'reload'
    if (mode === 'none') return
    if (mode === 'history') {
      const to = new URL(href, here)
      win.history.pushState(null, '', `${to.pathname}${to.search}${to.hash}`)
      win.dispatchEvent?.(new Event(MOVED))
      return
    }
    ctx.navigate(href)
  }

  // `handle` from API 17, `poignee` before: the island's drag handle and menu.
  function MissionTagsWidget({ className, handle, poignee }) {
    // The filter on screen outlives the widget: Timon remounts it when a mission opens in
    // another project's workspace, or reloads the page; the browser tab keeps it.
    const [tab, setTab] = usePref('tab', 'missions', 'sessionStorage')
    const [selected, setSelected] = usePref('tags', [], 'sessionStorage')
    const [match, setMatch] = usePref('match', 'all', 'sessionStorage')
    const [text, setText] = usePref('text', '', 'sessionStorage')
    const [q, setQ] = React.useState(text)
    const [archives, setArchives] = usePref('archives', false, 'sessionStorage')
    const [agents, setAgents] = usePref('agents', [], 'sessionStorage')
    const [agentFacet, setAgentFacet] = React.useState([])
    // Main chats whose launched missions are shown (collapsed by default).
    const [expanded, setExpanded] = usePref('expanded', [], 'sessionStorage')
    // The mission on screen in the chat, highlighted in the list.
    const [onScreen, setOnScreen] = React.useState(missionOnScreen)
    React.useEffect(() => {
      const win = globalThis.window
      if (!win?.location) return undefined
      const sync = () => setOnScreen(missionOnScreen())
      win.addEventListener('popstate', sync)
      win.addEventListener(MOVED, sync)
      // Timon's own links (its Missions list) move the page without telling anyone.
      const id = setInterval(sync, 1000)
      return () => {
        win.removeEventListener('popstate', sync)
        win.removeEventListener(MOVED, sync)
        clearInterval(id)
      }
    }, [])
    // The tag and agent dropdowns show by default; the filter icon hides them (picked values stay as pills).
    const [filtersOpen, setFiltersOpen] = usePref('filters', true)
    // The whole search and filter block folds into a one-line summary.
    const [collapsed, setCollapsed] = usePref('collapsed', false)
    // A mission clicked shows in the cockpit's chat card (Timon with client API 22), not on /chat.
    const [chatCard, setChatCard] = usePref('openInChatCard', true)
    // Right-click menu of a mission row: the row, where it opened, and its pin in Timon.
    const [menu, setMenu] = React.useState(null)
    const [pinned, setPinned] = React.useState(null)
    const menuAnchor = React.useRef(null)
    // Where the last right click happened (the menu and the tag panel open from it), and the
    // mission whose tags the panel shows.
    const [menuAt, setMenuAt] = React.useState({ x: 0, y: 0 })
    const [tagging, setTagging] = React.useState(null)
    const [tags, setTags] = React.useState([])
    const [rules, setRules] = React.useState([])
    const [views, setViews] = React.useState([])
    const [items, setItems] = React.useState([])
    const [truncated, setTruncated] = React.useState(false)
    const [status, setStatus] = React.useState('loading')
    const [settings, setSettings] = React.useState(false)
    const [tick, setTick] = React.useState(0)
    const latest = React.useRef(0)
    const gear = React.useRef(null)
    // Bulk selection (rows picked with their box), distinct from `selected` (the tag filter).
    const [picks, setPicks] = React.useState(NO_SELECTION)
    const [bulkTags, setBulkTags] = React.useState(false)
    const [bulkBusy, setBulkBusy] = React.useState(false)
    const [notice, setNotice] = React.useState('')
    const bulkTagRef = React.useRef(null)
    const rootRef = React.useRef(null)

    // Debounce the search box: one request per pause, not per key.
    React.useEffect(() => {
      const id = setTimeout(() => setQ(text), 250)
      return () => clearTimeout(id)
    }, [text])

    // Tags, rules and views: on mount and on refresh.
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
      call(buildListPath(tab, { tags: selected, match, q, archives, agents }))
        .then((body) => {
          if (mine !== latest.current) return
          const list = tab === 'tasks' ? body?.tasks : body?.missions
          setItems(Array.isArray(list) ? list : [])
          if (tab === 'missions') setAgentFacet(Array.isArray(body?.agents) ? body.agents : [])
          setTruncated(!!body?.window?.truncated)
          setStatus('ready')
        })
        .catch(() => mine === latest.current && setStatus('error'))
    }, [tab, selected, match, q, archives, agents, tick])

    // Missions are grouped under the main chat that launched them; tasks stay flat.
    const rows = tab === 'missions' ? visibleRows(groupByMainChat(items), expanded) : items.map((item) => ({ item, depth: 0, count: 0 }))
    const shown = rows.map((r) => r.item)

    // A picked row that leaves the screen (filter, archive, a group folded) leaves the
    // selection: a bulk action never reaches a row the person cannot see.
    React.useEffect(() => {
      setPicks((cur) => keepListed(cur, shown))
    }, [items, expanded, tab])

    const clearPicks = () => {
      setPicks(NO_SELECTION)
      setBulkTags(false)
    }
    const pickedItems = items.filter((item) => picks.ids.includes(item.id))
    const order = shown.map((item) => item.id)
    const pick = (item, shift) => setPicks((cur) => ({ ids: pickRange(order, cur.ids, cur.anchor, item.id, shift), anchor: item.id }))
    const pickAll = () => setPicks((cur) => ({ ids: toggleVisible(order, cur.ids), anchor: null }))

    /** One bulk request for the picked rows; the answer is applied to the list in place. */
    const runBulk = async (body) => {
      if (bulkBusy) return
      setBulkBusy(true)
      setNotice('')
      const kind = tab === 'tasks' ? 'tasks' : 'missions'
      try {
        const res = await call(`${kind}/bulk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        setItems((cur) => applyBulk(cur, Array.isArray(res?.updated) ? res.updated : [], { hideArchived: kind === 'missions' && !archives }))
        const skipped = Array.isArray(res?.skipped) ? res.skipped.length : 0
        if (skipped) setNotice(kind === 'tasks' ? t('bulk.skippedTasks', { count: skipped }) : t('bulk.skippedMissions', { count: skipped }))
        // Tag counts feed the filter bar; the list itself is not reloaded.
        call('tags')
          .then((b) => Array.isArray(b?.tags) && setTags(b.tags))
          .catch(() => {})
      } catch {
        setNotice(t('errors.unavailable'))
      } finally {
        setBulkBusy(false)
      }
    }
    /** Opens the menu of a mission row, then asks Timon whether the mission is pinned. */
    const openMenu = (item, at) => {
      setMenu({ item, x: at.x, y: at.y })
      setMenuAt({ x: at.x, y: at.y })
      setTagging(null)
      setPinned(null)
      fetch('/api/ui/missions?limit=1&pinned=1', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
          const rows = [...(Array.isArray(body?.missions) ? body.missions : []), ...(Array.isArray(body?.pinned_missions) ? body.pinned_missions : [])]
          setPinned(rows.some((m) => m?.id === item.id && (m.pinned === true || m.pinned_at != null)))
        })
        .catch(() => setPinned(false))
    }
    const closeMenu = () => setMenu(null)
    // Read from the list, so the panel's checks follow each change.
    const taggedItem = tagging ? items.find((x) => x.id === tagging) : null
    /** Timon's own route, as its Missions list calls it; resolves the response (or null). */
    const timon = (path, method = 'POST', body = {}) =>
      fetch(path, { method, headers: JSON_HEADERS, body: method === 'GET' ? undefined : JSON.stringify(body) }).catch(() => null)
    /** One gesture of the menu. Timon checks the rights; a refusal is said in the notice line. */
    const act = async (kind, opts = {}) => {
      const item = menu?.item
      if (!item) return
      if (kind !== 'rename') closeMenu()
      setNotice('')
      const fail = (key) => setNotice(t(key))
      if (kind === 'tags') {
        setTagging(item.id)
      } else if (kind === 'open') {
        if (opts.edge && openInIsland?.(chatIsland(item.agent, item.id), { edge: opts.edge })) return
        setOnScreen(item.id)
        openRow('missions', item, chatCard)
      } else if (kind === 'copy') {
        await navigator.clipboard?.writeText(opts.text).then(() => setNotice(t('menu.copied', { text: opts.text })), () => fail('menu.copyFailed'))
      } else if (kind === 'rename') {
        closeMenu()
        const title = String(opts.title ?? '').replace(/\s+/g, ' ').trim() || null
        const res = await timon(missionRoute(item.id, '/title'), 'POST', { title })
        if (!res?.ok) return fail('menu.renameFailed')
        setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, title: title ?? x.title } : x)))
      } else if (kind === 'fork') {
        setNotice(t('menu.forking', { title: item.title || t('list.untitled') }))
        const res = await timon(missionRoute(item.id, '/fork'))
        const body = res?.ok ? await res.json().catch(() => null) : null
        const id = typeof body?.missionId === 'string' ? body.missionId : null
        if (!id) return fail('menu.forkFailed')
        setNotice(t('menu.forked'))
        setTick((n) => n + 1)
        if (!openInIsland?.(chatIsland(item.agent, id), { edge: 'right' })) openHref(targetPath('missions', { id, agent: item.agent }))
      } else if (kind === 'pin') {
        const res = await timon(missionRoute(item.id, opts.on ? '/pin' : '/unpin'))
        if (!res?.ok) return fail(opts.on ? 'menu.pinFailed' : 'menu.unpinFailed')
        setNotice(t(opts.on ? 'menu.pinned' : 'menu.unpinned'))
      } else if (kind === 'archive') {
        // One archive for the person: this widget's and Timon's Missions list's.
        const [mine, theirs] = await Promise.all([
          call(`missions/${encodeURIComponent(item.id)}/archive`, { method: opts.on ? 'POST' : 'DELETE' }).then(() => true, () => false),
          timon(missionRoute(item.id, opts.on ? '/archive' : '/unarchive')),
        ])
        if (!mine) return fail(opts.on ? 'menu.archiveFailed' : 'menu.restoreFailed')
        if (!theirs?.ok) setNotice(t('menu.timonArchiveFailed'))
        setTick((n) => n + 1)
      } else if (kind === 'delete') {
        const title = item.title || t('list.untitled')
        if (!(await confirmWith({ title: t('menu.deleteTitle', { title }), description: t('menu.deleteBody'), confirmLabel: t('menu.delete'), destructive: true }))) return
        const res = await timon(missionRoute(item.id, '/purge'))
        if (!res?.ok) return fail(res?.status === 409 ? 'menu.deleteRunning' : res?.status === 403 ? 'menu.deleteForbidden' : 'menu.deleteFailed')
        setItems((cur) => cur.filter((x) => x.id !== item.id))
        setNotice(t('menu.deleted'))
      } else if (kind === 'stop') {
        if (!(await confirmWith({ title: t('menu.stopTitle'), description: t('menu.stopBody'), confirmLabel: t('menu.stop'), destructive: true }))) return
        const res = await timon(missionRoute(item.id), 'DELETE')
        if (!res?.ok) return fail('menu.stopFailed')
        setTick((n) => n + 1)
      }
    }
    const archiveTo = bulkArchiveTo(pickedItems)
    const onRootKey = (e) => {
      // Escape inside the widget (a popover's own Escape, in a portal, is not inside it).
      if (e.key !== 'Escape' || !picks.ids.length || e.defaultPrevented) return
      if (rootRef.current && !rootRef.current.contains(e.target)) return
      e.preventDefault()
      clearPicks()
    }
    const changeTab = (next) => {
      if (next !== tab) clearPicks()
      setTab(next)
    }

    const patchRule = (kind, patch) =>
      call(`rules/${kind}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) })
        .then((body) => body?.rule && setRules((cur) => cur.map((r) => (r.kind === kind ? body.rule : r))))
        .catch(() => setStatus('error'))

    const applyFilter = (filter) => {
      clearPicks()
      const s = stateOfView(filter)
      setSelected(pruneIds(s.selected, tags)) // a tag deleted since the view was saved is dropped
      setMatch(s.match)
      setText(s.text)
      setQ(s.text)
      setArchives(s.archives)
      setAgents(s.agents)
    }
    const applyView = (view) => {
      applyFilter(view.filter)
      setTab('missions')
    }
    const currentFilter = viewFilterOf({ tags: selected, match, q: text, archives, agents })
    const open = (item) => {
      const id = tab === 'missions' ? item.id : item.mission_id
      if (id) setOnScreen(id) // the click shows at once, even when the page has to load
      openRow(tab, item, chatCard)
    }
    const bar = sortTags(tags, tab).filter((x) => ((tab === 'tasks' ? x.task_count : x.mission_count) ?? 0) > 0 || selected.includes(x.id))
    // Picked values, always on screen: tags first, then agents (missions only).
    const pills = [
      ...selected.map((id) => tags.find((x) => x.id === id)).filter(Boolean).map((x) => ({ key: `t:${x.id}`, name: x.name, color: x.color, remove: () => setSelected((cur) => cur.filter((y) => y !== x.id)) })),
      ...(tab === 'missions' ? agents.map((name) => ({ key: `a:${name}`, name, color: null, remove: () => setAgents((cur) => cur.filter((y) => y !== name)) })) : []),
    ]
    const filterCount = pills.length
    const filtering = selected.length > 0 || q !== '' || text !== '' || (tab === 'missions' && agents.length > 0)

    // Next to the views: archives (missions), refresh, settings, then the island's handle.
    const tools = h(
      React.Fragment,
      null,
      tab === 'missions'
        ? h(IconButton, { label: archives ? t('filter.hideArchives') : t('filter.showArchives'), pressed: archives, onClick: () => setArchives((v) => !v) }, archiveIcon(14))
        : null,
      h(IconButton, { label: t('widget.refresh'), onClick: () => setTick((n) => n + 1) }, REFRESH_ICON),
      h(IconButton, { label: t('widget.settings'), buttonRef: gear, expanded: settings, onClick: () => setSettings((v) => !v) }, GEAR_ICON),
      handle ?? poignee ?? null,
    )
    const summary = filterSummary({
      tab: t(`tabs.${tab}`),
      q: text,
      tags: selected.map((id) => tags.find((x) => x.id === id)?.name).filter(Boolean),
      agents: tab === 'missions' ? agents : [],
      archives: tab === 'missions' && archives ? t('filter.archivesShown') : null,
      match: selected.length > 1 ? (match === 'any' ? t('filter.matchAny') : t('filter.matchAll')) : null,
    })
    const collapseButton = h(
      IconButton,
      { label: collapsed ? t('filter.expand') : t('filter.collapse'), expanded: !collapsed, onClick: () => setCollapsed((v) => !v) },
      collapsed ? CHEVRON_DOWN : CHEVRON_UP,
    )
    const searchLine = picks.ids.length
      ? h(SelectionBar, {
          count: picks.ids.length,
          tab,
          busy: bulkBusy,
          tagRef: bulkTagRef,
          tagOpen: bulkTags,
          onTag: () => setBulkTags((v) => !v),
          archiveTo,
          onArchive: () => runBulk({ ids: picks.ids, archive: archiveTo }),
          onClear: clearPicks,
        })
      : collapsed
        ? h(
            'div',
            { style: { ...S.line, gap: 4 } },
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-hover',
                'aria-label': t('filter.summaryLabel', { summary: summary.join(' · ') }),
                title: summary.join(' · '),
                onClick: () => setCollapsed(false),
                style: { ...S.plain, ...S.ellipsis, ...S.note, flex: 1, height: 24, lineHeight: '24px', padding: '0 6px', borderRadius: 6 },
              },
              summary.join(' · '),
            ),
            collapseButton,
          )
        : h(
            'div',
            { style: { ...S.line, gap: 4 } },
            h(Tabs, { tab, onChange: changeTab }),
            h(SearchBox, { value: text, onChange: setText }),
            h(
              IconButton,
              { label: filtersOpen ? t('filter.hide') : t('filter.show'), expanded: filtersOpen, pressed: filtersOpen, onClick: () => setFiltersOpen((v) => !v) },
              FILTER_ICON,
            ),
            collapseButton,
          )

    return h(
      TooltipProvider,
      { delayDuration: 300 },
      h(
        Tile,
        // No body padding (the class Timon's own frame uses): the sticky top must reach the edge.
        { className, bodyClassName: 'p-0', 'aria-label': t('widget.title') },
        h(
          'div',
          { ref: rootRef, className: picks.ids.length ? 'mtg-selecting' : undefined, style: S.root, onKeyDown: onRootKey },
          // Views, tools, search and filters stay on top while the list scrolls.
          h(
            'div',
            { style: S.sticky },
            h(Views, { views, current: currentFilter, onApply: applyView, onReset: () => applyFilter(NO_FILTER), call, onChange: setViews, trailing: tools, after: h(NewMission, { onStart: (agent) => openHref(newMissionPath(agent)) }) }),
            searchLine,
            !collapsed && !picks.ids.length && filtersOpen
              ? h(
                  'div',
                  { role: 'group', 'aria-label': t('filter.title'), style: { ...S.wrap, gap: 6 } },
                  h(FilterMenu, {
                    label: t('filter.tagsShort'),
                    title: t('filter.tags'),
                    options: bar.map((x) => ({ id: x.id, name: x.name, color: x.color })),
                    selected,
                    onToggle: (id) => setSelected((cur) => toggleId(cur, id)),
                    onClear: () => setSelected([]),
                    empty: t('filter.noTags'),
                  }),
                  tab === 'missions'
                    ? h(FilterMenu, {
                        label: t('filter.agents'),
                        title: t('filter.agentsLabel'),
                        options: agentOptions(agentFacet, agents).map((name) => ({ id: name, name })),
                        selected: agents,
                        onToggle: (name) => setAgents((cur) => toggleId(cur, name)),
                        onClear: () => setAgents([]),
                        empty: t('filter.noAgents'),
                      })
                    : null,
                )
              : null,
            !collapsed && (pills.length || selected.length > 1)
              ? h(
                  'div',
                  { role: 'group', 'aria-label': t('filter.active'), style: { ...S.wrap, gap: 4 } },
                  ...pills.map((p) => h(FilterPill, { key: p.key, name: p.name, color: p.color, onRemove: p.remove })),
                  selected.length > 1 ? h(MatchToggle, { key: 'match', match, onMatch: setMatch }) : null,
                )
              : null,
          ),
          status === 'error'
            ? h('div', { role: 'alert', style: S.note }, t('errors.unavailable'))
            : status === 'loading'
              ? h('div', { role: 'status', style: S.note }, t('widget.loading'))
              : h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'mtg-row', style: { ...S.line, gap: 6, margin: '0 -2px' } },
                    items.length ? h(CheckBox, { checked: visibleState(order, picks.ids), label: t('bulk.selectAll'), onClick: pickAll }) : null,
                    h('span', { role: 'status', style: S.note }, t('list.count', { count: items.length })),
                  ),
                  notice ? h('div', { role: 'status', style: S.note }, notice) : null,
                  items.length
                    ? h(
                        'ul',
                        { style: { listStyle: 'none', margin: '0 -6px', padding: 0, display: 'flex', flexDirection: 'column', gap: 1 } },
                        rows.map(({ item, depth, count }) =>
                          h(Row, {
                            key: item.id,
                            tab,
                            item,
                            onOpen: open,
                            picked: picks.ids.includes(item.id),
                            onPick: pick,
                            depth,
                            count,
                            expanded: expanded.includes(item.id),
                            onExpand: (id) => setExpanded((cur) => toggleId(cur, id)),
                            onMenu: tab === 'missions' ? openMenu : undefined,
                    active: (!!onScreen && (tab === 'missions' ? item.id : item.mission_id) === onScreen) || menu?.item?.id === item.id || tagging === item.id,
                          }),
                        ),
                      )
                    : h('div', { style: S.note }, filtering ? t('list.empty') : t('list.emptyAll')),
                  truncated ? h('div', { style: S.note }, t('list.truncated')) : null,
                ),
          // Invisible point where the right click happened: the menu opens from it.
          h('span', { ref: menuAnchor, 'aria-hidden': true, style: { position: 'fixed', left: menuAt.x, top: menuAt.y, width: 1, height: 1, pointerEvents: 'none' } }),
          h(
            AnchoredPopover,
            { open: !!menu?.item, onClose: closeMenu, anchorRef: menuAnchor, placement: 'below', label: t('menu.title'), width: 236, maxHeight: 420 },
            menu?.item ? h(MissionMenu, { key: menu.item.id, item: menu.item, pinned, act, onClose: closeMenu }) : null,
          ),
          // Tags… of the right-click menu: the chat's tag panel, for that one mission.
          h(TagPanel, {
            open: !!taggedItem,
            onClose: () => setTagging(null),
            anchorRef: menuAnchor,
            call,
            label: t('chat.tagTitle'),
            stateOf: (id) => (taggedItem?.tags ?? []).some((x) => x.id === id),
            onToggle: (tag) => runBulk(bulkTagBody([taggedItem.id], (taggedItem.tags ?? []).some((x) => x.id === tag.id), tag.id)),
            onCreated: (tag) => runBulk({ ids: [taggedItem.id], addTagIds: [tag.id] }),
          }),
          h(TagPanel, {
            open: bulkTags && picks.ids.length > 0,
            onClose: () => setBulkTags(false),
            anchorRef: bulkTagRef,
            call,
            label: t('bulk.tagTitle'),
            tab,
            stateOf: (id) => tagState(pickedItems, id),
            onToggle: (tag) => runBulk(bulkTagBody(picks.ids, tagState(pickedItems, tag.id), tag.id)),
            onCreated: (tag) => runBulk({ ids: picks.ids, addTagIds: [tag.id] }),
          }),
          h(
            AnchoredPopover,
            { open: settings, onClose: () => setSettings(false), anchorRef: gear, placement: 'below', label: t('rules.title'), width: 264, maxHeight: 560, sheet: true },
            h(Settings, { rules, onChange: patchRule, tags, call, onTagsChanged: () => setTick((n) => n + 1), chatCard, onChatCard: setChatCard }),
          ),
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

  const removeStyles = injectStyles()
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
  return () => {
    disposers.forEach((d) => typeof d === 'function' && d())
    removeStyles()
  }
}
