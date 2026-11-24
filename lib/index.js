// Host half of the mission-tags plugin, run by the Timon daemon.

import { createStore } from './store.js'
import { createHandlers } from './routes.js'

export const name = 'mission-tags'

/** @param {any} ctx  Timon PluginContext (apiVersion 15) */
export function apply(ctx) {
  const store = createStore(ctx.sql)
  createHandlers({
    store,
    // Read per request: the plugin loads once, the caller changes on every call.
    user: () => ctx.user(),
    missions: ctx.missions,
    log: ctx.log,
  }).mount(ctx.router())
}
