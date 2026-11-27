// Data access over the plugin's own SQLite database (`ctx.sql`).
// Every method takes the account id first and never reads another account's rows.

import { randomUUID } from 'node:crypto'
import { InputError, RULE_DEFAULTS, RULE_KINDS } from './validate.js'
import { createTransfer } from './transfer.js'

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
    const aliases = aliasesByTag(userId)
    return sql
      .prepare(
        `SELECT t.id, t.name, t.color, t.kind, t.created_at,
                (SELECT COUNT(*) FROM mission_tags mt WHERE mt.user_id = t.user_id AND mt.tag_id = t.id) AS mission_count,
                (SELECT COUNT(*) FROM task_tags tt WHERE tt.user_id = t.user_id AND tt.tag_id = t.id) AS task_count
           FROM tags t WHERE t.user_id = ? ORDER BY t.name COLLATE NOCASE`,
      )
      .all(userId)
      .map((t) => ({ ...t, aliases: aliases.get(t.id) ?? [] }))
  }

  /** Map tagId → names merged into it (D17), sorted. */
  function aliasesByTag(userId) {
    const out = new Map()
    const rows = sql.prepare('SELECT name_lower, tag_id FROM tag_aliases WHERE user_id = ? ORDER BY name_lower').all(userId)
    for (const r of rows) {
      if (!out.has(r.tag_id)) out.set(r.tag_id, [])
      out.get(r.tag_id).push(r.name_lower)
    }
    return out
  }

  /** A real tag now carries this name: an alias of the same name gives way (D17). */
  function dropAlias(userId, name) {
    sql.prepare('DELETE FROM tag_aliases WHERE user_id = ? AND name_lower = ?').run(userId, name.toLowerCase())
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
    dropAlias(userId, name)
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
    if (patch.name !== undefined) dropAlias(userId, patch.name)
    return next
  }

  /** Removes the tag and every place it was put. @returns false when absent. */
  function deleteTag(userId, tagId) {
    return tx(() => {
      sql.prepare('DELETE FROM mission_tags WHERE user_id = ? AND tag_id = ?').run(userId, tagId)
      sql.prepare('DELETE FROM task_tags WHERE user_id = ? AND tag_id = ?').run(userId, tagId)
      sql.prepare('DELETE FROM tag_exclusions WHERE user_id = ? AND tag_id = ?').run(userId, tagId)
      sql.prepare('DELETE FROM tag_aliases WHERE user_id = ? AND tag_id = ?').run(userId, tagId)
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

  /**
   * The account's tag of that name (any case), created with `kind` and
   * `color` when it does not exist yet. An existing tag keeps its kind and
   * colour: a name the user already chose is reused, never duplicated. A name
   * merged into another tag (D17) resolves to that tag.
   * @returns the tag id
   */
  function ensureTag(userId, name, kind, color) {
    const found = findTagId(userId, name)
    if (found) return found
    return createTag(userId, { name, color, kind }).id
  }

  /** Id of the account's tag of that name (any case), or of the tag it was merged into. */
  function findTagId(userId, name) {
    const found = sql.prepare('SELECT id FROM tags WHERE user_id = ? AND name = ?').get(userId, name)
    if (found) return found.id
    const alias = sql
      .prepare(
        `SELECT a.tag_id FROM tag_aliases a JOIN tags t ON t.id = a.tag_id AND t.user_id = a.user_id
          WHERE a.user_id = ? AND a.name_lower = ?`,
      )
      .get(userId, name.toLowerCase())
    return alias?.tag_id
  }

  // ---- mission and task tags ---------------------------------------------
  // Same shape for both: `mission_tags (…, mission_id, …)` and `task_tags (…, task_id, …)`.

  function taggings(table, col, targetKind) {
    const isExcluded = (userId, id, tagId) =>
      !!sql
        .prepare('SELECT 1 FROM tag_exclusions WHERE user_id = ? AND target_kind = ? AND target_id = ? AND tag_id = ?')
        .get(userId, targetKind, id, tagId)

    /** Map targetId → [{ id, name, color, kind, source }] for the given targets. */
    function tagsFor(userId, ids) {
      const out = new Map()
      // Chunked: SQLite caps bound parameters per statement.
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500)
        const rows = sql
          .prepare(
            `SELECT x.${col} AS target, t.id, t.name, t.color, t.kind, x.source
               FROM ${table} x JOIN tags t ON t.id = x.tag_id AND t.user_id = x.user_id
              WHERE x.user_id = ? AND x.${col} IN (${placeholders(chunk.length)})
              ORDER BY t.name COLLATE NOCASE`,
          )
          .all(userId, ...chunk)
        for (const { target, ...tag } of rows) {
          if (!out.has(target)) out.set(target, [])
          out.get(target).push(tag)
        }
      }
      return out
    }

    const tagsOf = (userId, id) => tagsFor(userId, [id]).get(id) ?? []

    /**
     * Replaces the whole tag set of a target with `tagIds` (decision D8: what
     * the user leaves selected is what stays). A tag put by a rule, an agent
     * or inheritance that is left out is removed and remembered in
     * `tag_exclusions`, so no automatic source puts it back; one listed becomes
     * manual and its exclusion, if any, is lifted.
     */
    function setManual(userId, id, tagIds) {
      return tx(() => {
        const existing = sql.prepare(`SELECT tag_id, source FROM ${table} WHERE user_id = ? AND ${col} = ?`).all(userId, id)
        const wanted = new Set(tagIds)
        const del = sql.prepare(`DELETE FROM ${table} WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
        const promote = sql.prepare(`UPDATE ${table} SET source = 'user' WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
        const ins = sql.prepare(`INSERT INTO ${table} (user_id, ${col}, tag_id, source, created_at) VALUES (?, ?, ?, 'user', ?)`)
        const exclude = sql.prepare(
          `INSERT INTO tag_exclusions (user_id, target_kind, target_id, tag_id, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, target_kind, target_id, tag_id) DO NOTHING`,
        )
        const lift = sql.prepare('DELETE FROM tag_exclusions WHERE user_id = ? AND target_kind = ? AND target_id = ? AND tag_id = ?')
        const present = new Map(existing.map((r) => [r.tag_id, r.source]))
        const at = now()
        for (const [tagId, source] of present) {
          if (wanted.has(tagId)) {
            if (source !== 'user') promote.run(userId, id, tagId)
          } else {
            del.run(userId, id, tagId)
            if (source !== 'user') exclude.run(userId, targetKind, id, tagId, at)
          }
        }
        for (const tagId of tagIds) {
          if (!present.has(tagId)) ins.run(userId, id, tagId, at)
          lift.run(userId, targetKind, id, tagId)
        }
        return tagsOf(userId, id)
      })
    }

    /** Target ids carrying the tags: every one of them (`all`) or at least one (`any`). */
    function idsWithTags(userId, tagIds, match = 'all') {
      if (tagIds.length === 0) return []
      const having = match === 'all' ? `HAVING COUNT(DISTINCT tag_id) = ${tagIds.length}` : ''
      return sql
        .prepare(
          `SELECT ${col} AS target, MAX(created_at) AS last FROM ${table}
            WHERE user_id = ? AND tag_id IN (${placeholders(tagIds.length)})
            GROUP BY ${col} ${having} ORDER BY last DESC`,
        )
        .all(userId, ...tagIds)
        .map((r) => r.target)
    }

    /**
     * Makes the rule tags of a target exactly `wanted` (`[{ kind, name }]`):
     * creates the missing tags in the colour of their rule, adds them, and
     * removes the rule tags that no longer apply (a title that lost its
     * prefix). Tags put by the user, an agent or inheritance are never touched,
     * and a tag already there under another source keeps that source.
     */
    function applyRules(userId, id, wanted, colors) {
      return tx(() => {
        const ids = new Set(wanted.map((w) => ensureTag(userId, w.name, w.kind, colors[w.kind])))
        const current = sql
          .prepare(`SELECT tag_id FROM ${table} WHERE user_id = ? AND ${col} = ? AND source = 'rule'`)
          .all(userId, id)
        const del = sql.prepare(`DELETE FROM ${table} WHERE user_id = ? AND ${col} = ? AND tag_id = ? AND source = 'rule'`)
        for (const { tag_id: tagId } of current) if (!ids.has(tagId)) del.run(userId, id, tagId)
        addAuto(userId, id, [...ids], 'rule')
        return tagsOf(userId, id)
      })
    }

    /**
     * Adds tags under an automatic source; a tag already on the target keeps
     * its source, and one the user removed by hand (D8) is never put back.
     */
    function addAuto(userId, id, tagIds, source) {
      const ins = sql.prepare(
        `INSERT INTO ${table} (user_id, ${col}, tag_id, source, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, ${col}, tag_id) DO NOTHING`,
      )
      const at = now()
      for (const tagId of tagIds) if (!isExcluded(userId, id, tagId)) ins.run(userId, id, tagId, source, at)
    }

    /**
     * Bulk edit of one target, same meaning as `setManual` for the tags it
     * names: an added tag is the user's (inserted, or promoted, and its
     * exclusion lifted); a removed automatic tag is excluded for good (D8).
     * Tags it does not name are left alone. No transaction of its own: the
     * caller wraps the whole batch in one.
     */
    function editTags(userId, id, add, remove) {
      const sourceOf = sql.prepare(`SELECT source FROM ${table} WHERE user_id = ? AND ${col} = ? AND tag_id = ?`)
      const at = now()
      for (const tagId of add) {
        sql
          .prepare(
            `INSERT INTO ${table} (user_id, ${col}, tag_id, source, created_at) VALUES (?, ?, ?, 'user', ?)
             ON CONFLICT (user_id, ${col}, tag_id) DO UPDATE SET source = 'user'`,
          )
          .run(userId, id, tagId, at)
        sql.prepare('DELETE FROM tag_exclusions WHERE user_id = ? AND target_kind = ? AND target_id = ? AND tag_id = ?').run(userId, targetKind, id, tagId)
      }
      for (const tagId of remove) {
        const row = sourceOf.get(userId, id, tagId)
        if (!row) continue
        sql.prepare(`DELETE FROM ${table} WHERE user_id = ? AND ${col} = ? AND tag_id = ?`).run(userId, id, tagId)
        if (row.source !== 'user') {
          sql
            .prepare(
              `INSERT INTO tag_exclusions (user_id, target_kind, target_id, tag_id, created_at) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (user_id, target_kind, target_id, tag_id) DO NOTHING`,
            )
            .run(userId, targetKind, id, tagId, at)
        }
      }
    }

    return { tagsFor, tagsOf, setManual, idsWithTags, applyRules, addAuto, editTags }
  }

  const missionTagging = taggings('mission_tags', 'mission_id', 'mission')
  const taskTagging = taggings('task_tags', 'task_id', 'task')

  /**
   * Sets the feature tag of a mission: one per mission, the last one replaces
   * the previous. The feature slot is every tag of kind `feature` on the
   * mission, plus whatever an agent put (`source = 'agent'`).
   *
   * `source = 'user'` (a signed-in person) always wins. `source = 'agent'`
   * leaves a feature the user chose in place: `{ applied: false }`.
   */
  function setMissionFeature(userId, missionId, name, color, source) {
    return tx(() => {
      const slot = sql
        .prepare(
          `SELECT mt.tag_id, mt.source FROM mission_tags mt JOIN tags t ON t.id = mt.tag_id AND t.user_id = mt.user_id
            WHERE mt.user_id = ? AND mt.mission_id = ? AND (t.kind = 'feature' OR mt.source = 'agent')`,
        )
        .all(userId, missionId)
      if (source === 'agent' && slot.some((r) => r.source === 'user')) {
        return { applied: false, tags: missionTagging.tagsOf(userId, missionId) }
      }
      const tagId = ensureTag(userId, name, 'feature', color)
      const excluded = sql
        .prepare("SELECT 1 FROM tag_exclusions WHERE user_id = ? AND target_kind = 'mission' AND target_id = ? AND tag_id = ?")
        .get(userId, missionId, tagId)
      // D8: the user removed this very tag by hand; an agent does not bring it back.
      if (source === 'agent' && excluded) return { applied: false, tags: missionTagging.tagsOf(userId, missionId) }
      if (source === 'user') {
        sql
          .prepare("DELETE FROM tag_exclusions WHERE user_id = ? AND target_kind = 'mission' AND target_id = ? AND tag_id = ?")
          .run(userId, missionId, tagId)
      }
      const del = sql.prepare('DELETE FROM mission_tags WHERE user_id = ? AND mission_id = ? AND tag_id = ?')
      for (const r of slot) if (r.tag_id !== tagId) del.run(userId, missionId, r.tag_id)
      // A tag already on the mission under a weaker source takes the new one;
      // an agent never demotes a tag the user put.
      sql
        .prepare(
          `INSERT INTO mission_tags (user_id, mission_id, tag_id, source, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, mission_id, tag_id) DO UPDATE SET source = excluded.source
            WHERE mission_tags.source <> 'user'`,
        )
        .run(userId, missionId, tagId, source, now())
      return { applied: true, tag_id: tagId, tags: missionTagging.tagsOf(userId, missionId) }
    })
  }

  // ---- missions seen by the plugin, task → mission links -------------------

  /** Records a mission start in its owner's account (reopens a resumed mission). */
  function recordMissionStart(userId, missionId, agent, at = now()) {
    sql
      .prepare(
        `INSERT INTO seen_missions (mission_id, user_id, agent, started_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (mission_id) DO UPDATE SET ended_at = NULL, started_at = excluded.started_at
          WHERE seen_missions.user_id = excluded.user_id`,
      )
      .run(missionId, userId, agent ?? null, at)
  }

  function markMissionEnded(missionId, at = now()) {
    return sql.prepare('UPDATE seen_missions SET ended_at = ? WHERE mission_id = ? AND ended_at IS NULL').run(at, missionId).changes > 0
  }

  /** `{ user_id, started_at }` of a mission seen starting and not ended, or undefined. */
  function openMission(missionId) {
    return sql
      .prepare('SELECT user_id, started_at FROM seen_missions WHERE mission_id = ? AND ended_at IS NULL')
      .get(missionId)
  }

  /** Links a task to the mission it launched. @returns true the first time only. */
  function linkTaskMission(userId, taskId, missionId) {
    return (
      sql
        .prepare(
          `INSERT INTO task_missions (user_id, task_id, mission_id, linked_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (user_id, task_id, mission_id) DO NOTHING`,
        )
        .run(userId, taskId, missionId, now()).changes > 0
    )
  }

  /**
   * Passes the tags of a task to the mission it launched, once per pair, with
   * source `inherited`. A tag the mission already has keeps its source, except
   * a `rule` one, which becomes `inherited`: a later rule pass on the mission
   * (a title change) must not drop a tag the task carried.
   * @returns the mission's tags, or null when that pair was already done.
   */
  function inheritTaskTags(userId, taskId, missionId) {
    return tx(() => {
      if (!linkTaskMission(userId, taskId, missionId)) return null
      const tagIds = taskTagging.tagsOf(userId, taskId).map((t) => t.id)
      missionTagging.addAuto(userId, missionId, tagIds, 'inherited')
      const upgrade = sql.prepare(
        "UPDATE mission_tags SET source = 'inherited' WHERE user_id = ? AND mission_id = ? AND tag_id = ? AND source = 'rule'",
      )
      for (const tagId of tagIds) upgrade.run(userId, missionId, tagId)
      return missionTagging.tagsOf(userId, missionId)
    })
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

  // ---- bulk edits ---------------------------------------------------------

  /**
   * Tags (and, with `archive` true or false, archives) many missions in one
   * transaction. The ids must already be checked as the caller's.
   * @returns [{ id, tags, archived }] in the order of `ids`
   */
  function bulkMissions(userId, ids, { add = [], remove = [], archive: archiveTo } = {}) {
    return tx(() => {
      for (const id of ids) {
        missionTagging.editTags(userId, id, add, remove)
        if (archiveTo === true) archive(userId, id)
        else if (archiveTo === false) unarchive(userId, id)
      }
      const tags = missionTagging.tagsFor(userId, ids)
      const archived = archivedAt(userId, ids)
      return ids.map((id) => ({ id, tags: tags.get(id) ?? [], archived: archived.has(id) }))
    })
  }

  /** Same as `bulkMissions` for Kanban tasks, without archives. @returns [{ id, tags }] */
  function bulkTasks(userId, ids, { add = [], remove = [] } = {}) {
    return tx(() => {
      for (const id of ids) taskTagging.editTags(userId, id, add, remove)
      const tags = taskTagging.tagsFor(userId, ids)
      return ids.map((id) => ({ id, tags: tags.get(id) ?? [] }))
    })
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

  /** Puts the listed views first, in that order; the others keep their order after them. */
  function reorderViews(userId, ids) {
    return tx(() => {
      const all = listViews(userId).map((v) => v.id)
      const known = new Set(all)
      const first = ids.filter((id, i) => known.has(id) && ids.indexOf(id) === i)
      const order = [...first, ...all.filter((id) => !first.includes(id))]
      const stmt = sql.prepare('UPDATE views SET position = ? WHERE user_id = ? AND id = ?')
      order.forEach((id, i) => stmt.run(i, userId, id))
      return listViews(userId)
    })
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

  // Merge, export and import (D17): lib/transfer.js, over this same database.
  const transfer = createTransfer({ sql, tx, now, getTag, findTagId, createTag, listTags, listViews, createView, updateView })

  return {
    ...transfer,
    findTagId,
    listTags,
    getTag,
    createTag,
    updateTag,
    deleteTag,
    unknownTagIds,
    ensureTag,
    tagsForMissions: missionTagging.tagsFor,
    missionTags: missionTagging.tagsOf,
    setManualMissionTags: missionTagging.setManual,
    missionIdsWithTags: missionTagging.idsWithTags,
    applyMissionRules: missionTagging.applyRules,
    setMissionFeature,
    tagsForTasks: taskTagging.tagsFor,
    taskTags: taskTagging.tagsOf,
    setManualTaskTags: taskTagging.setManual,
    taskIdsWithTags: taskTagging.idsWithTags,
    applyTaskRules: taskTagging.applyRules,
    recordMissionStart,
    markMissionEnded,
    openMission,
    inheritTaskTags,
    archive,
    unarchive,
    archivedAt,
    archivedMissionIds,
    bulkMissions,
    bulkTasks,
    listViews,
    getView,
    createView,
    updateView,
    reorderViews,
    deleteView,
    listRules,
    updateRule,
  }
}
