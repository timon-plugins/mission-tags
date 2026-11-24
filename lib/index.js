// Host half of the mission-tags plugin, run by the Timon daemon.

import { createStore } from './store.js'
import { createHandlers } from './routes.js'
import { createAutoTagger } from './auto.js'
import { installFeatureSkill } from './skill.js'

export const name = 'mission-tags'

/** @param {any} ctx  Timon PluginContext (apiVersion 15) */
export function apply(ctx) {
  const store = createStore(ctx.sql)
  // Read per request / per event: the plugin loads once, the caller changes on every call.
  const user = () => ctx.user()
  createHandlers({
    store,
    user,
    missions: ctx.missions,
    kanban: ctx.kanban,
    log: ctx.log,
  }).mount(ctx.router())
  createAutoTagger({ store, user, missions: ctx.missions, pluginId: ctx.id, log: ctx.log }).register(ctx.events)
  // Not awaited: `apply` stays synchronous; a failure is logged inside.
  void installFeatureSkill(ctx.skills, ctx.log)
}
