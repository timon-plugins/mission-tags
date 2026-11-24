// Auto-tagging from Timon events (HANDOFF sections 3 and 8, phase 2).
//
// Timon delivers `mission_*` and `task_*` events of a user's work inside that
// user's identity, so `user()` is the owner of the mission or task here. The
// `mission_complete` signal comes for every account, outside any identity: it
// only closes a row of `seen_missions` and never reads anything.

import { titleToTags } from './rules.js'

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/

export function isTimonId(raw) {
  return typeof raw === 'string' && ID_RE.test(raw)
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./store.js').createStore>} deps.store
 * @param {() => ({ id: string } | undefined)} deps.user  ctx.user
 * @param {{ get(id: string): Promise<unknown> }} deps.missions  ctx.missions
 * @param {string} deps.pluginId  ctx.id
 * @param {{ error(...a: unknown[]): void }} [deps.log]
 */
export function createAutoTagger({ store, user, missions, pluginId, log }) {
  function ownerId() {
    const id = user()?.id
    return typeof id === 'string' && id ? id : undefined
  }

  /** A change this plugin made itself comes back as an event: drop the echo. */
  const fromSelf = (ev) => ev?.origin?.kind === 'plugin' && ev.origin.id === pluginId

  /** Rule tags of (title, agent) for the account, enabled rules only, with their colours. */
  function ruleTags(userId, title, agent) {
    const rules = store.listRules(userId)
    const enabled = new Set(rules.filter((r) => r.enabled).map((r) => r.kind))
    const colors = Object.fromEntries(rules.map((r) => [r.kind, r.color]))
    return { wanted: titleToTags(title, agent).filter((t) => enabled.has(t.kind)), colors }
  }

  async function readMission(id) {
    try {
      const m = await missions.get(id)
      return m && typeof m === 'object' ? m : undefined
    } catch {
      return undefined
    }
  }

  const text = (v) => (typeof v === 'string' ? v : null)

  async function onMissionStarted(ev) {
    if (fromSelf(ev) || !isTimonId(ev?.missionId)) return
    const userId = ownerId()
    if (!userId) return
    store.recordMissionStart(userId, ev.missionId, text(ev.agent))
    // The title is usually set after the start (`mission_title_changed`);
    // read it anyway in case it is already there.
    const m = await readMission(ev.missionId)
    const { wanted, colors } = ruleTags(userId, text(m?.title), text(ev.agent) ?? text(m?.agent_name))
    store.applyMissionRules(userId, ev.missionId, wanted, colors)
  }

  async function onMissionTitleChanged(ev) {
    if (fromSelf(ev) || !isTimonId(ev?.missionId)) return
    const userId = ownerId()
    if (!userId) return
    let agent = text(ev.agent)
    if (!agent) agent = text((await readMission(ev.missionId))?.agent_name)
    const { wanted, colors } = ruleTags(userId, text(ev.title), agent)
    store.applyMissionRules(userId, ev.missionId, wanted, colors)
  }

  async function onMissionComplete(ev) {
    if (!isTimonId(ev?.missionId)) return
    store.markMissionEnded(ev.missionId)
  }

  /** Rule tags of a task, then its tags passed to the mission it launched. */
  async function onTask(ev, { rules }) {
    if (fromSelf(ev)) return
    const task = ev?.task
    if (!task || !isTimonId(task.id)) return
    const userId = ownerId()
    if (!userId) return
    if (rules) {
      const { wanted, colors } = ruleTags(userId, text(task.title), text(task.agent_name))
      store.applyTaskRules(userId, task.id, wanted, colors)
    }
    // The dispatcher sets `mission_id` with the move to IN_PROGRESS.
    if (isTimonId(task.mission_id)) store.inheritTaskTags(userId, task.id, task.mission_id)
  }

  const onTaskCreated = (ev) => onTask(ev, { rules: true })
  const onTaskUpdated = (ev) => {
    const changed = Array.isArray(ev?.changed) ? ev.changed : []
    return onTask(ev, { rules: changed.includes('title') || changed.includes('agent_name') })
  }

  /** A failing handler is logged and never stops the next event. */
  function guarded(kind, handler) {
    return async (ev) => {
      try {
        await handler(ev)
      } catch (err) {
        log?.error?.(`mission-tags ${kind} handler failed`, err)
      }
    }
  }

  const handlers = {
    mission_started: onMissionStarted,
    mission_title_changed: onMissionTitleChanged,
    mission_complete: onMissionComplete,
    task_created: onTaskCreated,
    task_updated: onTaskUpdated,
  }

  return {
    handlers,
    /** Subscribes every handler on `ctx.events`; returns the disposers. */
    register(events) {
      return Object.entries(handlers).map(([kind, handler]) => events.on(kind, guarded(kind, handler)))
    },
  }
}
