// Data access over the plugin's own SQLite database (`ctx.sql`).
// Every method takes the account id first and never reads another account's rows.

import { randomUUID } from 'node:crypto'
import { InputError, RULE_DEFAULTS, RULE_KINDS } from './validate.js'

function isUniqueViolation(err) {
  return /UNIQUE constraint failed/i.test(String(err?.message ?? ''))
}

function placeholders(n) {
  return Array.from({ length: n }, () => '?').join(', ')
}

function toView(row) {
  let filter
  try {
    filter = JSON.parse(row.filter_json)
  } catch {
    filter = {}
  }
  return { id: row.id, name: row.name, filter, position: row.position, created_at: row.created_at }
}

/**
 * @param {{ prepare(sql: string): any, transaction(fn: () => any): any }} sql
 * @param {{ now?: () => number, newId?: () => string }} [opts]
 */
export function createStore(sql, opts = {}) {
  const now = opts.now ?? (() => Date.now())
  const newId = opts.newId ?? (() => randomUUID())
  const tx = (fn) => sql.transaction(fn)

  // ---- tags -------------------------------------------------------------

  function listTags(userId) {
    return sql
      .prepare(
        `SELECT t.id, t.name, t.color, t.kind, t.created_at,
                (SELECT COUNT(*) FROM mission_tags mt WHERE mt.user_id = t.user_id AND mt.tag_id = t.id) AS mission_count,
                (SELECT COUNT(*) FROM task_tags tt WHERE tt.user_id = t.user_id AND tt.tag_id = t.id) AS task_count
           FROM tags t WHERE t.user_id = ? ORDER BY t.name COLLATE NOCASE`,
      )
      .all(userId)
  }

  function getTag(userId, tagId) {
    return sql
      .prepare('SELECT id, name, color, kind, created_at FROM tags WHERE user_id = ? AND id = ?')
      .get(userId, tagId)
  }

  function createTag(userId, { name, color, kind }) {
    const row = { id: newId(), name, color, kind, created_at: now() }
    try {
      sql
        .prepare('INSERT INTO tags (id, user_id, name, color, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(row.id, userId, row.name, row.color, row.kind, row.created_at)
    } catch (err) {
      if (isUniqueViolation(err)) throw new InputError(`a tag named "${name}" already exists`, 409, 'conflict')
      throw err
    }
    return row
  }

  /** @returns the updated tag, or undefined when the account has no such tag. */
  function updateTag(userId, tagId, patch) {
    const current = getTag(userId, tagId)
    if (!current) return undefined
    const next = { ...current, ...patch }
    try {
      sql.prepare('UPDATE tags SET name = ?, color = ? WHERE user_id = ? AND id = ?').run(next.name, next.color, userId, tagId)
    } catch (err) {
      if (isUniqueViolation(err)) throw new InputError(`a tag named "${patch.name}" already exists`, 409, 'conflict')
      throw err
    }
    return next
  }

  /** Removes the tag and every place it was put. @returns false when absent. */
  function deleteTag(userId, tagId) {
    return tx(() => {
      sql.prepare('DELETE FROM mission_tags WHERE user_id = ? AND tag_id = ?').run(userId, tagId)
      sql.prepare('DELETE FROM task_tags WHERE user_id = ? AND tag_id = ?').run(userId, tagId)
      return sql.prepare('DELETE FROM tags WHERE user_id = ? AND id = ?').run(userId, tagId).changes > 0
    })
  }

  /** The ids among `tagIds` the account does not own (empty when all are its own). */
  function unknownTagIds(userId, tagIds) {
    if (tagIds.length === 0) return []
    const rows = sql
      .prepare(`SELECT id FROM tags WHERE user_id = ? AND id IN (${placeholders(tagIds.length)})`)
      .all(userId, ...tagIds)
    const known = new Set(rows.map((r) => r.id))
    return tagIds.filter((id) => !known.has(id))
  }

  // ---- mission tags -----------------------------------------------------

  /** Map missionId → [{ id, name, color, kind, source }] for the given missions. */
  function tagsForMissions(userId, missionIds) {
    const out = new Map()
    if (missionIds.length === 0) return out
    // Chunked: SQLite caps bound parameters per statement.
    for (let i = 0; i < missionIds.length; i += 500) {
      const chunk = missionIds.slice(i, i + 500)
      const rows = sql
        .prepare(
          `SELECT mt.mission_id, t.id, t.name, t.color, t.kind, mt.source
             FROM mission_tags mt JOIN tags t ON t.id = mt.tag_id AND t.user_id = mt.user_id
            WHERE mt.user_id = ? AND mt.mission_id IN (${placeholders(chunk.length)})
            ORDER BY t.name COLLATE NOCASE`,
        )
        .all(userId, ...chunk)
      for (const { mission_id: missionId, ...tag } of rows) {
        if (!out.has(missionId)) out.set(missionId, [])
        out.get(missionId).push(tag)
      }
    }
    return out
  }

  function missionTags(userId, missionId) {
    return tagsForMissions(userId, [missionId]).get(missionId) ?? []
  }

  /**
   * Replaces the manual (`source = 'user'`) tags of a mission with `tagIds`.
   * Tags put by a rule, an agent or inheritance stay; one of them listed by
   * the user becomes manual (the user's choice wins over a later rule pass).
   */
  function setManualMissionTags(userId, missionId, tagIds) {
    return tx(() => {
      const existing = sql
        .prepare('SELECT tag_id, source FROM mission_tags WHERE user_id = ? AND mission_id = ?')
        .all(userId, missionId)
      const wanted = new Set(tagIds)
      const del = sql.prepare('DELETE FROM mission_tags WHERE user_id = ? AND mission_id = ? AND tag_id = ?')
      const promote = sql.prepare("UPDATE mission_tags SET source = 'user' WHERE user_id = ? AND mission_id = ? AND tag_id = ?")
      const ins = sql.prepare(
        "INSERT INTO mission_tags (user_id, mission_id, tag_id, source, created_at) VALUES (?, ?, ?, 'user', ?)",
      )
      const present = new Map(existing.map((r) => [r.tag_id, r.source]))
      for (const [tagId, source] of present) {
        if (source === 'user' && !wanted.has(tagId)) del.run(userId, missionId, tagId)
        if (source !== 'user' && wanted.has(tagId)) promote.run(userId, missionId, tagId)
      }
      const at = now()
      for (const tagId of tagIds) if (!present.has(tagId)) ins.run(userId, missionId, tagId, at)
      return missionTags(userId, missionId)
    })
  }

  /** Mission ids carrying the tags: every one of them (`all`) or at least one (`any`). */
  function missionIdsWithTags(userId, tagIds, match = 'all') {
    if (tagIds.length === 0) return []
    const having = match === 'all' ? `HAVING COUNT(DISTINCT tag_id) = ${tagIds.length}` : ''
    return sql
      .prepare(
        `SELECT mission_id, MAX(created_at) AS last FROM mission_tags
          WHERE user_id = ? AND tag_id IN (${placeholders(tagIds.length)})
          GROUP BY mission_id ${having} ORDER BY last DESC`,
      )
      .all(userId, ...tagIds)
      .map((r) => r.mission_id)
  }

  // ---- archives ---------------------------------------------------------

  function archive(userId, missionId) {
    sql
      .prepare('INSERT INTO archives (user_id, mission_id, archived_at) VALUES (?, ?, ?) ON CONFLICT (user_id, mission_id) DO NOTHING')
      .run(userId, missionId, now())
    return sql.prepare('SELECT archived_at FROM archives WHERE user_id = ? AND mission_id = ?').get(userId, missionId).archived_at
  }

  function unarchive(userId, missionId) {
    return sql.prepare('DELETE FROM archives WHERE user_id = ? AND mission_id = ?').run(userId, missionId).changes > 0
  }

  /** Map missionId → archived_at for the given missions. */
  function archivedAt(userId, missionIds) {
    const out = new Map()
    for (let i = 0; i < missionIds.length; i += 500) {
      const chunk = missionIds.slice(i, i + 500)
      if (chunk.length === 0) continue
      const rows = sql
        .prepare(`SELECT mission_id, archived_at FROM archives WHERE user_id = ? AND mission_id IN (${placeholders(chunk.length)})`)
        .all(userId, ...chunk)
      for (const r of rows) out.set(r.mission_id, r.archived_at)
    }
    return out
  }

  function archivedMissionIds(userId) {
    return sql
      .prepare('SELECT mission_id FROM archives WHERE user_id = ? ORDER BY archived_at DESC')
      .all(userId)
      .map((r) => r.mission_id)
  }

  // ---- views ------------------------------------------------------------

  function listViews(userId) {
    return sql
      .prepare('SELECT id, name, filter_json, position, created_at FROM views WHERE user_id = ? ORDER BY position, created_at')
      .all(userId)
      .map(toView)
  }

  function getView(userId, viewId) {
    const row = sql
      .prepare('SELECT id, name, filter_json, position, created_at FROM views WHERE user_id = ? AND id = ?')
      .get(userId, viewId)
    return row ? toView(row) : undefined
  }

  function createView(userId, { name, filter, position }) {
    const pos =
      position ??
      (sql.prepare('SELECT COALESCE(MAX(position) + 1, 0) AS next FROM views WHERE user_id = ?').get(userId).next)
    const row = { id: newId(), name, filter, position: pos, created_at: now() }
    try {
      sql
        .prepare('INSERT INTO views (id, user_id, name, filter_json, position, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(row.id, userId, name, JSON.stringify(filter), pos, row.created_at)
    } catch (err) {
      if (isUniqueViolation(err)) throw new InputError(`a view named "${name}" already exists`, 409, 'conflict')
      throw err
    }
    return row
  }

  function updateView(userId, viewId, patch) {
    const current = getView(userId, viewId)
    if (!current) return undefined
    const next = { ...current, ...patch }
    try {
      sql
        .prepare('UPDATE views SET name = ?, filter_json = ?, position = ? WHERE user_id = ? AND id = ?')
        .run(next.name, JSON.stringify(next.filter), next.position, userId, viewId)
    } catch (err) {
      if (isUniqueViolation(err)) throw new InputError(`a view named "${patch.name}" already exists`, 409, 'conflict')
      throw err
    }
    return next
  }

  function deleteView(userId, viewId) {
    return sql.prepare('DELETE FROM views WHERE user_id = ? AND id = ?').run(userId, viewId).changes > 0
  }

  // ---- rules ------------------------------------------------------------

  /** Stored rules merged over the defaults, one entry per kind. */
  function listRules(userId) {
    const rows = sql.prepare('SELECT kind, color, enabled FROM rules WHERE user_id = ?').all(userId)
    const stored = new Map(rows.map((r) => [r.kind, r]))
    return RULE_KINDS.map((kind) => {
      const row = stored.get(kind)
      return row
        ? { kind, color: row.color, enabled: row.enabled === 1, custom: true }
        : { kind, ...RULE_DEFAULTS[kind], custom: false }
    })
  }

  function updateRule(userId, kind, patch) {
    const current = listRules(userId).find((r) => r.kind === kind)
    const next = { color: patch.color ?? current.color, enabled: patch.enabled ?? current.enabled }
    sql
      .prepare(
        `INSERT INTO rules (user_id, kind, color, enabled) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, kind) DO UPDATE SET color = excluded.color, enabled = excluded.enabled`,
      )
      .run(userId, kind, next.color, next.enabled ? 1 : 0)
    return { kind, ...next, custom: true }
  }

  return {
    listTags,
    getTag,
    createTag,
    updateTag,
    deleteTag,
    unknownTagIds,
    tagsForMissions,
    missionTags,
    setManualMissionTags,
    missionIdsWithTags,
    archive,
    unarchive,
    archivedAt,
    archivedMissionIds,
    listViews,
    getView,
    createView,
    updateView,
    deleteView,
    listRules,
    updateRule,
  }
}
