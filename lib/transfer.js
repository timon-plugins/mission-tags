// Tag management that spans every table: merging one tag into another, and the
// export / import of an account's whole tagging (decision D17).
// Built by `createStore` over the same database; every statement is scoped to
// one account id, never another account's rows.

import { InputError, NAME_MAX, RULE_KINDS, VIEW_NAME_MAX, parseColor, parseName, parseTagKind, parseViewFilter } from './validate.js'
import { isTimonId } from './auto.js'

export const EXPORT_FORMAT = 'mission-tags/v1'
/** Ceilings of one import: far above a real account, low enough to bound one request. */
export const IMPORT_MAX_TAGS = 5000
export const IMPORT_MAX_ROWS = 100_000

/** Strength of an assignment's source (D5): the stronger one wins when two meet. */
const RANK = { rule: 1, inherited: 2, agent: 3, user: 4 }
const SOURCES = Object.keys(RANK)
const TARGETS = [
  { table: 'mission_tags', col: 'mission_id', kind: 'mission' },
  { table: 'task_tags', col: 'task_id', kind: 'task' },
]

/**
 * @param {object} deps  the store's own database and helpers
 */
export function createTransfer({ sql, tx, now, getTag, findTagId, createTag, listTags, listViews, createView, updateView }) {
  // ---- merge ------------------------------------------------------------

  /**
   * Moves every assignment of `fromId` to `intoId`, then deletes `fromId`.
   * Where both tags sit on one mission or task, the stronger source stays.
   * Views citing `fromId` cite `intoId`; exclusions (D8) follow too, except on a
   * target that now carries `intoId`. `fromId`'s name, and the names already
   * merged into it, become aliases of `intoId`. `intoId` keeps its kind and colour.
   * @returns the merged tag with its counts, or undefined when either tag is not the account's.
   */
  function mergeTag(userId, fromId, intoId) {
    return tx(() => {
      const from = getTag(userId, fromId)
      const into = getTag(userId, intoId)
      if (!from || !into) return undefined
      for (const { table, col, kind } of TARGETS) {
        const rows = sql.prepare(`SELECT ${col} AS target, source FROM ${table} WHERE user_id = ? AND tag_id = ?`).all(userId, fromId)
        const has = sql.prepare(`SELECT source FROM ${table} WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
        const setSource = sql.prepare(`UPDATE ${table} SET source = ? WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
        const move = sql.prepare(`UPDATE ${table} SET tag_id = ? WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
        for (const r of rows) {
          const there = has.get(userId, r.target, intoId)
          if (!there) {
            move.run(intoId, userId, r.target, fromId)
            continue
          }
          if (RANK[r.source] > RANK[there.source]) setSource.run(r.source, userId, r.target, intoId)
        }
        sql.prepare(`DELETE FROM ${table} WHERE user_id = ? AND tag_id = ?`).run(userId, fromId)
        // Exclusions move to the target, then give way where the target is now carried.
        sql
          .prepare(
            `INSERT OR IGNORE INTO tag_exclusions (user_id, target_kind, target_id, tag_id, created_at)
             SELECT user_id, target_kind, target_id, ?, created_at FROM tag_exclusions
              WHERE user_id = ? AND tag_id = ? AND target_kind = ?`,
          )
          .run(intoId, userId, fromId, kind)
        sql
          .prepare(
            `DELETE FROM tag_exclusions WHERE user_id = ? AND tag_id = ? AND target_kind = ?
                AND target_id IN (SELECT ${col} FROM ${table} WHERE user_id = ? AND tag_id = ?)`,
          )
          .run(userId, intoId, kind, userId, intoId)
      }
      sql.prepare('DELETE FROM tag_exclusions WHERE user_id = ? AND tag_id = ?').run(userId, fromId)

      // Views: the merged id is replaced, without a duplicate.
      const update = sql.prepare('UPDATE views SET filter_json = ? WHERE user_id = ? AND id = ?')
      for (const view of listViews(userId)) {
        const tags = Array.isArray(view.filter?.tags) ? view.filter.tags : []
        if (!tags.includes(fromId)) continue
        const next = [...new Set(tags.map((id) => (id === fromId ? intoId : id)))]
        update.run(JSON.stringify({ ...view.filter, tags: next }), userId, view.id)
      }

      // Aliases: the old name and the names merged into it before point at the target.
      sql.prepare('UPDATE tag_aliases SET tag_id = ? WHERE user_id = ? AND tag_id = ?').run(intoId, userId, fromId)
      const fromLower = from.name.toLowerCase()
      if (fromLower !== into.name.toLowerCase()) {
        sql
          .prepare(
            `INSERT INTO tag_aliases (user_id, name_lower, tag_id, created_at) VALUES (?, ?, ?, ?)
             ON CONFLICT (user_id, name_lower) DO UPDATE SET tag_id = excluded.tag_id`,
          )
          .run(userId, fromLower, intoId, now())
      }
      sql.prepare('DELETE FROM tag_aliases WHERE user_id = ? AND name_lower = ?').run(userId, into.name.toLowerCase())

      sql.prepare('DELETE FROM tags WHERE user_id = ? AND id = ?').run(userId, fromId)
      return listTags(userId).find((t) => t.id === intoId)
    })
  }

  // ---- export -----------------------------------------------------------

  /**
   * The account's whole tagging, tags referred to by name (ids mean nothing on
   * another installation). Deterministic order, so two exports of one state are equal.
   */
  function exportData(userId) {
    const tags = sql
      .prepare('SELECT id, name, color, kind, created_at FROM tags WHERE user_id = ? ORDER BY name COLLATE NOCASE')
      .all(userId)
    const nameOf = new Map(tags.map((t) => [t.id, t.name]))
    const byName = (a, b) => a.localeCompare(b)
    const assignments = ({ table, col }) =>
      sql
        .prepare(`SELECT ${col} AS target, tag_id, source FROM ${table} WHERE user_id = ?`)
        .all(userId)
        .filter((r) => nameOf.has(r.tag_id))
        .map((r) => ({ [col]: r.target, tag: nameOf.get(r.tag_id), source: r.source }))
        .sort((a, b) => byName(a[col], b[col]) || byName(a.tag, b.tag))
    return {
      format: EXPORT_FORMAT,
      exportedAt: new Date(now()).toISOString(),
      tags: tags.map(({ id: _id, ...t }) => t),
      aliases: sql
        .prepare('SELECT name_lower, tag_id FROM tag_aliases WHERE user_id = ? ORDER BY name_lower')
        .all(userId)
        .filter((r) => nameOf.has(r.tag_id))
        .map((r) => ({ name: r.name_lower, tag: nameOf.get(r.tag_id) })),
      missionTags: assignments(TARGETS[0]),
      taskTags: assignments(TARGETS[1]),
      archives: sql.prepare('SELECT mission_id, archived_at FROM archives WHERE user_id = ? ORDER BY mission_id').all(userId),
      exclusions: sql
        .prepare('SELECT target_kind, target_id, tag_id FROM tag_exclusions WHERE user_id = ?')
        .all(userId)
        .filter((r) => nameOf.has(r.tag_id))
        .map((r) => ({ target_kind: r.target_kind, target_id: r.target_id, tag: nameOf.get(r.tag_id) }))
        .sort((a, b) => byName(a.target_kind, b.target_kind) || byName(a.target_id, b.target_id) || byName(a.tag, b.tag)),
      views: listViews(userId).map((v) => ({
        name: v.name,
        filter: { ...v.filter, tags: (v.filter?.tags ?? []).filter((id) => nameOf.has(id)).map((id) => nameOf.get(id)) },
        position: v.position,
      })),
      rules: sql
        .prepare('SELECT kind, color, enabled FROM rules WHERE user_id = ? ORDER BY kind')
        .all(userId)
        .map((r) => ({ kind: r.kind, color: r.color, enabled: r.enabled === 1 })),
    }
  }

  // ---- import -----------------------------------------------------------

  /**
   * Merges a parsed export (`parseExport`) into the account. Never deletes nor
   * renames anything; running it twice gives the same state.
   * - a tag is matched by name, any case (or by a name merged into it); an existing
   *   tag keeps its colour and kind; a missing one is created;
   * - assignments, archives and exclusions are written only for the missions and
   *   tasks in `visible` (the caller's on this installation); an assignment already
   *   there takes the stronger source; one the user excluded here is not put back;
   * - a view of the same name gets the imported filter; a rule the account already
   *   set is kept.
   * @returns {{ created: number, merged: number, assigned: number }}
   */
  function importData(userId, data, visible) {
    return tx(() => {
      let created = 0
      let merged = 0
      let assigned = 0
      const idOf = new Map()
      for (const tag of data.tags) {
        const found = findTagId(userId, tag.name)
        if (found) {
          merged++
          idOf.set(tag.name.toLowerCase(), found)
          continue
        }
        const row = createTag(userId, { name: tag.name, color: tag.color, kind: tag.kind })
        if (tag.created_at !== undefined) {
          sql.prepare('UPDATE tags SET created_at = ? WHERE user_id = ? AND id = ?').run(tag.created_at, userId, row.id)
        }
        idOf.set(tag.name.toLowerCase(), row.id)
        created++
      }
      const resolve = (name) => idOf.get(name.toLowerCase()) ?? findTagId(userId, name)

      const addAlias = sql.prepare('INSERT OR IGNORE INTO tag_aliases (user_id, name_lower, tag_id, created_at) VALUES (?, ?, ?, ?)')
      for (const a of data.aliases) {
        if (findTagId(userId, a.name)) continue // a real tag, or an alias of this account, keeps the name
        const target = resolve(a.tag)
        if (target) addAlias.run(userId, a.name.toLowerCase(), target, now())
      }

      const excluded = sql.prepare('SELECT 1 FROM tag_exclusions WHERE user_id = ? AND target_kind = ? AND target_id = ? AND tag_id = ?')
      for (const [i, { table, col, kind }] of TARGETS.entries()) {
        const rows = i === 0 ? data.missionTags : data.taskTags
        const seen = i === 0 ? visible.missions : visible.tasks
        const has = sql.prepare(`SELECT source FROM ${table} WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
        const ins = sql.prepare(`INSERT INTO ${table} (user_id, ${col}, tag_id, source, created_at) VALUES (?, ?, ?, ?, ?)`)
        const setSource = sql.prepare(`UPDATE ${table} SET source = ? WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
        for (const r of rows) {
          const target = r[col]
          if (!seen.has(target)) continue
          const tagId = resolve(r.tag)
          if (!tagId || excluded.get(userId, kind, target, tagId)) continue
          const there = has.get(userId, target, tagId)
          if (!there) {
            ins.run(userId, target, tagId, r.source, now())
            assigned++
          } else if (RANK[r.source] > RANK[there.source]) {
            setSource.run(r.source, userId, target, tagId)
          }
        }
      }

      const archive = sql.prepare('INSERT OR IGNORE INTO archives (user_id, mission_id, archived_at) VALUES (?, ?, ?)')
      for (const a of data.archives) if (visible.missions.has(a.mission_id)) archive.run(userId, a.mission_id, a.archived_at ?? now())

      const exclude = sql.prepare('INSERT OR IGNORE INTO tag_exclusions (user_id, target_kind, target_id, tag_id, created_at) VALUES (?, ?, ?, ?, ?)')
      for (const x of data.exclusions) {
        const { table, col } = TARGETS.find((t) => t.kind === x.target_kind)
        if (!(x.target_kind === 'mission' ? visible.missions : visible.tasks).has(x.target_id)) continue
        const tagId = resolve(x.tag)
        if (!tagId) continue
        // An exclusion never stands next to the tag it excludes.
        if (sql.prepare(`SELECT 1 FROM ${table} WHERE user_id = ? AND ${col} = ? AND tag_id = ?`).get(userId, x.target_id, tagId)) continue
        exclude.run(userId, x.target_kind, x.target_id, tagId, now())
      }

      const views = listViews(userId)
      for (const v of [...data.views].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
        const tags = [...new Set(v.filter.tags.map(resolve).filter(Boolean))]
        const filter = { ...v.filter, tags }
        const same = views.find((x) => x.name.toLowerCase() === v.name.toLowerCase())
        if (same) updateView(userId, same.id, { filter })
        else views.push(createView(userId, { name: v.name, filter }))
      }

      const addRule = sql.prepare('INSERT OR IGNORE INTO rules (user_id, kind, color, enabled) VALUES (?, ?, ?, ?)')
      for (const r of data.rules) addRule.run(userId, r.kind, r.color, r.enabled ? 1 : 0)

      return { created, merged, assigned }
    })
  }

  return { mergeTag, exportData, importData }
}

// ---- parsing of an export (pure) -------------------------------------------

function list(data, key, max) {
  const raw = data[key]
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new InputError(`\`data.${key}\` must be an array`)
  if (raw.length > max) throw new InputError(`\`data.${key}\` holds at most ${max} entries`)
  return raw.map((item, i) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) throw new InputError(`\`data.${key}[${i}]\` must be an object`)
    return [item, `data.${key}[${i}]`]
  })
}

/** Runs `fn`, prefixing the message of an input error with where it happened. */
function at(where, fn) {
  try {
    return fn()
  } catch (err) {
    if (err instanceof InputError) throw new InputError(`${where}: ${err.message}`, err.status, err.code)
    throw err
  }
}

const id = (raw, field) => {
  if (!isTimonId(raw)) throw new InputError(`\`${field}\` must be an id`)
  return raw
}
const time = (raw) => {
  if (raw === undefined || raw === null) return undefined
  if (!Number.isInteger(raw) || raw < 0) throw new InputError('a timestamp must be a non-negative integer')
  return raw
}
const source = (raw) => {
  if (!SOURCES.includes(raw)) throw new InputError(`\`source\` must be one of ${SOURCES.join(', ')}`)
  return raw
}
const tagName = (raw, field = 'tag') => parseName(raw, NAME_MAX, field)

/**
 * Checks a whole export before anything is written: unknown format or version,
 * or any malformed entry, is a 400 naming the entry.
 */
export function parseExport(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new InputError('`data` must be an export object')
  if (raw.format !== EXPORT_FORMAT) {
    throw new InputError(`unsupported export format (expected "${EXPORT_FORMAT}")`, 400, 'unsupported_format')
  }
  const names = new Set()
  const tags = []
  for (const [item, where] of list(raw, 'tags', IMPORT_MAX_TAGS)) {
    const tag = at(where, () => ({
      name: tagName(item.name, 'name'),
      color: parseColor(item.color),
      kind: parseTagKind(item.kind ?? undefined),
      created_at: time(item.created_at),
    }))
    if (names.has(tag.name.toLowerCase())) continue
    names.add(tag.name.toLowerCase())
    tags.push(tag)
  }
  const assignments = (key, col) =>
    list(raw, key, IMPORT_MAX_ROWS).map(([item, where]) =>
      at(where, () => ({ [col]: id(item[col], col), tag: tagName(item.tag), source: source(item.source) })),
    )
  return {
    tags,
    aliases: list(raw, 'aliases', IMPORT_MAX_TAGS).map(([item, where]) => at(where, () => ({ name: tagName(item.name, 'name'), tag: tagName(item.tag) }))),
    missionTags: assignments('missionTags', 'mission_id'),
    taskTags: assignments('taskTags', 'task_id'),
    archives: list(raw, 'archives', IMPORT_MAX_ROWS).map(([item, where]) =>
      at(where, () => ({ mission_id: id(item.mission_id, 'mission_id'), archived_at: time(item.archived_at) })),
    ),
    exclusions: list(raw, 'exclusions', IMPORT_MAX_ROWS).map(([item, where]) =>
      at(where, () => {
        if (item.target_kind !== 'mission' && item.target_kind !== 'task') throw new InputError('`target_kind` must be mission or task')
        return { target_kind: item.target_kind, target_id: id(item.target_id, 'target_id'), tag: tagName(item.tag) }
      }),
    ),
    views: list(raw, 'views', IMPORT_MAX_TAGS).map(([item, where]) =>
      at(where, () => {
        const filter = item.filter ?? {}
        if (filter === null || typeof filter !== 'object' || Array.isArray(filter)) throw new InputError('`filter` must be an object')
        const tagNames = filter.tags ?? []
        if (!Array.isArray(tagNames) || tagNames.length > 100) throw new InputError('`filter.tags` must be an array of at most 100 tag names')
        return {
          name: parseName(item.name, VIEW_NAME_MAX),
          filter: { ...parseViewFilter({ ...filter, tags: [] }), tags: tagNames.map((n) => tagName(n, 'filter.tags')) },
          position: Number.isInteger(item.position) ? item.position : undefined,
        }
      }),
    ),
    rules: list(raw, 'rules', RULE_KINDS.length * 4).map(([item, where]) =>
      at(where, () => {
        if (!RULE_KINDS.includes(item.kind)) throw new InputError(`\`kind\` must be one of ${RULE_KINDS.join(', ')}`)
        if (typeof item.enabled !== 'boolean') throw new InputError('`enabled` must be a boolean')
        return { kind: item.kind, color: parseColor(item.color), enabled: item.enabled }
      }),
    ),
  }
}

/** Distinct mission and task ids an import refers to. */
export function importTargets(data) {
  const missions = new Set([...data.missionTags.map((r) => r.mission_id), ...data.archives.map((a) => a.mission_id)])
  const tasks = new Set(data.taskTags.map((r) => r.task_id))
  for (const x of data.exclusions) (x.target_kind === 'mission' ? missions : tasks).add(x.target_id)
  return { missions: [...missions], tasks: [...tasks] }
}
